// src/viewer/core/measure.js
import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

let measureMode = false;
let measurePoints = [];
let measureMarkers = [];
let measureLine = null;
let scaleFactor = 1; // модельні одиниці → мм

// Забороняє захват орбітконтролів під час постановки точки
let blockControls = false;

// =====================================================================
// ----------------------   PUBLIC API (експорт)   ----------------------
// =====================================================================

export function startMeasureMode() {
    clearMeasureState();
    measureMode = true;
    blockControls = false;
}

export function stopMeasureMode() {
    measureMode = false;
    clearMeasureState();
    blockControls = false;
}

export function isMeasureModeActive() {
    return measureMode;
}

// React popup буде викликати цю функцію і передавати realMM
export function applyCalibration(realMM) {
    if (measurePoints.length < 2) return;

    const distModel = measurePoints[0].distanceTo(measurePoints[1]);

    if (distModel > 0) {
        scaleFactor = realMM / distModel;
    }

    clearMeasureState();
    measureMode = false;
}

export function getScaleFactor() {
    return scaleFactor;
}

// Викликається viewerCore на кожен клік сцени
export function handleSceneClick(point) {
    if (!measureMode) return false;

    placeMeasureMarker(point);

    if (measurePoints.length === 2) {
        const distModel = measurePoints[0].distanceTo(measurePoints[1]);
        const distReal = distModel * scaleFactor;

        console.log("distance:", distModel, "model units →", distReal, "mm");

        // якщо scaleFactor = 1, вводимо калібрування
        if (scaleFactor === 1) {
            return "CALIBRATION_REQUIRED";
        } else {
            return { mm: distReal };
        }
    }

    return true;
}

// Викликається з animate()
export function updateMeasureVisualization() {
    const { camera } = getSceneState();

    // Скалювання точок
    for (let m of measureMarkers) {
        const dist = camera.position.distanceTo(m.position);
        const scale = dist * 0.02;
        m.scale.setScalar(scale);
    }

    // Лінія
    if (measureLine && measurePoints.length === 2) {
        measureLine.geometry.setFromPoints([measurePoints[0], measurePoints[1]]);
        measureLine.geometry.attributes.position.needsUpdate = true;
    }
}

// =====================================================================
// ---------------------------- INTERNALS -------------------------------
// =====================================================================

function clearMeasureState() {
    const { scene } = getSceneState();

    measurePoints = [];

    measureMarkers.forEach(m => scene.remove(m));
    measureMarkers = [];

    if (measureLine) {
        scene.remove(measureLine);
        measureLine.geometry.dispose();
        measureLine.material.dispose();
        measureLine = null;
    }
}

function placeMeasureMarker(point) {
    const { scene } = getSceneState();

    measurePoints.push(point.clone());

    // створюємо "хрестик"
    const marker = createCrossMarker(point);
    measureMarkers.push(marker);
    scene.add(marker);

    // створити лінію якщо друга точка
    if (measurePoints.length === 2) {
        if (!measureLine) {
            const lineGeom = new THREE.BufferGeometry().setFromPoints(measurePoints);
            const lineMat = new THREE.LineBasicMaterial({ color: 0x00ff00, linewidth: 2 });
            measureLine = new THREE.Line(lineGeom, lineMat);
            scene.add(measureLine);
        } else {
            measureLine.geometry.setFromPoints(measurePoints);
        }
    }
}

function createCrossMarker(pos) {
    const group = new THREE.Group();

    // Розмір хрестика (авто-рескейл буде робити animate)
    const s = 0.01;

    const mat = new THREE.LineBasicMaterial({ color: 0x00ff00 });

    const h1 = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-s, 0, 0),
        new THREE.Vector3(s, 0, 0)
    ]);

    const h2 = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, -s, 0),
        new THREE.Vector3(0, s, 0)
    ]);

    const line1 = new THREE.Line(h1, mat);
    const line2 = new THREE.Line(h2, mat);

    group.add(line1);
    group.add(line2);

    group.position.copy(pos);
    return group;
}
