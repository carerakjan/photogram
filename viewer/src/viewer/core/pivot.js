// src/viewer/core/pivot.js
import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

// =====================================================================
// -------------------------   STATE   ----------------------------------
// =====================================================================

let pivotMode = false;
let pivotMarker = null;

// =====================================================================
// --------------------------- API --------------------------------------
// =====================================================================

/**
 * Увімкнути режим вибору pivot через клік по сцені
 */
export function setPivotMode(state) {
    pivotMode = state;
}

/**
 * Викликається viewerCore при натисканні на сцену
 * @param {THREE.Vector3} point — точка перетину променя з моделлю
 */
export function handlePivotPlacement(point) {
    if (!pivotMode) return false;

    placePivotMarker(point);
    pivotMode = false; // автоматично вимикаємо режим
    return true;
}

/**
 * Повертає позицію півота у world-space.
 */
export function getPivotPosition() {
    if (!pivotMarker) return null;
    const pos = new THREE.Vector3();
    pivotMarker.getWorldPosition(pos);
    return pos;
}

/**
 * Зробити маркер доступним іншим модулям (наприклад Crop)
 */
export function getPivotMarkerMesh() {
    return pivotMarker;
}

// =====================================================================
// ------------------------- INTERNAL LOGIC ------------------------------
// =====================================================================

function placePivotMarker(point) {
    const { scene } = getSceneState();

    if (!pivotMarker) {
        pivotMarker = createPivotMarker();
        scene.add(pivotMarker);
    }

    pivotMarker.position.copy(point);
    pivotMarker.visible = true;

    console.log("Pivot set at:", point);
}

function createPivotMarker() {
    const size = 0.05;

    // Хрестик
    const mat = new THREE.LineBasicMaterial({ color: 0xff4444 });

    const hx = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-size, 0, 0),
        new THREE.Vector3(size, 0, 0)
    ]);

    const hy = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, -size, 0),
        new THREE.Vector3(0, size, 0)
    ]);

    const hz = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, -size),
        new THREE.Vector3(0, 0, size)
    ]);

    const gx = new THREE.Line(hx, new THREE.LineBasicMaterial({ color: 0xff0000 }));
    const gy = new THREE.Line(hy, new THREE.LineBasicMaterial({ color: 0x00ff00 }));
    const gz = new THREE.Line(hz, new THREE.LineBasicMaterial({ color: 0x00aaff }));

    const g = new THREE.Group();
    g.add(gx, gy, gz);

    // тримач точки
    // const sphere = new THREE.Mesh(
    //     new THREE.SphereGeometry(size * 0.4, 8, 8),
    //     new THREE.MeshBasicMaterial({ color: 0xffffff })
    // );
    // g.add(sphere);

    g.visible = false;
    return g;
}
