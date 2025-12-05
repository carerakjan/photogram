// src/viewer/core/history.js

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel, setCurrentModel } from "./modelLoader";

// Стек історії
let undoStack = [];
let redoStack = [];
let historyCallback = null;

/**
 * Глибоке копіювання моделі.
 * Зберігає:
 *  - геометрію
 *  - матеріали
 *  - позицію / обертання / масштаб
 *  - ієрархію
 */
function cloneModel(model) {
    return model?.clone(true);
}

/**
 * Викликається після будь-якої зміни:
 *  - crop
 *  - rotate
 *  - flatten
 *  - manual translate
 */
export function pushState(label = "") {
    const model = getCurrentModel();
    if (!model) return;

    const clone = cloneModel(model);

    undoStack.push({
        label,
        model: clone
    });

    // новий state → redo очищається
    redoStack = [];
    notifyHistory();
}

/**
 * Відкат останньої операції
 */
export function undo() {
    const { scene } = getSceneState();
    const current = getCurrentModel();

    if (undoStack.length === 0 || !current) return false;

    const last = undoStack.pop();
    redoStack.push({ model: cloneModel(current) });
    notifyHistory();

    // замінюємо модель у сцені
    scene.remove(current);

    const restored = cloneModel(last.model);
    
    if (!restored) return false;

    scene.add(restored);

    setCurrentModel(restored);

    console.log("UNDO:", last.label);
    return true;
}

/**
 * Повернення після undo
 */
export function redo() {
    const { scene } = getSceneState();
    const current = getCurrentModel();

    if (redoStack.length === 0 || !current) return false;

    const next = redoStack.pop();
    undoStack.push({ model: cloneModel(current) });
    notifyHistory();

    scene.remove(current);

    const restored = cloneModel(next.model);
    
    if (!restored) return false;

    scene.add(restored);

    setCurrentModel(restored);

    console.log("REDO");
    return true;
}

/**
 * Очистити всю історію (при завантаженні нової моделі)
 */
export function clearHistory() {
    undoStack = [];
    redoStack = [];

    notifyHistory();
}

/**
 * Інформаційна функція
 */
export function canUndo() {
    return undoStack.length > 0;
}

export function canRedo() {
    return redoStack.length > 0;
}


export function subscribeHistory(cb) {
    historyCallback = cb;

    return () => {
        historyCallback = null;
    }
}

function notifyHistory() {
    historyCallback?.({
        canUndo: canUndo(),
        canRedo: canRedo()
    });
}
