// ======================================================================
//  src/viewer/core/mirror.js
//  Complete a one-sided capture by symmetry (boats, cars: left/right mirror images).
//
//  The model is levelled (up = +Y), so the symmetry plane is vertical: n = (cos a, 0, sin a),
//  n·p = d. It is found automatically: reflect the points and count how many land on the model
//  again. Symmetric parts that were captured whole (a deck with hatches and an emblem on the
//  centre line) then lie on themselves. Points close to the candidate plane are left out of the
//  score: they map onto themselves for any plane through them (e.g. the plane of a flat hull
//  side), which would otherwise win.
//  The operator sees the reflected half as a translucent preview, can adjust angle / offset and
//  Apply: the reflected copy becomes part of the model, so Measure Box includes it.
//  Dimensions across the symmetry plane are an ESTIMATE (assumes a symmetric object).
// ======================================================================

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

let plane = null;     // { angle (rad), d, score, near }
let base = null;      // { angle0, dMin, dMax }
let preview = null;   // THREE.Group (world space)
let samples = null;   // Float32Array xyz, world space

// ---------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------

/** Finds the symmetry plane and shows the preview. Returns info for the panel or null. */
export function startMirror() {
    cancelMirror();
    const model = getCurrentModel();
    if (!model) return null;
    model.updateMatrixWorld(true);
    samples = samplePoints(model, 40000);
    if (samples.length < 300) return null;

    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const eps = 0.015 * size.length();          // "lands on the model" tolerance (coarse meshes)
    const near = 0.04 * Math.max(size.x, size.z); // ignore points this close to the plane

    // Start: the plane runs along the long axis (PCA of the footprint) through the BOW TIP,
    // which lies on the centre line of any symmetric hull even when only one side was filmed.
    // A free search for "what reflects onto itself" has no clear optimum on a half model:
    // only the deck can match.
    const angle0 = longAxisNormalAngle(samples);
    const tip = bowTip(samples, angle0);
    const d0 = Math.cos(angle0) * tip[0] + Math.sin(angle0) * tip[1];

    const grid = buildGrid(samples, eps);
    const fine = subsample(samples, 15000);
    const range = (ang) => projRange(samples, ang);
    const [lo0, hi0] = range(angle0);
    const span = hi0 - lo0;

    // Local refinement around the start (±10 deg, ±10 % of the width) by the reflection match;
    // accepted only if clearly better, otherwise the bow-tip plane stays.
    const start = { angle: angle0, d: d0, score: scorePlane(fine, grid, eps, angle0, d0, near) ?? 0 };
    let best = start;
    for (let da = -10; da <= 10; da += 0.5)
        for (let k = -20; k <= 20; k++) {
            const ang = angle0 + THREE.MathUtils.degToRad(da), d = d0 + k * 0.005 * span;
            const s = scorePlane(fine, grid, eps, ang, d, near);
            if (s != null && s > best.score) best = { angle: ang, d, score: s };
        }
    if (best.score < start.score * 1.2 + 0.02) best = start;
    plane = { ...best, near, eps };
    const [lo, hi] = range(plane.angle);
    base = { angle0: plane.angle, d0: plane.d, dMin: lo, dMax: hi, eps, near, fine, grid };
    drawPreview();
    return info();
}

/** Manual adjustment: angle offset (deg) from the auto result, offset of the plane (model units). */
export function setMirror(angleOffsetDeg, dOffset) {
    if (!base) return null;
    const ang = base.angle0 + THREE.MathUtils.degToRad(angleOffsetDeg);
    const d = base.d0 + dOffset;
    plane = { ...plane, angle: ang, d, score: scorePlane(base.fine, base.grid, base.eps, ang, d, base.near) ?? 0 };
    drawPreview();
    return info();
}

export function applyMirror() {
    const model = getCurrentModel();
    if (!model || !plane) return false;
    const parts = buildMirrored(model, false);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const group = new THREE.Group();
    group.name = "mirrored-half (symmetry estimate)";
    parts.forEach(m => { m.geometry.applyMatrix4(inv); group.add(m); });
    model.add(group);
    clearPreview();
    plane = null; base = null; samples = null;
    return true;
}

export function cancelMirror() {
    clearPreview();
    plane = null; base = null; samples = null;
}

// ---------------------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------------------

function info() {
    return {
        angleDeg: THREE.MathUtils.radToDeg(plane.angle),
        d: plane.d,
        score: plane.score,
        dRange: base ? (base.dMax - base.dMin) : 1
    };
}

function reflectionMatrix(ang, d) {
    const n = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    // p' = p - 2 (n·p - d) n  ->  (I - 2 n n^T) p + 2 d n
    const m = new THREE.Matrix4().set(
        1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 2 * d * n.x,
        -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 2 * d * n.y,
        -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, 2 * d * n.z,
        0, 0, 0, 1
    );
    return m;
}

function samplePoints(model, maxPoints) {
    let total = 0;
    model.traverse(o => { if (o.isMesh && o.geometry?.attributes?.position) total += o.geometry.attributes.position.count; });
    const step = Math.max(1, Math.floor(total / maxPoints));
    const out = [];
    const v = new THREE.Vector3();
    model.traverse(o => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        const pos = o.geometry.attributes.position;
        const idx = o.geometry.index;
        let used = null;
        if (idx) { used = new Uint8Array(pos.count); for (let i = 0; i < idx.count; i++) used[idx.getX(i)] = 1; }
        for (let i = 0; i < pos.count; i += step) {
            if (used && !used[i]) continue;
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            out.push(v.x, v.y, v.z);
        }
    });
    return Float32Array.from(out);
}

function subsample(P, n) {
    const cnt = P.length / 3;
    if (cnt <= n) return P;
    const step = cnt / n, out = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const i = Math.floor(k * step) * 3; out[3 * k] = P[i]; out[3 * k + 1] = P[i + 1]; out[3 * k + 2] = P[i + 2]; }
    return out;
}

function longAxisNormalAngle(P) {
    let mx = 0, mz = 0; const n = P.length / 3;
    for (let i = 0; i < P.length; i += 3) { mx += P[i]; mz += P[i + 2]; }
    mx /= n; mz /= n;
    let sxx = 0, szz = 0, sxz = 0;
    for (let i = 0; i < P.length; i += 3) { const x = P[i] - mx, z = P[i + 2] - mz; sxx += x * x; szz += z * z; sxz += x * z; }
    const axis = 0.5 * Math.atan2(2 * sxz, sxx - szz); // direction of the long axis
    return axis + Math.PI / 2;                          // plane normal is perpendicular to it
}

/** Bow tip in XZ: of the two ends along the long axis, the narrower one; its mean position. */
function bowTip(P, normalAngle) {
    const ua = normalAngle - Math.PI / 2;               // long-axis direction
    const u = [Math.cos(ua), Math.sin(ua)], n = [Math.cos(normalAngle), Math.sin(normalAngle)];
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i += 3) { const s = u[0] * P[i] + u[1] * P[i + 2]; if (s < lo) lo = s; if (s > hi) hi = s; }
    const cut = 0.04 * (hi - lo);
    const end = (sel) => {
        let sx = 0, sz = 0, c = 0, tMin = Infinity, tMax = -Infinity;
        for (let i = 0; i < P.length; i += 3) {
            const s = u[0] * P[i] + u[1] * P[i + 2];
            if (!sel(s)) continue;
            const t = n[0] * P[i] + n[1] * P[i + 2];
            sx += P[i]; sz += P[i + 2]; c++; if (t < tMin) tMin = t; if (t > tMax) tMax = t;
        }
        return c ? { p: [sx / c, sz / c], spread: tMax - tMin } : { p: [0, 0], spread: Infinity };
    };
    const a = end(s => s <= lo + cut), b = end(s => s >= hi - cut);
    return (a.spread <= b.spread ? a : b).p;
}

function projRange(P, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i += 3) { const t = c * P[i] + s * P[i + 2]; if (t < lo) lo = t; if (t > hi) hi = t; }
    return [lo, hi];
}

// Occupied cells of a voxel grid with cell = eps (numeric hash: fast; rare collisions are harmless).
const cellKey = (ix, iy, iz) => ((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) | 0;

function buildGrid(P, eps) {
    const g = new Set();
    for (let i = 0; i < P.length; i += 3)
        g.add(cellKey(Math.floor(P[i] / eps), Math.floor(P[i + 1] / eps), Math.floor(P[i + 2] / eps)));
    return g;
}

function scorePlane(P, grid, eps, ang, d, near) {
    const c = Math.cos(ang), s = Math.sin(ang);
    let hit = 0, cnt = 0;
    for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        const t = c * x + s * z - d;
        if (Math.abs(t) < near) continue;
        cnt++;
        const rx = x - 2 * t * c, rz = z - 2 * t * s;
        const ix = Math.floor(rx / eps), iy = Math.floor(y / eps), iz = Math.floor(rz / eps);
        let found = false;
        for (let a = -1; a <= 1 && !found; a++)
            for (let b = -1; b <= 1 && !found; b++)
                for (let e = -1; e <= 1 && !found; e++)
                    if (grid.has(cellKey(ix + a, iy + b, iz + e))) found = true;
        if (found) hit++;
    }
    return cnt >= 50 ? hit / cnt : null;
}

/** Reflected copies of every mesh of the model, in WORLD space. */
function buildMirrored(model, translucent) {
    const R = reflectionMatrix(plane.angle, plane.d);
    const parts = [];
    model.traverse(o => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        const g = o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        g.applyMatrix4(R);
        flipWinding(g);
        g.computeVertexNormals();
        let mat;
        if (translucent) {
            mat = new THREE.MeshStandardMaterial({ color: 0x74c0fc, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
        } else {
            mat = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
            (Array.isArray(mat) ? mat : [mat]).forEach(m => { m.side = THREE.DoubleSide; });
        }
        parts.push(new THREE.Mesh(g, mat));
    });
    return parts;
}

// A reflection turns triangles inside out: swap two corners of each triangle.
function flipWinding(g) {
    if (g.index) {
        const a = g.index.array;
        for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
        g.index.needsUpdate = true;
    } else {
        for (const name of Object.keys(g.attributes)) {
            const attr = g.attributes[name], sz = attr.itemSize, arr = attr.array;
            for (let i = 0; i < attr.count; i += 3) {
                for (let k = 0; k < sz; k++) {
                    const p = (i + 1) * sz + k, q = (i + 2) * sz + k;
                    const t = arr[p]; arr[p] = arr[q]; arr[q] = t;
                }
            }
            attr.needsUpdate = true;
        }
    }
}

function drawPreview() {
    clearPreview();
    const model = getCurrentModel();
    if (!model || !plane) return;
    const { scene } = getSceneState();
    preview = new THREE.Group();
    buildMirrored(model, true).forEach(m => preview.add(m));

    // the symmetry plane itself, as a thin translucent sheet
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const n = new THREE.Vector3(Math.cos(plane.angle), 0, Math.sin(plane.angle));
    const L = Math.max(size.x, size.z) * 1.2, H = size.y * 1.3;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(L, H),
        new THREE.MeshBasicMaterial({ color: 0xffa94d, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    const onPlane = c.clone().addScaledVector(n, plane.d - n.dot(c));
    sheet.position.copy(onPlane);
    sheet.lookAt(onPlane.clone().add(n));
    preview.add(sheet);
    scene.add(preview);
}

function clearPreview() {
    if (!preview) return;
    const { scene } = getSceneState();
    scene.remove(preview);
    preview.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
    preview = null;
}
