// src/viewer/core/modelLoader.js

import * as THREE from "three";
import numeric from "numeric";
import { getSceneState } from "./initScene";

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { levelOnGround } from "./groundCut";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { setScaleFactor, resetScaleFactor } from "./measure";

// ======================================================================
// INTERNAL STATE
// ======================================================================

let currentModel = null;

// Object URLs of picked texture files; revoked when the model is replaced.
let objectUrls = [];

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
export async function loadModel(fileOrFiles) {
    // One File, or a FileList/array: model + companions (.mtl, textures).
    const files = fileOrFiles instanceof File ? [fileOrFiles] : Array.from(fileOrFiles || []);
    const extOf = f => f.name.split(".").pop().toLowerCase();
    const file = files.find(f => ["glb", "gltf", "obj", "ply"].includes(extOf(f)));
    if (!file) throw new Error("No model file (.glb, .gltf, .obj, .ply) selected");
    const ext = extOf(file);
    const extraFiles = files.filter(f => f !== file);

    cleanupCurrentModel();

    let model;

    if (ext === "glb" || ext === "gltf") {
        model = await loadGLB(file);
    } else if (ext === "obj") {
        model = await loadOBJ(file, extraFiles);
    } else if (ext === "ply") {
        model = await loadPLY(file);
    } else {
        throw new Error("Unsupported file format: " + ext);
    }

    // Units saved by Save As (GLB extras): restore the calibration after normalisation.
    let savedUnits = null;
    model.traverse(o => { if (!savedUnits && o.userData?.photogram?.units) savedUnits = o.userData.photogram.units; });

    normalizeModel(model);
    centerModel(model);

    // A new model starts uncalibrated unless the file carries real units.
    const s = model.scale.x;
    if (savedUnits === "m") setScaleFactor(1000 / s);
    else if (savedUnits === "mm") setScaleFactor(1 / s);
    else resetScaleFactor();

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

/**
 * OBJ with optional texture. OpenMVS TextureMesh writes model.obj + model.mtl +
 * model_material_0_map_Kd.jpg; the user selects all of them in one dialog.
 * Without the .mtl the model is loaded grey, as before.
 */
async function loadOBJ(file, extraFiles = []) {
    const text = await file.text();
    const loader = new OBJLoader();

    const mtlFile = extraFiles.find(f => f.name.toLowerCase().endsWith(".mtl"));
    if (mtlFile) {
        // Texture paths in the .mtl are bare file names: map them to the picked files.
        const byName = new Map();
        for (const f of extraFiles) {
            const url = URL.createObjectURL(f);
            objectUrls.push(url);
            byName.set(f.name.toLowerCase(), url);
        }
        const manager = new THREE.LoadingManager();
        manager.setURLModifier(url => {
            const name = decodeURIComponent(url.split(/[\\/]/).pop()).toLowerCase();
            if (byName.has(name)) return byName.get(name);
            console.warn(`Texture "${name}" was not selected together with the .mtl`);
            return url;
        });

        const mtlLoader = new MTLLoader(manager);
        // OpenMVS writes "Tr 1.0" meaning opaque; Three reads Tr as transparency,
        // so without inverting it the model would be invisible.
        mtlLoader.setMaterialOptions({ invertTrProperty: true });
        const materials = mtlLoader.parse(await mtlFile.text(), "");
        materials.preload();
        loader.setMaterials(materials);
    }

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

    objectUrls.forEach(u => URL.revokeObjectURL(u));
    objectUrls = [];

    if (!currentModel) return;

    scene.remove(currentModel);
    disposeObject(currentModel);

    currentModel = null;
}

function addModelToScene(model) {
    const { scene } = getSceneState();
    // The pipeline already orients models with up = +Y (from camera orientation, see
    // scripts/2_run_colmap.sh, step 3b). Here we only fine-level on a near-horizontal
    // ground plane if there is one (ground -> y = 0). Without a clear ground (boat on
    // water, small object) the model is kept as loaded. The old PCA orientation is not
    // used: it knows the plane axis but not its sign, so models often came upside down.
    const level = levelOnGround(model, 0.15);
    if (level) {
        console.log("Levelled on ground:", level);
        // Re-centre horizontally; keep the ground at y = 0.
        const c = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
        model.position.x -= c.x;
        model.position.z -= c.z;
        model.updateMatrixWorld(true);
    } else {
        // Keep the pipeline orientation; just centre it and stand it on the grid (lowest point y = 0).
        console.log("No clear ground plane: keeping the model orientation as loaded.");
        const bb = new THREE.Box3().setFromObject(model, true);
        const c = bb.getCenter(new THREE.Vector3());
        model.position.x -= c.x;
        model.position.z -= c.z;
        model.position.y -= bb.min.y;
        model.updateMatrixWorld(true);
    }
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
