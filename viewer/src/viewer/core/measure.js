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

/** Scale used by all measurements: model units -> mm (set by any calibration method). */
export function setScaleFactor(mmPerUnit) {
    if (mmPerUnit > 0 && isFinite(mmPerUnit)) scaleFactor = mmPerUnit;
}

export function resetScaleFactor() {
    scaleFactor = 1;
}

export function getScaleFactor() {
    return scaleFactor;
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
    // Handles hidden by default: the box is already fitted, a stray drag would change its size.
    // Move/Rotate/Scale Box or Show/Hide Gizmo bring them back.
    setMeasureBoxGizmoVisible(false);
}

export function cancelMeasureBox() {
    restorePerspectiveView();
    clearMeasureBox();
}

export function setMeasureBoxMode(mode) {
    if (!boxControls) return;
    if (!["translate", "scale", "rotate"].includes(mode)) return;

    boxControls.setMode(mode);
    setActiveMode(mode);
    setMeasureBoxGizmoVisible(true); // choosing Move/Rotate/Scale means the operator wants the handles
}

/** Show/hide the box handles. Hidden = they can't be grabbed by accident (box size stays). */
export function setMeasureBoxGizmoVisible(visible) {
    if (!boxControls) return;
    boxControls.visible = visible;
    boxControls.enabled = visible;
}

export function isMeasureBoxGizmoVisible() {
    return !!boxControls && boxControls.visible;
}

/**
 * Point the camera straight at a face of the measure box (in the box's own axes, not the
 * scene's), so the operator sees whether that face touches the object.
 * view: "top" | "side" (along the shorter horizontal edge) | "front" (along the longer one).
 */
export function viewAlongMeasureBox(view) {
    if (!box) return;
    const { camera } = getSceneState();
    const controls = getControls();
    box.updateMatrixWorld(true);
    const center = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    box.matrixWorld.decompose(center, q, s);
    const size = getBoxWorldSize(box);
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const ay = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const az = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const lengthAxis = size.x >= size.z ? ax : az;   // along the object's length
    const widthAxis = size.x >= size.z ? az : ax;

    let dir, up;
    if (view === "top") { dir = ay; up = lengthAxis.clone().negate(); }
    else if (view === "front") { dir = lengthAxis; up = ay; }
    else { dir = widthAxis; up = ay; }               // side

    // Near-orthographic view (very narrow field of view from far away): the near and far faces
    // of the box coincide, so it is visible whether a face touches the object. A perspective
    // view shows two different frames and hides the contact.
    if (!savedLens) savedLens = { fov: camera.fov, near: camera.near, far: camera.far };
    const radius = size.length() / 2;
    camera.fov = ORTHO_FOV_DEG;
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(ORTHO_FOV_DEG) / 2)) * 1.05;
    camera.near = dist * 0.1;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.up.copy(up);
    camera.lookAt(center);
    if (controls) { controls.target.copy(center); controls.update(); }
}

const ORTHO_FOV_DEG = 1;
let savedLens = null; // camera fov/near/far before the first box view

/** Back to the normal perspective camera, looking at the same point from a usual distance. */
export function restorePerspectiveView() {
    if (!savedLens) return;
    const { camera } = getSceneState();
    const controls = getControls();
    const target = controls ? controls.target.clone() : new THREE.Vector3();
    const dir = camera.position.clone().sub(target);
    const dist = dir.length() * Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)
        / Math.sin(THREE.MathUtils.degToRad(savedLens.fov) / 2);
    camera.fov = savedLens.fov; camera.near = savedLens.near; camera.far = savedLens.far;
    camera.updateProjectionMatrix();
    camera.position.copy(target).addScaledVector(dir.normalize(), dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    if (controls) controls.update();
    savedLens = null;
}

/**
 * Rotate the model (about the box centre) so the measure box becomes parallel to the scene
 * axes and grid: the object then stands "as in a container". The box keeps its size.
 */
export function alignModelToMeasureBox() {
    const obj = getCurrentModel();
    if (!box || !obj) return;
    box.updateMatrixWorld(true);
    const center = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    box.matrixWorld.decompose(center, q, s);
    const m = new THREE.Matrix4().makeTranslation(center.x, center.y, center.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q.clone().invert()))
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    obj.applyMatrix4(m);
    obj.updateMatrixWorld(true);
    box.quaternion.identity();
    box.updateMatrixWorld(true);
    const { camera } = getSceneState();
    camera.up.set(0, 1, 0);
}

// ------------------------- FINE ALIGN (sliders) -------------------------
// After alignModelToMeasureBox the box is parallel to the scene axes. The operator then
// rotates the model by small angles about the box centre: roll about the object's length,
// pitch about its width, yaw about the vertical. Angles are absolute from the start state,
// so moving a slider back to 0 restores it exactly.
let fineAlign = null; // { base: Matrix4, center: Vector3, lengthAxis, widthAxis }

export function beginFineAlign() {
    const obj = getCurrentModel();
    if (!box || !obj) return null;
    alignModelToMeasureBox();
    setMeasureBoxGizmoVisible(false); // sliders move the model; handles would only get in the way
    obj.updateMatrix();
    box.updateMatrixWorld(true);
    const size = getBoxWorldSize(box);
    fineAlign = {
        base: obj.matrix.clone(),
        center: box.getWorldPosition(new THREE.Vector3()),
        lengthAxis: size.x >= size.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1),
        widthAxis: size.x >= size.z ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
    };
    return { ok: true };
}

export function setFineAlign(rollDeg, pitchDeg, yawDeg) {
    const obj = getCurrentModel();
    if (!fineAlign || !obj) return;
    const d = THREE.MathUtils.degToRad;
    const c = fineAlign.center;
    const r = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 1, 0), d(yawDeg))
        .multiply(new THREE.Matrix4().makeRotationAxis(fineAlign.widthAxis, d(pitchDeg)))
        .multiply(new THREE.Matrix4().makeRotationAxis(fineAlign.lengthAxis, d(rollDeg)));
    const m = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(r)
        .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z))
        .multiply(fineAlign.base);
    m.decompose(obj.position, obj.quaternion, obj.scale);
    obj.updateMatrixWorld(true);
}

/** Refit the box tightly around the model in its current pose (keeps the box parallel to the axes). */
export function refitMeasureBox() {
    const obj = getCurrentModel();
    if (!box || !obj) return;
    obj.updateMatrixWorld(true);
    // Axis-parallel box from the exact vertex extents (the model has just been aligned to the axes).
    const bb = new THREE.Box3().setFromObject(obj, true);
    const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3());
    const old = box.geometry;
    box.geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    box.scale.set(1, 1, 1);
    box.quaternion.identity();
    box.position.copy(center);
    box.children.forEach(ch => {
        if (ch.isLineSegments) { ch.geometry.dispose(); ch.geometry = new THREE.EdgesGeometry(box.geometry); }
    });
    old.dispose();
    // fineAlign.center stays fixed for the whole session: sliders are absolute angles about it.
    box.updateMatrixWorld(true);
}

export function endFineAlign(apply) {
    const obj = getCurrentModel();
    if (fineAlign && obj && !apply) {
        fineAlign.base.decompose(obj.position, obj.quaternion, obj.scale);
        obj.updateMatrixWorld(true);
        refitMeasureBox();
    }
    fineAlign = null;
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
