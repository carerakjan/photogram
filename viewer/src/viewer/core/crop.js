// src/viewer/core/crop.js
import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel, setCurrentModel } from "./modelLoader";
import { getControls } from "./controls";
import { detachTransform } from "./transform";
import { setActiveTool, setActiveMode, clearActiveTool } from "./toolState";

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
        if (n.isMesh || n.isPoints) n.visible = true;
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

    setActiveTool("cropBox", "scale");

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
        if (node.isPoints && node.geometry) {
            cropPoints(node, cropWorldBox);
            return;
        }
        if (!node.isMesh || !node.geometry) return;

        const geom = node.geometry.index
            ? node.geometry.toNonIndexed()
            : node.geometry.clone();
        const posAttr = geom.attributes.position;
        // Keep UVs and vertex colors, otherwise a textured model turns grey after Crop.
        const uvAttr = geom.attributes.uv;
        const colAttr = geom.attributes.color;

        const worldMatrix = node.matrixWorld.clone();
        invWorldMatrix.copy(worldMatrix).invert();

        const newPositions = [];
        const newUVs = [];
        const newColors = [];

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
                for (let k = i; k < i + 3; k++) {
                    if (uvAttr) newUVs.push(uvAttr.getX(k), uvAttr.getY(k));
                    if (colAttr) for (let j = 0; j < colAttr.itemSize; j++) newColors.push(colAttr.getComponent(k, j));
                }
            }
        }

        if (newPositions.length > 0) {
            const newGeom = new THREE.BufferGeometry();
            newGeom.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(newPositions, 3)
            );
            if (uvAttr) newGeom.setAttribute("uv", new THREE.Float32BufferAttribute(newUVs, 2));
            if (colAttr) newGeom.setAttribute("color", new THREE.Float32BufferAttribute(newColors, colAttr.itemSize));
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
 * Crop хмари точок: лишаємо точки всередині CropBox (з кольорами, якщо є).
 */
function cropPoints(node, cropWorldBox) {
    const src = node.geometry;
    const pos = src.attributes.position;
    const col = src.attributes.color;
    const m = node.matrixWorld;
    const v = new THREE.Vector3();

    const keep = [];
    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        if (cropWorldBox.containsPoint(v)) keep.push(i);
    }
    if (keep.length === 0) {
        node.visible = false;
        return;
    }

    const newGeom = new THREE.BufferGeometry();
    const p = new Float32Array(keep.length * 3);
    keep.forEach((idx, k) => {
        p[k * 3] = pos.getX(idx);
        p[k * 3 + 1] = pos.getY(idx);
        p[k * 3 + 2] = pos.getZ(idx);
    });
    newGeom.setAttribute("position", new THREE.BufferAttribute(p, 3));
    if (col) {
        const c = new Float32Array(keep.length * col.itemSize);
        keep.forEach((idx, k) => {
            for (let j = 0; j < col.itemSize; j++) c[k * col.itemSize + j] = col.getComponent(idx, j);
        });
        newGeom.setAttribute("color", new THREE.BufferAttribute(c, col.itemSize, col.normalized));
    }

    src.dispose();
    node.geometry = newGeom;
    node.visible = true;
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
        if (n.isMesh || n.isPoints) n.visible = true;
    });

    // Повністю почистити crop-стан
    removeExistingCropTools();
    cropActive = false;
}

export function cancelCrop() {
    removeExistingCropTools();
    cropActive = false;
    clearActiveTool();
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

export function setCropModeTranslate() {
    if (!cropControls || !cropBox) return;

    cropControls.setMode("translate"); // 🔥 рухаємо CropBox
    setActiveMode("translate");
}

export function setCropModeScale() {
    if (!cropControls || !cropBox) return;

    cropControls.setMode("scale"); // 🔥 масштабування CropBox
    setActiveMode("scale");
}

export function getCropControls() {
    return cropControls;
}

