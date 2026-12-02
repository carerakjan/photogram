// src/viewer/core/raycast.js

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

const raycaster = new THREE.Raycaster();
// Point clouds: hit radius in world units (model is normalized to height 1). Default is 1.
raycaster.params.Points.threshold = 0.005;
const mouse = new THREE.Vector2();

// ======================================================================
//  PUBLIC API
// ======================================================================

/**
 * Головна функція raycast для ViewerCore.
 * Викликається при кліку мишею по canvas.
 *
 * @param {MouseEvent} event — подія кліку у React/JS
 * @returns {THREE.Vector3|null} — точка перетину з моделлю або null
 */
export function raycastFromMouseEvent(event) {
    const { camera, renderer } = getSceneState();
    const model = getCurrentModel();

    if (!camera || !renderer || !model) return null;

    // конвертація координат кліку → NDC
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Raycast тільки по моделі (всієї ієрархії)
    const intersects = raycaster.intersectObject(model, true);

    if (intersects.length > 0) {
        return intersects[0].point.clone();
    }

    return null;
}

/**
 * Перевірити, чи промінь попав у модель без повернення координат.
 */
export function isHitModel(event) {
    return raycastFromMouseEvent(event) !== null;
}

/**
 * Використовується viewerCore для "перевірити чи клікнув користувач у пустоту".
 */
export function hitTest(event) {
    return raycastFromMouseEvent(event);
}
