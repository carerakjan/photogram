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
const EDGE_MAX_POINTS = 24;
const SIDE_COLORS = [0x4dabf7, 0xff6b6b, 0x51cf66, 0xfcc419];

let active = false;
let onUpdate = null;
let mode = "corners";   // "corners": 4 corner clicks | "edges": 2+ clicks on each straight side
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

/** "corners" (4 clicks) or "edges" (2+ clicks per side; corners = intersections of fitted lines). */
export function setRectMode(m) {
    if (m !== "corners" && m !== "edges") return;
    mode = m;
    points = [];
    redraw();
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
    if (!r || r.incomplete) return null;
    setScaleFactor(r.scale);
    stopRectCalibration();
    return r;
}

// ---------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------

function computeRect() {
    if (mode === "edges") return computeEdges();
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
// Edge mode: a rectangle fitted to points clicked anywhere on its straight sides.
// Rounded, chipped or blurred corners do not matter: the corners are where the fitted
// lines meet. The rectangle model (two pairs of parallel, perpendicular sides) has 5
// parameters (heading + 4 side offsets), so the scatter of the clicks about the sides gives
// the statistical error; the aspect ratio vs the reference shows systematic errors
// (a bent or partly hidden reference) and is added to the uncertainty.
// ---------------------------------------------------------------------------------------

function computeEdges() {
    const N = points.length;
    if (N < 8) return null;
    const c = points.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / N);

    // Least-squares plane: normal = eigenvector of the smallest eigenvalue of the covariance.
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of points) {
        const d = [p.x - c.x, p.y - c.y, p.z - c.z];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
    }
    const { vectors, values } = jacobiEigen3(C);
    let k = 0; for (let i = 1; i < 3; i++) if (values[i] < values[k]) k = i;
    const n = new THREE.Vector3(vectors[0][k], vectors[1][k], vectors[2][k]).normalize();
    const u = new THREE.Vector3().subVectors(points[0], c);
    u.addScaledVector(n, -u.dot(n));
    if (u.lengthSq() === 0) return null;
    u.normalize();
    const v = new THREE.Vector3().crossVectors(n, u);

    const offPlane = points.map(p => Math.abs(new THREE.Vector3().subVectors(p, c).dot(n)));
    const P = points.map(p => { const d = new THREE.Vector3().subVectors(p, c); return [d.dot(u), d.dot(v)]; });

    // Heading: global search over 0..90 deg (a rectangle repeats every 90 deg), then refine.
    // A local search around the min-area rectangle of the clicks is not enough: when the clicks
    // stay away from the corners their hull is an octagon and its heading can be far off.
    // Fits that leave a side with < 2 clicks are not valid rectangles and are skipped.
    let best = null;
    const tryAngle = (th) => {
        const r = fitRectAt(P, th);
        if (!r) return;
        const cnt = [0, 0, 0, 0];
        r.side.forEach(s => cnt[s]++);
        if (cnt.some(x => x < 2)) return;
        if (!best || r.cost < best.cost) best = r;
    };
    for (let d = 0; d < 90; d += 0.25) tryAngle(THREE.MathUtils.degToRad(d));
    if (!best) {
        // report how the clicks fall at the min-area heading, so the panel can say which side lacks points
        const r = fitRectAt(P, minAreaAngle(P));
        const cnt = [0, 0, 0, 0];
        if (r) r.side.forEach(s => cnt[s]++);
        return { incomplete: true, sideCounts: cnt };
    }
    for (const step of [0.02, 0.002]) {
        const bth = best.th;
        for (let d = -12.5 * step; d <= 12.5 * step; d += step) tryAngle(bth + THREE.MathUtils.degToRad(d));
    }
    const f = best;

    const counts = [0, 0, 0, 0];
    f.side.forEach(s => counts[s]++);
    if (counts.some(x => x < 2)) {
        return { incomplete: true, sideCounts: counts };
    }

    // Extents along the two directions (model units).
    const A = f.off[1] - f.off[0];  // along e (sides 0/1 are the lines s = const)
    const B = f.off[3] - f.off[2];  // along g (sides 2/3 are the lines t = const)
    const aIsLong = A >= B;
    const refA = aIsLong ? ref.long : ref.short, refB = aIsLong ? ref.short : ref.long;

    const dof = Math.max(1, N - 5);
    const sigma = Math.sqrt(f.cost / dof);                      // click scatter, model units
    const dA = sigma * Math.sqrt(1 / counts[0] + 1 / counts[1]);
    const dB = sigma * Math.sqrt(1 / counts[2] + 1 / counts[3]);

    const scale = (A * refA + B * refB) / (A * A + B * B);       // mm per model unit
    const statPct = 100 * Math.sqrt(refA * refA * dA * dA + refB * refB * dB * dB) / (A * refA + B * refB);
    const sA = refA / A, sB = refB / B;
    const aspectPct = 100 * Math.abs(sA - sB) / (2 * scale);    // half the disagreement of the two sides
    const scaleUncPct = Math.sqrt(statPct * statPct + aspectPct * aspectPct);

    // Corners (for drawing) = intersections of the fitted lines, back in 3D.
    const e2 = [Math.cos(f.th), Math.sin(f.th)], g2 = [-Math.sin(f.th), Math.cos(f.th)];
    const to3 = (s, t) => {
        const x = s * e2[0] + t * g2[0], y = s * e2[1] + t * g2[1];
        return c.clone().addScaledVector(u, x).addScaledVector(v, y);
    };
    const ordered = [to3(f.off[0], f.off[2]), to3(f.off[1], f.off[2]), to3(f.off[1], f.off[3]), to3(f.off[0], f.off[3])];

    const lineResMM = f.res.map(r => Math.abs(r) * scale);
    const aspectModel = Math.max(A, B) / Math.min(A, B);
    const aspectRef = ref.long / ref.short;

    let objectMM = null;
    const model = getCurrentModel();
    if (model) {
        const s = new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3());
        objectMM = Math.max(s.x, s.y, s.z) * scale;
    }

    return {
        mode: "edges",
        scale,
        previousScale: getScaleFactor(),
        sidesMM: [A * scale, B * scale, A * scale, B * scale],
        refsMM: [refA, refB, refA, refB],
        sideCounts: counts,
        pointSide: f.side,
        lineRmsMM: sigma * scale,
        lineMaxMM: Math.max(...lineResMM),
        rmsMM: sigma * scale,
        statPct,
        aspectPct,
        scaleUncPct,
        maxAngleErr: 0,
        aspectModel,
        aspectRef,
        aspectErrPct: 100 * (aspectModel / aspectRef - 1),
        offPlaneMM: Math.max(...offPlane) * scale,
        objectMM,
        objectUncMM: objectMM != null ? objectMM * scaleUncPct / 100 : null,
        ordered
    };
}

/** Rectangle with heading th: assign each click to the nearest side, offsets = mean positions. */
function fitRectAt(P, th) {
    const e = [Math.cos(th), Math.sin(th)], g = [-Math.sin(th), Math.cos(th)];
    const s = P.map(p => p[0] * e[0] + p[1] * e[1]);
    const t = P.map(p => p[0] * g[0] + p[1] * g[1]);
    let off = [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
    let side = [];
    for (let it = 0; it < 4; it++) {
        side = P.map((_, i) => {
            const d = [Math.abs(s[i] - off[0]), Math.abs(s[i] - off[1]), Math.abs(t[i] - off[2]), Math.abs(t[i] - off[3])];
            let m = 0; for (let j = 1; j < 4; j++) if (d[j] < d[m]) m = j;
            return m;
        });
        const sum = [0, 0, 0, 0], cnt = [0, 0, 0, 0];
        side.forEach((sd, i) => { sum[sd] += sd < 2 ? s[i] : t[i]; cnt[sd]++; });
        off = off.map((o, j) => (cnt[j] ? sum[j] / cnt[j] : o));
    }
    if (off[1] - off[0] <= 0 || off[3] - off[2] <= 0) return null;
    const res = side.map((sd, i) => (sd < 2 ? s[i] : t[i]) - off[sd]);
    const cost = res.reduce((a, r) => a + r * r, 0);
    return { th, off, side, res, cost };
}

/** Heading of the minimum-area bounding rectangle (rotating the hull edges). */
function minAreaAngle(P) {
    const pts = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const H = lo.slice(0, -1).concat(up.slice(0, -1));
    let best = { area: Infinity, th: 0 };
    for (let i = 0; i < H.length; i++) {
        const a = H[i], b = H[(i + 1) % H.length];
        const th = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const e = [Math.cos(th), Math.sin(th)], g = [-Math.sin(th), Math.cos(th)];
        let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
        for (const p of H) {
            const s = p[0] * e[0] + p[1] * e[1], t = p[0] * g[0] + p[1] * g[1];
            s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
        }
        const area = (s1 - s0) * (t1 - t0);
        if (area < best.area) best = { area, th };
    }
    return best.th;
}

/** Eigen-decomposition of a symmetric 3x3 matrix (Jacobi). Columns of `vectors` are eigenvectors. */
function jacobiEigen3(M) {
    const a = M.map(r => r.slice());
    const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let sweep = 0; sweep < 50; sweep++) {
        let off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
        if (off < 1e-15) break;
        for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
            if (Math.abs(a[p][q]) < 1e-18) continue;
            const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
            const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
            const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
            for (let k = 0; k < 3; k++) {
                const akp = a[k][p], akq = a[k][q];
                a[k][p] = cs * akp - sn * akq; a[k][q] = sn * akp + cs * akq;
            }
            for (let k = 0; k < 3; k++) {
                const apk = a[p][k], aqk = a[q][k];
                a[p][k] = cs * apk - sn * aqk; a[q][k] = sn * apk + cs * aqk;
            }
            for (let k = 0; k < 3; k++) {
                const vkp = V[k][p], vkq = V[k][q];
                V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq;
            }
        }
    }
    return { values: [a[0][0], a[1][1], a[2][2]], vectors: V };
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
    const maxPoints = mode === "edges" ? EDGE_MAX_POINTS : 4;
    if (moved > CLICK_MAX_MOVE_PX || points.length >= maxPoints) return;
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
    const r = diag * (mode === "edges" ? 0.0015 : 0.0025);
    const fit = computeRect();
    const res = fit && !fit.incomplete ? fit : null;
    points.forEach((p, i) => {
        // edges mode: colour = side the click was assigned to (shows a wrong assignment at once)
        const color = res?.pointSide ? SIDE_COLORS[res.pointSide[i]]
            : i === points.length - 1 ? 0xffd43b : 0xff922b;
        const m = new THREE.Mesh(
            new THREE.SphereGeometry(r, 16, 12),
            new THREE.MeshBasicMaterial({ color, depthTest: false })
        );
        m.position.copy(p);
        m.renderOrder = 1000;
        scene.add(m);
        markers.push(m);
    });
    // corners mode: polyline through the clicks until 4; edges mode: only the fitted rectangle
    const loop = res ? res.ordered : mode === "edges" ? [] : points;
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
    const ok = r && !r.incomplete;
    onUpdate({
        mode,
        count: points.length,
        ref: { ...ref },
        sideCounts: r?.sideCounts || null,
        result: ok ? { ...r, ordered: undefined, pointSide: undefined } : null
    });
}
