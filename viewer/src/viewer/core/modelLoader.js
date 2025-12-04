// src/viewer/core/modelLoader.js

import * as THREE from "three";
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

// =============================================================
// AUTO-ORIENT MODEL TO Y-UP (Fix Z-up or X-up meshes)
// =============================================================
function autoOrientModel(object) {
    // Обчислюємо bounding box
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());

    // Визначаємо домінантну вісь (де модель “найдовша”)
    let dominantAxis = "y";
    if (size.z >= size.y && size.z >= size.x) dominantAxis = "z";
    if (size.x >= size.y && size.x >= size.z) dominantAxis = "x";

    // Якщо модель вже Y-up → нічого не робимо
    if (dominantAxis === "y") return;

    // Якщо модель Z-up (типово для фотограмметрії, COLMAP, OpenMVS)
    if (dominantAxis === "z") {
        object.rotation.x = -Math.PI / 2; // привести Z-up → Y-up
        return;
    }

    // Якщо модель X-up → лежить на боці
    if (dominantAxis === "x") {
        object.rotation.z = Math.PI / 2; // повернути у вертикальне положення
        return;
    }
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

    geom.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
        color: 0xdddddd,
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
    autoOrientModel(model);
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
