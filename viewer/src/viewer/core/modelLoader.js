// src/viewer/core/modelLoader.js

import * as THREE from "three";
import numeric from "numeric";
import { getSceneState } from "./initScene";

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";

// ======================================================================
// INTERNAL STATE
// ======================================================================

let currentModel = null;

// задаємо базову висоту моделі після нормалізації (для consistency)
const NORMALIZED_HEIGHT = 1.0;

// ======================================================================
// PUBLIC API
// ======================================================================

export function getCurrentModel() {
    return currentModel;
}

// Викликається з history.js під час undo/redo
export function setCurrentModel(model) {
    currentModel = model;
}

// ======================================================================
// PCA-BASED ORIENTATION (same logic as CloudCompare)
// Finds ground plane by smallest variance axis
// ======================================================================
function autoOrientModelPCA(object) {
    const positions = [];
    // Dense clouds have millions of points; a uniform sample is enough for a 3x3 covariance.
    const MAX_SAMPLES = 200000;
    let total = 0;
    object.traverse(child => {
        if ((child.isMesh || child.isPoints) && child.geometry?.attributes?.position) {
            total += child.geometry.attributes.position.count;
        }
    });
    const stride = Math.max(1, Math.ceil(total / MAX_SAMPLES));

    object.traverse(child => {
        if ((child.isMesh || child.isPoints) && child.geometry?.attributes?.position) {
            const arr = child.geometry.attributes.position.array;
            for (let i = 0; i < arr.length; i += 3 * stride) {
                positions.push([arr[i], arr[i + 1], arr[i + 2]]);
            }
        }
    });

    if (positions.length < 3) return;

    // Convert to matrix form
    const mean = [0,0,0];
    positions.forEach(p => {
        mean[0] += p[0];
        mean[1] += p[1];
        mean[2] += p[2];
    });

    mean[0] /= positions.length;
    mean[1] /= positions.length;
    mean[2] /= positions.length;

    // Covariance matrix (3×3)
    let cov = [
        [0,0,0],
        [0,0,0],
        [0,0,0]
    ];

    positions.forEach(p => {
        const x = p[0] - mean[0];
        const y = p[1] - mean[1];
        const z = p[2] - mean[2];
        cov[0][0] += x*x; cov[0][1] += x*y; cov[0][2] += x*z;
        cov[1][0] += y*x; cov[1][1] += y*y; cov[1][2] += y*z;
        cov[2][0] += z*x; cov[2][1] += z*y; cov[2][2] += z*z;
    });

    // Use numeric.js or simple eigen decomposition for 3x3 matrix
    // But for now — simple JS manual eigen solver:
    const eigen = numeric.eig(cov); // <- add numeric.js
    const vectors = eigen.E.x;
    const values = eigen.lambda.x;

    // Find smallest eigenvalue → ground plane normal
    let minIndex = 0;
    if (values[1] < values[minIndex]) minIndex = 1;
    if (values[2] < values[minIndex]) minIndex = 2;

    const normal = new THREE.Vector3(
        vectors[0][minIndex],
        vectors[1][minIndex],
        vectors[2][minIndex]
    ).normalize();

    // Target normal = (0, -1, 0)
    const target = new THREE.Vector3(0, -1, 0);

    // Rotation quaternion
    const quat = new THREE.Quaternion().setFromUnitVectors(normal, target);
    object.applyQuaternion(quat);
}

/**
 * Основний метод завантаження
 * file: File (from <input type="file"> or React)
 */
export async function loadModel(file) {
    const ext = file.name.split(".").pop().toLowerCase();

    cleanupCurrentModel();

    let model;

    if (ext === "glb" || ext === "gltf") {
        model = await loadGLB(file);
    } else if (ext === "obj") {
        model = await loadOBJ(file);
    } else if (ext === "ply") {
        model = await loadPLY(file);
    } else {
        throw new Error("Unsupported file format: " + ext);
    }

    normalizeModel(model);
    centerModel(model);

    addModelToScene(model);
    currentModel = model;

    return model;
}

// ======================================================================
// LOADERS
// ======================================================================

async function loadGLB(file) {
    const { scene } = getSceneState();
    const loader = new GLTFLoader();

    const buffer = await file.arrayBuffer();

    return new Promise((resolve, reject) => {
        loader.parse(
            buffer,
            "",
            gltf => {
                let obj = gltf.scene;
                obj.traverse(c => {
                    if (c.isMesh) {
                        c.geometry.computeVertexNormals();
                        c.castShadow = c.receiveShadow = false;
                    }
                });
                resolve(obj);
            },
            err => reject(err)
        );
    });
}

// TODO: load the texture. OpenMVS TextureMesh writes model.obj + model.mtl +
// model_material_0_map_Kd.jpg, but only the .obj is parsed here, so the model is grey.
// Let the user pick all three files (multiple <input>), parse the .mtl with MTLLoader,
// resolve map_Kd to the picked .jpg via URL.createObjectURL, then objLoader.setMaterials().
async function loadOBJ(file) {
    const text = await file.text();
    const loader = new OBJLoader();

    const obj = loader.parse(text);
    obj.traverse(c => {
        if (c.isMesh) {
            c.geometry.computeVertexNormals();
        }
    });

    return obj;
}

async function loadPLY(file) {
    const buffer = await file.arrayBuffer();
    const loader = new PLYLoader();
    const geom = loader.parse(buffer);
    const hasColors = !!geom.attributes.color;

    // PLY without faces (e.g. OpenMVS scene_dense.ply) is a point cloud. Rendering it as a
    // Mesh joins every 3 consecutive points into a triangle and produces long "spikes".
    if (!geom.index) {
        const mat = new THREE.PointsMaterial({
            size: 2,
            sizeAttenuation: false,
            vertexColors: hasColors,
            color: hasColors ? 0xffffff : 0xdddddd
        });
        return new THREE.Points(geom, mat);
    }

    geom.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
        color: 0xdddddd,
        vertexColors: hasColors,
        flatShading: false
    });

    const mesh = new THREE.Mesh(geom, mat);
    return mesh;
}

// ======================================================================
// NORMALIZATION / CENTERING
// ======================================================================

/**
 * Масштабуємо модель так, щоб її висота становила NORMALIZED_HEIGHT.
 */
function normalizeModel(model) {
    model.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());

    // Висота моделі → цільове масштабування
    const scale = NORMALIZED_HEIGHT / size.y;

    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);
}

/**
 * Центрує модель навколо початку координат.
 * Полегшує всі подальші обертання та crop-операції.
 */
function centerModel(model) {
    model.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());

    model.position.sub(center);
    model.updateMatrixWorld(true);
}

// ======================================================================
// SCENE MANAGEMENT
// ======================================================================

function cleanupCurrentModel() {
    const { scene } = getSceneState();

    if (!currentModel) return;

    scene.remove(currentModel);
    disposeObject(currentModel);

    currentModel = null;
}

function addModelToScene(model) {
    const { scene } = getSceneState();
    autoOrientModelPCA(model);
    scene.add(model);
}

/**
 * Глибока утиліта для очистки геометрії/матеріалів.
 */
function disposeObject(obj) {
    obj.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
            if (Array.isArray(child.material)) {
                child.material.forEach(m => m.dispose());
            } else {
                child.material.dispose();
            }
        }
    });
}
