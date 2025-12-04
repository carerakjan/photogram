// src/viewer/core/rotate.js

import * as THREE from "three";
import { getCurrentModel } from "./modelLoader";
import { getControls } from "./controls";

// ====================== INTERNAL STATE ======================

let rotateInterval = null; 
let holdTimer = null;
let isHolding = false;

const holdDelay = 300;      // мс перед тим, як увімкнеться auto-rotate
let rotationStep = 1;       // крок у градусах (можна міняти з React)

// ====================== PUBLIC API ======================

/**
 * Викликається React-кнопками:
 * viewerRotate("x", 5)
 */
export function rotateModel(axis, deg) {
    const obj = getCurrentModel();
    if (!obj) return;

    const rad = THREE.MathUtils.degToRad(deg);

    // pivot point = OrbitControls.target
    const pivot = getControls().target.clone();

    obj.updateMatrixWorld(true);

    // переносимо модель так, що pivot → (0,0,0)
    obj.position.sub(pivot);

    // обертаємо
    obj.rotation[axis] += rad;

    // повертаємо модель назад
    obj.position.add(pivot);

    obj.updateMatrixWorld(true);
}

/**
 * Дозволяє React змінити rotationStep
 */
export function setRotationStep(deg) {
    rotationStep = deg;
}

export function getRotationStep() {
    return rotationStep;
}

/**
 * Автоматика — запуск довгим кліком
 */
export function autoRotateStart(axis, direction) {
    if (rotateInterval) return;

    rotateInterval = setInterval(() => {
        rotateModel(axis, rotationStep * direction);
    }, 50);
}

/**
 * Зупинка авто-обертання
 */
export function autoRotateStop() {
    isHolding = false;

    if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
    }
    if (rotateInterval) {
        clearInterval(rotateInterval);
        rotateInterval = null;
    }
}

// ====================== ADVANCED API ======================
// Це логіка для кнопок “hold”, яку викликає React із Toolbar

/**
 * Почати натискання кнопки.
 * Якщо тримати довше ніж holdDelay → включиться авто-обертання.
 */
export function beginHoldRotate(axis, direction) {
    isHolding = true;

    holdTimer = setTimeout(() => {
        if (isHolding) {
            autoRotateStart(axis, direction);
        }
    }, holdDelay);
}

/**
 * Завершити утримання кнопки.
 */
export function endHoldRotate() {
    autoRotateStop();
}


// ====================== Optional Helpers ======================

/**
 * Одноразове обертання (короткий клікт)
 */
export function clickRotate(axis, direction) {
    rotateModel(axis, rotationStep * direction);
}
