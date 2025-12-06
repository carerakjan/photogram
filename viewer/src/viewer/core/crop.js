// src/viewer/core/crop.js
import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { getControls } from "./controls";
import { detachTransform } from "./transform";


let cropBox = null;
let cropControls = null;
let cropActive = false;
let cropHistory = [];
let pivotMarker = null;

// =============== API (експорт) ===============

export function enableCrop() {
    const obj = getCurrentModel();
    if (!obj) return;

    const { scene, camera, renderer } = getSceneState();

    // 💥 Очистити попередній cropBox/cropControls перед новим crop
    removeExistingCropTools();
    cropActive = true;

    // 💥 Оновити матриці перед отриманням bounding box
    obj.updateMatrixWorld(true);

    // готуємо crop-box
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const modelCenter = box.getCenter(new THREE.Vector3());

    // pivot (або центр моделі)
    let pivotPos = modelCenter.clone();
    if (pivotMarker) {
        pivotMarker.getWorldPosition(pivotPos);
    }

    // створюємо геометрію
    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    geom.computeBoundingBox();

    const mat = new THREE.MeshBasicMaterial({
        color: 0x00ff00,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        side: THREE.DoubleSide
    });

    detachTransform(); // НЕ дозволяємо TransformControls заважати Crop

    cropBox = new THREE.Mesh(geom, mat);

    // правильне позиціонування відносно pivot
    const offset = new THREE.Vector3().subVectors(modelCenter, pivotPos);
    cropBox.position.copy(modelCenter).sub(offset);

    scene.add(cropBox);

    // ребра
    const edges = new THREE.EdgesGeometry(geom);
    const edgeLines = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0x00ff00, opacity: 0.85, transparent: true })
    );
    cropBox.add(edgeLines);

    // діагоналі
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
    diagGeom.setAttribute("position", new THREE.Float32BufferAttribute(diagVerts, 3));
    const diagLines = new THREE.LineSegments(
        diagGeom,
        new THREE.LineBasicMaterial({ color: 0x00ff00, opacity: 0.45, transparent: true })
    );
    cropBox.add(diagLines);

    // TransformControls
    const { camera: cam, renderer: rend } = getSceneState();
    
    const TransformControls = require("three/examples/jsm/controls/TransformControls.js").TransformControls;
    cropControls = new TransformControls(cam, rend.domElement);

    cropControls.attach(cropBox);
    cropControls.setMode("scale");
    cropControls.setSpace("local");

    // адаптивний розмір гізмо
    const diag = size.length();
    cropControls.size = Math.max(diag * 0.12, 0.8);

    scene.add(cropControls);

    // блокуємо OrbitControls під час drag
    cropControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });

    cropActive = true;
}

export function applyCrop() {
    const obj = getCurrentModel();
    const { scene } = getSceneState();

    if (!obj || !cropBox) return;

    obj.updateMatrixWorld(true);
    cropBox.updateMatrixWorld(true);

    const cropWorldBox = new THREE.Box3().setFromObject(cropBox);
    const invWorldMatrix = new THREE.Matrix4();

    // запамʼятовуємо геометрію для Undo
    cropHistory.push(obj.clone(true));

    obj.traverse(node => {
        if (!node.isMesh || !node.geometry) return;

        const geom = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
        const posAttr = geom.attributes.position;

        const worldMatrix = node.matrixWorld.clone();
        const newPositions = [];

        let v1 = new THREE.Vector3();
        let v2 = new THREE.Vector3();
        let v3 = new THREE.Vector3();

        invWorldMatrix.copy(worldMatrix).invert();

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
            newGeom.setAttribute("position", new THREE.Float32BufferAttribute(newPositions, 3));
            newGeom.computeVertexNormals();

            node.geometry.dispose();
            node.geometry = newGeom;
        } else {
            node.visible = false;
        }
    });

    removeExistingCropTools();
    cropActive = false;
}

export function undoLastCrop() {
    const { scene } = getSceneState();

    if (cropHistory.length === 0) return;

    const previousObj = cropHistory.pop();
    const current = getCurrentModel();

    if (!previousObj || !current) return;

    // повертаємо стару модель
    scene.remove(current);
    scene.add(previousObj);

    // 💥 ПОВНЕ очищення crop стану
    removeExistingCropTools();
}


export function setPivotMarker(marker) {
    pivotMarker = marker;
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
    
    cropActive = false;
}


export function cancelCrop() {
    removeExistingCropTools();
}
