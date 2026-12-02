// ======================================================================
//  src/viewer/core/calibrateRect.js
//  Scale calibration from a rectangle of known size (licence plate, A4 sheet, marker).
//
//  Why not two points: one click error goes straight into the scale, and two clicked
//  points need not lie on the reference surface. Here the operator clicks the 4 corners;
//  we fit their plane, project the corners onto it, and take the scale from all 4 sides
//  (least squares). Disagreement between sides / corner angles / aspect ratio gives an
//  honest uncertainty that is shown to the operator before Apply.
// ======================================================================

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { raycastFromMouseEvent } from "./raycast";
import { setScaleFactor, getScaleFactor } from "./measure";

const CLICK_MAX_MOVE_PX = 5; // a drag (orbit) is not a click

let active = false;
let onUpdate = null;
let ref = { long: 520, short: 112 }; // mm
let points = [];        // THREE.Vector3, click order
let markers = [];
let outline = null;
let downAt = null;

// ---------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------

export function startRectCalibration(cb) {
    stopRectCalibration();
    active = true;
    onUpdate = cb;
    points = [];
    const { renderer } = getSceneState();
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    emit();
}

export function stopRectCalibration() {
    if (!active) return;
    active = false;
    const { renderer } = getSceneState();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    clearGraphics();
    points = [];
    onUpdate = null;
}

export function isRectCalibrationActive() {
    return active;
}

/** Reference rectangle size in mm (order does not matter). */
export function setRectReference(a, b) {
    const x = Math.abs(+a), y = Math.abs(+b);
    if (!(x > 0 && y > 0)) return;
    ref = { long: Math.max(x, y), short: Math.min(x, y) };
    emit();
}

export function undoRectPoint() {
    points.pop();
    redraw();
    emit();
}

export function resetRectPoints() {
    points = [];
    redraw();
    emit();
}

/** Apply the computed scale (mm per model unit). Returns the result or null. */
export function applyRectCalibration() {
    const r = computeRect();
    if (!r) return null;
    setScaleFactor(r.scale);
    stopRectCalibration();
    return r;
}

// ---------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------

function computeRect() {
    if (points.length !== 4) return null;
    const c = points.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(0.25);

    // Plane normal: of the three ways to pair 4 points into "diagonals", the true diagonals
    // of a convex quad give the largest cross product.
    const pairings = [[0, 2, 1, 3], [0, 1, 2, 3], [0, 3, 1, 2]];
    let n = null, best = -1;
    for (const [a, b, d, e] of pairings) {
        const v = new THREE.Vector3().subVectors(points[b], points[a])
            .cross(new THREE.Vector3().subVectors(points[e], points[d]));
        if (v.length() > best) { best = v.length(); n = v; }
    }
    if (!n || best === 0) return null;
    n.normalize();

    // Project onto the plane; how far the clicks were off it (should be ~0 for a flat plate).
    const offPlane = points.map(p => Math.abs(new THREE.Vector3().subVectors(p, c).dot(n)));
    const proj = points.map(p => p.clone().addScaledVector(n, -new THREE.Vector3().subVectors(p, c).dot(n)));

    // Order the corners around the centre, whatever the click order was.
    const u = new THREE.Vector3().subVectors(proj[0], c).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    const ordered = proj
        .map(p => ({ p, a: Math.atan2(new THREE.Vector3().subVectors(p, c).dot(v), new THREE.Vector3().subVectors(p, c).dot(u)) }))
        .sort((x, y) => x.a - y.a).map(o => o.p);

    const sides = [0, 1, 2, 3].map(i => ordered[i].distanceTo(ordered[(i + 1) % 4]));
    // Opposite sides are pairs (0,2) and (1,3); the longer pair is the reference's long side.
    const pairA = (sides[0] + sides[2]) / 2, pairB = (sides[1] + sides[3]) / 2;
    const refs = pairA >= pairB
        ? [ref.long, ref.short, ref.long, ref.short]
        : [ref.short, ref.long, ref.short, ref.long];

    // Least squares: scale s minimising sum (s*m_i - r_i)^2.
    let num = 0, den = 0;
    sides.forEach((m, i) => { num += m * refs[i]; den += m * m; });
    const scale = num / den; // mm per model unit
    const residuals = sides.map((m, i) => scale * m - refs[i]); // mm
    const rmsMM = Math.sqrt(residuals.reduce((s, e) => s + e * e, 0) / 4);

    // Standard error of the least-squares scale: the click error per side (sigma from the
    // residuals, 3 degrees of freedom) over sqrt(sum ref_i^2). Long sides weigh more, as they
    // do in the scale itself; an equal-weight spread of per-side scales overstated it ~3x
    // whenever a short (112 mm) side was clicked a few mm off.
    const sigmaMM = Math.sqrt(residuals.reduce((s, e) => s + e * e, 0) / 3);
    const scaleUncPct = 100 * sigmaMM / Math.sqrt(refs.reduce((s, r) => s + r * r, 0));

    const angles = [0, 1, 2, 3].map(i => {
        const a = ordered[(i + 3) % 4].clone().sub(ordered[i]);
        const b = ordered[(i + 1) % 4].clone().sub(ordered[i]);
        return THREE.MathUtils.radToDeg(a.angleTo(b));
    });
    const maxAngleErr = Math.max(...angles.map(x => Math.abs(x - 90)));

    const aspectModel = Math.max(pairA, pairB) / Math.min(pairA, pairB);
    const aspectRef = ref.long / ref.short;

    // What the uncertainty means on the whole object (its largest extent).
    let objectMM = null;
    const model = getCurrentModel();
    if (model) {
        const s = new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3());
        objectMM = Math.max(s.x, s.y, s.z) * scale;
    }

    return {
        scale,
        previousScale: getScaleFactor(),
        sidesMM: sides.map(m => m * scale),
        refsMM: refs,
        residualsMM: residuals,
        rmsMM,
        scaleUncPct,
        maxAngleErr,
        aspectModel,
        aspectRef,
        aspectErrPct: 100 * (aspectModel / aspectRef - 1),
        offPlaneMM: Math.max(...offPlane) * scale,
        objectMM,
        objectUncMM: objectMM != null ? objectMM * scaleUncPct / 100 : null,
        ordered
    };
}

// ---------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------

function onPointerDown(e) {
    if (e.button !== 0) return;
    downAt = { x: e.clientX, y: e.clientY };
}

function onPointerUp(e) {
    if (e.button !== 0 || !downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > CLICK_MAX_MOVE_PX || points.length >= 4) return;
    const hit = raycastFromMouseEvent(e);
    if (!hit) return;
    points.push(hit);
    redraw();
    emit();
}

// ---------------------------------------------------------------------------------------
// Graphics: corner markers + outline (drawn on top of the model)
// ---------------------------------------------------------------------------------------

function clearGraphics() {
    const { scene } = getSceneState();
    markers.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
    markers = [];
    if (outline) { scene.remove(outline); outline.geometry.dispose(); outline.material.dispose(); outline = null; }
}

function redraw() {
    clearGraphics();
    const { scene } = getSceneState();
    const model = getCurrentModel();
    const diag = model ? new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3()).length() : 1;
    const r = diag * 0.0025;
    points.forEach((p, i) => {
        const m = new THREE.Mesh(
            new THREE.SphereGeometry(r, 16, 12),
            new THREE.MeshBasicMaterial({ color: i === points.length - 1 ? 0xffd43b : 0xff922b, depthTest: false })
        );
        m.position.copy(p);
        m.renderOrder = 1000;
        scene.add(m);
        markers.push(m);
    });
    const res = computeRect();
    const loop = res ? res.ordered : points;
    if (loop.length >= 2) {
        const g = new THREE.BufferGeometry().setFromPoints(res ? [...loop, loop[0]] : loop);
        outline = new THREE.Line(g, new THREE.LineBasicMaterial({ color: res ? 0x51cf66 : 0xffd43b, depthTest: false }));
        outline.renderOrder = 1000;
        scene.add(outline);
    }
}

function emit() {
    if (!onUpdate) return;
    const r = computeRect();
    onUpdate({ count: points.length, ref: { ...ref }, result: r ? { ...r, ordered: undefined } : null });
}
