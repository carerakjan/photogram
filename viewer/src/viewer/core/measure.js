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
    // Minimum oriented box around the actual vertices (model is levelled, up = +Y):
    // the model's heading around Y is arbitrary, so an axis-aligned box would be too big.
    const fit = fitOrientedBox(obj);
    let size, center, yaw = 0;
    if (fit) {
        ({ size, center, yaw } = fit);
    } else {
        const bb = new THREE.Box3().setFromObject(obj, true);
        size = bb.getSize(new THREE.Vector3());
        center = bb.getCenter(new THREE.Vector3());
    }

    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    const mat = new THREE.MeshBasicMaterial({
        color: 0x4da6ff,
        transparent: true,
        opacity: 0.15,
        depthWrite: false
    });

    box = new THREE.Mesh(geom, mat);
    box.position.copy(center);
    box.rotation.y = yaw;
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

// Minimum-area rectangle in the horizontal (XZ) plane of the model's world-space vertices
// (convex hull + one hull edge per candidate orientation), height = Y extent.
// Returns { size: Vector3 (local x = along the rectangle edge, y = up, z), center, yaw } or null.
function fitOrientedBox(obj, maxPoints = 300000) {
    const pts = []; // [x, z]
    let yMin = Infinity, yMax = -Infinity;
    let total = 0;
    obj.traverse(o => {
        if ((o.isMesh || o.isPoints) && o.geometry?.attributes?.position && o.visible !== false) {
            total += o.geometry.attributes.position.count;
        }
    });
    if (!total) return null;
    const step = Math.max(1, Math.floor(total / maxPoints));
    const v = new THREE.Vector3();
    obj.traverse(o => {
        if (!(o.isMesh || o.isPoints) || !o.geometry?.attributes?.position || o.visible === false) return;
        const pos = o.geometry.attributes.position;
        const idx = o.geometry.index;
        // With an index, only vertices referenced by triangles count (crop/delete keep unused ones).
        if (idx && o.isMesh) {
            const used = new Uint8Array(pos.count);
            for (let i = 0; i < idx.count; i++) used[idx.getX(i)] = 1;
            for (let i = 0; i < pos.count; i += 1) {
                if (!used[i] || i % step) continue;
                v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                pts.push([v.x, v.z]); if (v.y < yMin) yMin = v.y; if (v.y > yMax) yMax = v.y;
            }
        } else {
            for (let i = 0; i < pos.count; i += step) {
                v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                pts.push([v.x, v.z]); if (v.y < yMin) yMin = v.y; if (v.y > yMax) yMax = v.y;
            }
        }
    });
    if (pts.length < 3) return null;

    // Convex hull (monotone chain).
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of pts) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
        lower.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
        const p = pts[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
        upper.push(p);
    }
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
    if (hull.length < 3) return null;

    // The minimum-area rectangle has a side collinear with a hull edge.
    let best = null;
    for (let i = 0; i < hull.length; i++) {
        const a = hull[i], b = hull[(i + 1) % hull.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1e-12) continue;
        const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len; // edge direction
        let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
        for (const p of hull) {
            const u = p[0] * ux + p[1] * uz, w = -p[0] * uz + p[1] * ux;
            if (u < u0) u0 = u; if (u > u1) u1 = u; if (w < w0) w0 = w; if (w > w1) w1 = w;
        }
        const area = (u1 - u0) * (w1 - w0);
        if (!best || area < best.area) best = { area, ux, uz, u0, u1, w0, w1 };
    }
    const { ux, uz, u0, u1, w0, w1 } = best;
    const cu = (u0 + u1) / 2, cw = (w0 + w1) / 2;
    // Back to world: p = u * (ux, uz) + w * (-uz, ux)
    const cx = cu * ux - cw * uz, cz = cu * uz + cw * ux;
    // Box local +X along (ux, uz): rotation about Y by yaw maps (1,0,0) to (cos yaw, 0, -sin yaw).
    const yaw = Math.atan2(-uz, ux);
    return {
        size: new THREE.Vector3(u1 - u0, yMax - yMin, w1 - w0),
        center: new THREE.Vector3(cx, (yMin + yMax) / 2, cz),
        yaw
    };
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
