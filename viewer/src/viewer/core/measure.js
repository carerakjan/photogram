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
import { setActiveTool, setActiveMode, clearActiveTool } from "./toolState";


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

    const dist = measurePoints[0].distanceTo(measurePoints[1]);
    if (dist > 0) scaleFactor = realMM / dist;

    clearCalibration();
}

export function isCalibrationMode() {
    return measureMode;
}

export function handleCalibrationClick(worldPoint) {
    if (!measureMode) return false;

    placeMeasureMarker(worldPoint);

    if (measurePoints.length === 2) {
        const dModel = measurePoints[0].distanceTo(measurePoints[1]);
        const dReal = dModel * scaleFactor;

        if (scaleFactor === 1) return "CALIBRATION_REQUIRED";
        return { mm: dReal };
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

    obj.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(obj);
    const size = bb.getSize(new THREE.Vector3());
    const center = bb.getCenter(new THREE.Vector3());

    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    const mat = new THREE.MeshBasicMaterial({
        color: 0x4da6ff,
        transparent: true,
        opacity: 0.15,
        depthWrite: false
    });

    box = new THREE.Mesh(geom, mat);
    box.position.copy(center);
    scene.add(box);

    // -------------------------------
    // ✨ Додаємо ребра (EdgesGeometry)
    // -------------------------------
    const edges = new THREE.EdgesGeometry(geom);
    const edgeLines = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
            color: 0x4da6ff,
            linewidth: 1,
            transparent: true,
            opacity: 0.9
        })
    );
    box.add(edgeLines);

    const TransformControls =
        require("three/examples/jsm/controls/TransformControls.js")
            .TransformControls;

    boxControls = new TransformControls(camera, renderer.domElement);
    boxControls.attach(box);
    boxControls.setMode("scale"); // дефолт
    boxControls.setSpace("local");

    setActiveTool("measureBox", "scale");

    boxControls.addEventListener("dragging-changed", e => {
        getControls().enabled = !e.value;
    });

    scene.add(boxControls);
}

export function cancelMeasureBox() {
    clearMeasureBox();
}

export function setMeasureBoxMode(mode) {
    if (!boxControls) return;
    if (!["translate", "scale", "rotate"].includes(mode)) return;

    boxControls.setMode(mode);
    setActiveMode(mode);
}

export function getMeasureBoxSizeMM() {
    if (!box) return null;

    const worldSize = getBoxWorldSize(box); // world units
    return worldSize.multiplyScalar(scaleFactor); // → mm
}

// ======================================================================
// INTERNAL HELPERS
// ======================================================================

// ---- Calibration ----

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

    const marker = createMarker(point);
    measureMarkers.push(marker);
    scene.add(marker);

    if (measurePoints.length === 2) {
        if (!measureLine) {
            const g = new THREE.BufferGeometry().setFromPoints(measurePoints);
            const m = new THREE.LineBasicMaterial({ color: 0x00ff00 });
            measureLine = new THREE.Line(g, m);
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

    group.add(new THREE.Line(h1, mat));
    group.add(new THREE.Line(h2, mat));
    group.position.copy(pos);

    return group;
}

// ---- Measure Box ----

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
    clearActiveTool();
}

// The box's own edge lengths (geometry x world scale), so a rotated box reports its
// L/W/H rather than the larger axis-aligned box around it.
function getBoxWorldSize(mesh) {
    const p = mesh.geometry.parameters;
    const s = new THREE.Vector3();
    mesh.updateMatrixWorld(true);
    mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    return new THREE.Vector3(p.width * Math.abs(s.x), p.height * Math.abs(s.y), p.depth * Math.abs(s.z));
}

export function getMeasureBoxControls() {
    return boxControls;
}

// ---- Reset ----

function clearAllStates() {
    clearCalibration();
    clearMeasureBox();
    measureMode = false;
}
