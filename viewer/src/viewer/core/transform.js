// src/viewer/core/transform.js

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getControls } from "./controls";
import { setActiveTool, setActiveMode, clearActiveTool } from "./toolState";
import { pushState } from "./history";


let transformControls = null;
let attachedObject = null;

// Lazy import (бо TransformControls не ES-модуль у всіх збірках)
let TransformControlsClass = null;

async function loadTransformControls() {
    if (!TransformControlsClass) {
        const mod = await import(
            "three/examples/jsm/controls/TransformControls.js"
        );
        TransformControlsClass = mod.TransformControls;
    }
}

// ======================================================================
// PUBLIC API
// ======================================================================

/**
 * Ініціалізація TransformControls.
 * Викликається один раз у initScene()
 */
export async function initTransformControls() {
    const { camera, renderer } = getSceneState();
    await loadTransformControls();

    transformControls = new TransformControlsClass(camera, renderer.domElement);

    transformControls.setSpace("local");
    transformControls.enabled = false;
    transformControls.visible = false;

    transformControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });

    // one undo step per gizmo drag of the model
    transformControls.addEventListener("mouseDown", () => pushState("transform"));
}

/**
 * Прив’язуємо TransformControls до обʼєкта
 */
export function attachTransform(obj) {
    if (!transformControls) return;

    detachTransform(); // очистимо попередній

    attachedObject = obj;

    const { scene } = getSceneState();

    scene.add(transformControls);     // додаємо тільки зараз!

    transformControls.attach(obj);
    transformControls.visible = true;
    transformControls.enabled = true;

    setActiveTool("transform", transformControls.mode);
}

/**
 * Отключаємо гізмо
 */
export function detachTransform() {
    if (!transformControls) return;

    const { scene } = getSceneState();

    transformControls.detach();
    transformControls.visible = false;
    transformControls.enabled = false;

    scene.remove(transformControls);   // ВАЖЛИВО!
    attachedObject = null;
    clearActiveTool();
}

/**
 * Перемикаємо режим: translate / rotate / scale
 */
export function setTransformMode(mode) {
    if (!transformControls) return;
    transformControls.setMode(mode);
    setActiveMode(mode);
}

/**
 * Повертає true, якщо гізмо зараз привʼязано до чогось
 */
export function hasTransformAttached() {
    return !!attachedObject;
}

/**
 * Викликається у animate() для оновлення розміру гізмо
 * щоб він виглядав консистентно незалежно від zoom
 */
export function updateTransformScale() {
    if (!transformControls || !attachedObject) return;

    const { camera } = getSceneState();
    const pos = new THREE.Vector3();
    attachedObject.getWorldPosition(pos);

    const dist = camera.position.distanceTo(pos);

    transformControls.size = dist * 0.15; // адаптивний масштаб
}

/**
 * При заміні моделі або cropBox — очищаємо
 */
export function disposeTransform() {
    if (!transformControls) return;
    detachTransform();
}

export function getTransformControls() {
    return transformControls;
}
