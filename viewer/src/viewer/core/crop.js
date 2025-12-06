// src/viewer/core/crop.js
import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel, setCurrentModel } from "./modelLoader";
import { getControls } from "./controls";
import { detachTransform } from "./transform";

let cropBox = null;
let cropControls = null;
let cropActive = false;
let cropHistory = [];
let pivotMarker = null;

// =============== API ===============

/**
 * Старт режиму Crop:
 * - створює CropBox навколо поточної моделі
 * - відносно центра або pivotMarker
 * - підключає TransformControls до CropBox
 */
export function enableCrop() {
    const obj = getCurrentModel();
    if (!obj) return;

    const { scene, camera, renderer } = getSceneState();

    // Очистити попередні інструменти crop
    removeExistingCropTools();
    cropActive = true;

    // Оновити матриці і зробити всі частини моделі видимими
    obj.updateMatrixWorld(true);
    obj.traverse(n => {
        if (n.isMesh) n.visible = true;
    });

    // Bounding box моделі
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const modelCenter = box.getCenter(new THREE.Vector3());

    // Pivot або центр моделі
    let pivotPos = modelCenter.clone();
    if (pivotMarker) {
        pivotMarker.getWorldPosition(pivotPos);
    }

    // Геометрія CropBox
    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    geom.computeBoundingBox();

    const mat = new THREE.MeshBasicMaterial({
        color: 0x00ff00,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        side: THREE.DoubleSide
    });

    // Вимикаємо TransformControls моделі, щоб не конфліктували
    detachTransform();

    cropBox = new THREE.Mesh(geom, mat);

    // Позиціонування CropBox відносно pivot
    const offset = new THREE.Vector3().subVectors(modelCenter, pivotPos);
    cropBox.position.copy(modelCenter).sub(offset);

    scene.add(cropBox);

    // Обводка
    const edges = new THREE.EdgesGeometry(geom);
    const edgeLines = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
            color: 0x00ff00,
            opacity: 0.85,
            transparent: true
        })
    );
    cropBox.add(edgeLines);

    // Діагоналі
    const bb = geom.boundingBox;
    const min = bb.min.clone();
    const max = bb.max.clone();

    const diagVerts = [
        min.x, min.y, min.z, max.x, max.y, max.z,
        min.x, min.y, max.z, max.x, max.y, min.z,
        min.x, max.y, min.z, max.x, min.y, max.z,
        max.x, min.y, min.z, min.x, max.y, max.z
    ];

    const diagGeom = new THREE.BufferGeometry();
    diagGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(diagVerts, 3)
    );

    const diagLines = new THREE.LineSegments(
        diagGeom,
        new THREE.LineBasicMaterial({
            color: 0x00ff00,
            opacity: 0.45,
            transparent: true
        })
    );
    cropBox.add(diagLines);

    // TransformControls для CropBox
    const TransformControls =
        require("three/examples/jsm/controls/TransformControls.js")
            .TransformControls;

    cropControls = new TransformControls(camera, renderer.domElement);
    cropControls.attach(cropBox);
    cropControls.setMode("scale");
    cropControls.setSpace("local");

    // Адаптивний розмір гізмо
    const diag = size.length();
    cropControls.size = Math.max(diag * 0.12, 0.8);

    scene.add(cropControls);

    // Блокуємо OrbitControls під час drag
    cropControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });
}

/**
 * Застосувати Crop:
 * - Обрізає геометрію моделі всередині CropBox
 * - Поточний стан моделі пушиться в cropHistory для undo
 */
export function applyCrop() {
    const obj = getCurrentModel();
    const { scene } = getSceneState();

    if (!obj || !cropBox) return;

    obj.updateMatrixWorld(true);
    cropBox.updateMatrixWorld(true);

    const cropWorldBox = new THREE.Box3().setFromObject(cropBox);
    const invWorldMatrix = new THREE.Matrix4();

    // Запамʼятати моделі перед crop для undo
    cropHistory.push(obj.clone(true));

    obj.traverse(node => {
        if (!node.isMesh || !node.geometry) return;

        const geom = node.geometry.index
            ? node.geometry.toNonIndexed()
            : node.geometry.clone();
        const posAttr = geom.attributes.position;

        const worldMatrix = node.matrixWorld.clone();
        invWorldMatrix.copy(worldMatrix).invert();

        const newPositions = [];

        const v1 = new THREE.Vector3();
        const v2 = new THREE.Vector3();
        const v3 = new THREE.Vector3();

        for (let i = 0; i < posAttr.count; i += 3) {
            v1.fromBufferAttribute(posAttr, i);
            v2.fromBufferAttribute(posAttr, i + 1);
            v3.fromBufferAttribute(posAttr, i + 2);

            v1.applyMatrix4(worldMatrix);
            v2.applyMatrix4(worldMatrix);
            v3.applyMatrix4(worldMatrix);

            const inside =
                cropWorldBox.containsPoint(v1) &&
                cropWorldBox.containsPoint(v2) &&
                cropWorldBox.containsPoint(v3);

            if (inside) {
                v1.applyMatrix4(invWorldMatrix);
                v2.applyMatrix4(invWorldMatrix);
                v3.applyMatrix4(invWorldMatrix);

                newPositions.push(
                    v1.x, v1.y, v1.z,
                    v2.x, v2.y, v2.z,
                    v3.x, v3.y, v3.z
                );
            }
        }

        if (newPositions.length > 0) {
            const newGeom = new THREE.BufferGeometry();
            newGeom.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(newPositions, 3)
            );
            newGeom.computeVertexNormals();

            node.geometry.dispose();
            node.geometry = newGeom;
            node.visible = true;
        } else {
            // Якщо трикутники не потрапили в CropBox — ховаємо mesh
            node.visible = false;
        }
    });

    removeExistingCropTools();
    cropActive = false;
}

/**
 * Undo останнього Crop:
 * - повертає попередню модель із cropHistory
 * - оновлює currentModel у modelLoader
 */
export function undoLastCrop() {
    const { scene } = getSceneState();

    if (cropHistory.length === 0) return;

    const previousObj = cropHistory.pop();
    const current = getCurrentModel();

    if (!previousObj || !current) return;

    // Зняти поточну модель
    scene.remove(current);

    // Додати назад попередню модель
    scene.add(previousObj);

    // 🔥 ОБОВʼЯЗКОВО: оновити активну модель
    setCurrentModel(previousObj);

    // 🔥 Оновити матриці та видимість
    previousObj.updateMatrixWorld(true);
    previousObj.traverse(n => {
        if (n.isMesh) n.visible = true;
    });

    // Повністю почистити crop-стан
    removeExistingCropTools();
    cropActive = false;
}

export function cancelCrop() {
    removeExistingCropTools();
    cropActive = false;
}

/**
 * Сюди передається pivotMarker з pivot.js,
 * щоб CropBox міг будуватися відносно актуального pivot.
 */
export function setPivotMarker(marker) {
    pivotMarker = marker;
}

/**
 * Може знадобитися у viewerCore / UI,
 * щоб блокувати Transform, поки активний Crop.
 */
export function isCropActive() {
    return cropActive;
}

// =============== HELPERS ===============

function removeExistingCropTools() {
    const { scene } = getSceneState();

    if (cropBox) {
        scene.remove(cropBox);
        cropBox.geometry?.dispose?.();
        cropBox.material?.dispose?.();
        cropBox = null;
    }

    if (cropControls) {
        cropControls.detach();
        scene.remove(cropControls);
        cropControls.dispose?.();
        cropControls = null;
    }
}

export function undoLastCrop() {
    const { scene } = getSceneState();

    if (cropHistory.length === 0) return;

    const previousObj = cropHistory.pop();
    const current = getCurrentModel();

    if (!previousObj || !current) return;

    // Зняти поточну модель
    scene.remove(current);

    // Додати назад попередню модель
    scene.add(previousObj);

    // 🔥 ОБОВʼЯЗКОВО: оновити активну модель
    setCurrentModel(previousObj);

    // 🔥 Оновити матриці та видимість
    previousObj.updateMatrixWorld(true);
    previousObj.traverse(n => {
        if (n.isMesh) n.visible = true;
    });

    // Повністю почистити crop-стан
    removeExistingCropTools();
    cropActive = false;
}
