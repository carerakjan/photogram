// src/viewer/core/transform.js

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getControls } from "./controls";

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
    const { scene, camera, renderer } = getSceneState();
    await loadTransformControls();

    transformControls = new TransformControlsClass(camera, renderer.domElement);

    transformControls.setSpace("local");
    transformControls.enabled = false;
    transformControls.visible = false;

    // Блокуємо OrbitControls під час drag
    transformControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });

    scene.add(transformControls);
}

/**
 * Прив’язуємо TransformControls до обʼєкта
 */
export function attachTransform(obj) {
    if (!transformControls) return;

    detachTransform(); // очистимо попередній

    attachedObject = obj;
    transformControls.attach(obj);
    transformControls.visible = true;
    transformControls.enabled = true;
}

/**
 * Отключаємо гізмо
 */
export function detachTransform() {
    if (!transformControls) return;

    transformControls.detach();
    transformControls.visible = false;
    transformControls.enabled = false;

    attachedObject = null;
}

/**
 * Перемикаємо режим: translate / rotate / scale
 */
export function setTransformMode(mode) {
    if (!transformControls) return;
    transformControls.setMode(mode);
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
