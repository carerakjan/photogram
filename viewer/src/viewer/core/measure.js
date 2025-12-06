// ======================================================================
//  src/viewer/core/measure.js
//  ЄДИНЕ API ДЛЯ ВСІХ ВИМІРЮВАНЬ:
//  - Калібрування (2 точки → scaleFactor)
//  - Вимірювальний Box з гізмо
// ======================================================================

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { getControls } from "./controls";

// ======================================================================
// STATE
// ======================================================================

// --- Calibration ---
let measureMode = false;
let measurePoints = [];
let measureMarkers = [];
let measureLine = null;
let scaleFactor = 1; // model units → mm

// --- Measure Box ---
let box = null;
let boxControls = null;
let measureBoxActive = false;

// ======================================================================
// PUBLIC API
// ======================================================================

// ------------------------- CALIBRATION -------------------------

export function startCalibration() {
    clearAllStates();
    measureMode = true;
}

export function applyCalibration(realMM) {
    if (measurePoints.length < 2) return;
    const d = measurePoints[0].distanceTo(measurePoints[1]);
    if (d > 0) scaleFactor = realMM / d;

    clearCalibration();
}

export function isCalibrationMode() {
    return measureMode;
}

export function handleCalibrationClick(worldPoint) {
    if (!measureMode) return false;

    placeMeasureMarker(worldPoint);

    if (measurePoints.length === 2) {
        const distModel = measurePoints[0].distanceTo(measurePoints[1]);
        const distReal = distModel * scaleFactor;

        if (scaleFactor === 1) return "CALIBRATION_REQUIRED";
        return { mm: distReal };
    }

    return true;
}

// ------------------------- MEASURE BOX -------------------------

export function startMeasureBox() {
    clearAllStates();
    measureBoxActive = true;

    const obj = getCurrentModel();
    if (!obj) return;

    const { scene, camera, renderer } = getSceneState();

    // Build bounding box of model
    obj.updateMatrixWorld(true);
    const modelBB = new THREE.Box3().setFromObject(obj);
    const size = modelBB.getSize(new THREE.Vector3());
    const center = modelBB.getCenter(new THREE.Vector3());

    // Green semi-transparent box
    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    const mat = new THREE.MeshBasicMaterial({
        color: 0x4da6ff,
        transparent: true,
        opacity: 0.1
    });

    box = new THREE.Mesh(geom, mat);
    box.position.copy(center);
    scene.add(box);

    // Gizmo
    const TransformControls =
        require("three/examples/jsm/controls/TransformControls.js")
            .TransformControls;

    boxControls = new TransformControls(camera, renderer.domElement);
    boxControls.attach(box);
    boxControls.setMode("scale");
    boxControls.setSpace("local");

    scene.add(boxControls);

    boxControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });
}

export function cancelMeasureBox() {
    clearMeasureBox();
}

export function getMeasureBoxSizeMM() {
    if (!box) return null;

    const s = new THREE.Vector3();
    box.scale.clone().multiply(box.geometry.parameters).toArray();

    let dimsModel = new THREE.Vector3(
        box.geometry.parameters.width * box.scale.x,
        box.geometry.parameters.height * box.scale.y,
        box.geometry.parameters.depth * box.scale.z
    );

    return dimsModel.multiplyScalar(scaleFactor);
}

// ======================================================================
// INTERNAL HELPERS (NOT EXPORTED)
// ======================================================================

// --------------------------- CALIBRATION HELPERS ---------------------------

function clearCalibration() {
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

    measureMode = false;
}

function placeMeasureMarker(point) {
    const { scene } = getSceneState();

    measurePoints.push(point.clone());

    const m = createMarker(point);
    measureMarkers.push(m);
    scene.add(m);

    // If second point → create/update line
    if (measurePoints.length === 2) {
        if (!measureLine) {
            const geom = new THREE.BufferGeometry().setFromPoints(measurePoints);
            const mat = new THREE.LineBasicMaterial({ color: 0x00ff00 });
            measureLine = new THREE.Line(geom, mat);
            scene.add(measureLine);
        } else {
            measureLine.geometry.setFromPoints(measurePoints);
        }
    }
}

function createMarker(pos) {
    const group = new THREE.Group();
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

// --------------------------- MEASURE BOX HELPERS ---------------------------

function clearMeasureBox() {
    const { scene } = getSceneState();

    if (box) {
        scene.remove(box);
        box.geometry.dispose();
        box.material.dispose();
        box = null;
    }

    if (boxControls) {
        scene.remove(boxControls);
        boxControls.dispose?.();
        boxControls = null;
    }

    measureBoxActive = false;
}

// --------------------------- GLOBAL RESET ---------------------------

function clearAllStates() {
    clearCalibration();
    clearMeasureBox();
    measureMode = false;
    measureBoxActive = false;
}

// ======================================================================
// ANIMATION UPDATE (optional)
// ======================================================================

export function updateMeasureVisualization() {
    const { camera } = getSceneState();

    // scale markers dynamically
    measureMarkers.forEach(m => {
        const d = camera.position.distanceTo(m.position);
        m.scale.setScalar(d * 0.02);
    });

    // update calibration line
    if (measureLine && measurePoints.length === 2) {
        measureLine.geometry.setFromPoints(measurePoints);
        measureLine.geometry.attributes.position.needsUpdate = true;
    }
}

export function setMeasureBoxMode(mode) {
    if (!boxControls) return;
    boxControls.setMode(mode);  // "translate" | "scale"
}

