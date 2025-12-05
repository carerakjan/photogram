// src/viewer/core/pivot.js

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { getTransformControls } from "./transform";
import { getControls } from "./controls"; // orbitControls


// =====================================================================
// -------------------------   STATE   ----------------------------------
// =====================================================================

let pivotMode = false;
let pivotMarker = null;
let pivotHoldTimer = null;
let pivotInterval = null;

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

    // TransformControls — тепер доступні!
    const transformControls = getTransformControls();
    if (transformControls) {
        transformControls.position.copy(point);
    }

    // OrbitControls — крутити сцену відносно pivot
    const orbitControls = getControls();
    if (orbitControls) {
        orbitControls.target.copy(point);
        orbitControls.update();
    }

    pivotMode = false;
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
    // const { model } = getCurrentModel();

    // if (!model) return

    if (!pivotMarker) {
        pivotMarker = createPivotMarker();
        scene.add(pivotMarker);
        // model.add(pivotMarker);
        // компенсуємо масштаб моделі
        // const invScale = 1 / model.scale.x;
        // pivotMarker.scale.set(invScale, invScale, invScale);
    }

    pivotMarker.position.copy(point);
    // pivotMarker.position.copy(model.worldToLocal(point.clone()));
    pivotMarker.visible = true;

    console.log("Pivot set at:", point);
}

function createPivotMarker() {
    const size = 0.1;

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

export function movePivot(delta) {
    if (!pivotMarker) return;

    // 1) поточна позиція pivot
    const pos = new THREE.Vector3();
    pivotMarker.getWorldPosition(pos);

    // 2) нова позиція
    pos.y += delta;

    // 3) оновити pivot marker
    placePivotMarker(pos);

    // 4) РУХ МОДЕЛІ НА ТУ САМУ ДЕЛЬТУ
    const model = getCurrentModel();
    if (model) {
        model.position.y += delta;
    }

    // 5) оновити transformControls
    const transformControls = getTransformControls();
    if (transformControls) {
        transformControls.position.copy(pos);
    }

    // 6) оновити центр обертання
    const orbitControls = getControls();
    if (orbitControls) {
        orbitControls.target.copy(pos);
        orbitControls.update();
    }
}


// AUTOMOVING PIVOT ALONG Y-AXIS WHEN MODEL MOVES UP/DOWN
export function pivotMoveHoldStart(delta) {
    // запускаємо таймер – якщо утримують понад 300мс → авто режим
    pivotHoldTimer = setTimeout(() => {
        pivotInterval = setInterval(() => {
            movePivot(delta);
        }, 50); // інтервал авто-руху (як rotate)
    }, 300); // довге утримання
}

export function pivotMoveHoldStop() {
    clearTimeout(pivotHoldTimer);
    pivotHoldTimer = null;

    clearInterval(pivotInterval);
    pivotInterval = null;
}
