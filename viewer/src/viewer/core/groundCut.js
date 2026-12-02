// src/viewer/core/groundCut.js
//
// Ground levelling and removal:
//   1) RANSAC finds the dominant near-horizontal plane (the ground),
//   2) least squares refines it on the inliers, then again on the ground around
//      the object only (the far ground is often slightly curved),
//   3) the model is rotated/moved so the ground is the plane y = 0 (up = +Y),
//   4) the operator picks the cut height with a live preview; Apply removes
//      triangles lying entirely below it. Triangles that only touch the cut
//      (bottom of the tyres) are kept, so the object's height is not reduced.

import * as THREE from "three";
import numeric from "numeric";
import { getCurrentModel } from "./modelLoader";

const MAX_SAMPLES = 60000;
const ITERATIONS = 400;
// Inlier distance as a fraction of the model's bounding-box diagonal.
const INLIER_FRACTION = 0.004;
// Ground layer to remove = this many robust sigmas of the ground points above the plane.
const CUT_SIGMAS = 3.0;

function collectSample(obj) {
    const nodes = [];
    let total = 0;
    obj.traverse(n => {
        if ((n.isMesh || n.isPoints) && n.geometry?.attributes?.position) {
            nodes.push(n);
            total += n.geometry.attributes.position.count;
        }
    });
    const stride = Math.max(1, Math.ceil(total / MAX_SAMPLES));
    const pts = [];
    const v = new THREE.Vector3();
    for (const n of nodes) {
        const pos = n.geometry.attributes.position;
        for (let i = 0; i < pos.count; i += stride) {
            pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld).clone());
        }
    }
    return pts;
}

// Only planes within this angle of the Y axis can be the ground. The pipeline delivers
// models with up = +Y (camera orientation), so a hull side or a wall is never taken
// for the ground; the margin also covers older, unaligned models (~25 deg off).
const MAX_GROUND_TILT_DEG = 30;
const MIN_ABS_NY = Math.cos(THREE.MathUtils.degToRad(MAX_GROUND_TILT_DEG));

function ransacPlane(pts, threshold) {
    let best = null, bestCount = 0;
    const plane = new THREE.Plane();
    for (let it = 0; it < ITERATIONS; it++) {
        const a = pts[(Math.random() * pts.length) | 0];
        const b = pts[(Math.random() * pts.length) | 0];
        const c = pts[(Math.random() * pts.length) | 0];
        plane.setFromCoplanarPoints(a, b, c);
        if (!isFinite(plane.normal.x) || plane.normal.lengthSq() < 0.5) continue;
        if (Math.abs(plane.normal.y) < MIN_ABS_NY) continue;
        let count = 0;
        for (const p of pts) if (Math.abs(plane.distanceToPoint(p)) < threshold) count++;
        if (count > bestCount) { bestCount = count; best = plane.clone(); }
    }
    return { plane: best, inliers: bestCount };
}

// Least-squares plane through the inliers (normal = smallest-variance axis).
function refinePlane(pts, plane, threshold) {
    const inl = pts.filter(p => Math.abs(plane.distanceToPoint(p)) < threshold);
    const c = new THREE.Vector3();
    inl.forEach(p => c.add(p));
    c.divideScalar(inl.length);
    const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of inl) {
        const d = [p.x - c.x, p.y - c.y, p.z - c.z];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += d[i] * d[j];
    }
    const eig = numeric.eig(cov);
    const vals = eig.lambda.x;
    let k = 0;
    if (vals[1] < vals[k]) k = 1;
    if (vals[2] < vals[k]) k = 2;
    const n = new THREE.Vector3(eig.E.x[0][k], eig.E.x[1][k], eig.E.x[2][k]).normalize();
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
}

function filterTriangles(node, keep) {
    const src = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    const pos = src.attributes.position;
    const extra = ["uv", "color"].filter(a => src.attributes[a]);
    const out = { position: [] };
    extra.forEach(a => (out[a] = []));
    const m = node.matrixWorld;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let removed = 0;
    for (let i = 0; i + 2 < pos.count; i += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, i + k).applyMatrix4(m);
        if (!keep(v[0], v[1], v[2])) { removed++; continue; }
        for (let k = i; k < i + 3; k++) {
            out.position.push(pos.getX(k), pos.getY(k), pos.getZ(k));
            for (const a of extra) {
                const attr = src.attributes[a];
                for (let j = 0; j < attr.itemSize; j++) out[a].push(attr.getComponent(k, j));
            }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(out.position, 3));
    for (const a of extra) g.setAttribute(a, new THREE.Float32BufferAttribute(out[a], src.attributes[a].itemSize));
    g.computeVertexNormals();
    node.geometry.dispose();
    node.geometry = g;
    return removed;
}

function filterPoints(node, keep) {
    const src = node.geometry;
    const pos = src.attributes.position;
    const extra = ["color"].filter(a => src.attributes[a]);
    const out = { position: [] };
    extra.forEach(a => (out[a] = []));
    const v = new THREE.Vector3();
    let removed = 0;
    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
        if (!keep(v)) { removed++; continue; }
        out.position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        for (const a of extra) {
            const attr = src.attributes[a];
            for (let j = 0; j < attr.itemSize; j++) out[a].push(attr.getComponent(i, j));
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(out.position, 3));
    for (const a of extra) g.setAttribute(a, new THREE.Float32BufferAttribute(out[a], src.attributes[a].itemSize));
    src.dispose();
    node.geometry = g;
    return removed;
}

/**
 * Finds the (near-horizontal) ground plane and levels the model on it: ground -> y = 0,
 * object above (+Y). Returns null and leaves the model untouched if there is no clear
 * ground (less than minInlierShare of the sampled vertices on one near-horizontal
 * plane), e.g. a boat on water: then the pipeline's camera-based orientation is kept.
 */
export function levelOnGround(obj, minInlierShare = 0) {
    obj.updateMatrixWorld(true);
    const pts = collectSample(obj);
    if (pts.length < 100) return null;
    const diag = new THREE.Box3().setFromPoints(pts).getSize(new THREE.Vector3()).length();
    const threshold = INLIER_FRACTION * diag;

    const { plane: rough, inliers } = ransacPlane(pts, threshold);
    if (!rough || inliers / pts.length < minInlierShare) return null;
    let plane = refinePlane(pts, rough, threshold);

    // Ground roughness from the data (robust sigma = 1.4826 * MAD of inlier distances),
    // then refit on the tight inliers only. The cut layer is based on this sigma, not on
    // the scene size: a large ground patch made a size-based layer cut into the tyres.
    const groundSigma = () => {
        const d = pts.map(p => Math.abs(plane.distanceToPoint(p))).filter(x => x < threshold).sort((a, b) => a - b);
        return 1.4826 * d[d.length >> 1];
    };
    let sigma = groundSigma();
    plane = refinePlane(pts, plane, Math.max(3 * sigma, 1e-9));
    sigma = groundSigma();

    let above = 0, below = 0;
    for (const p of pts) {
        const d = plane.distanceToPoint(p);
        if (d > threshold) above++; else if (d < -threshold) below++;
    }
    if (below > above) { plane.negate(); [above, below] = [below, above]; }

    // Ground is a SUPPORT plane: the object stands on it, so almost nothing is below it.
    // Without ground (e.g. SAM masks removed it) the largest near-horizontal plane is a hood,
    // roof or windscreen with the whole object below -> don't level, keep the pipeline's
    // orientation (step 3b: up from the cameras).
    const MAX_BELOW_SHARE = 0.05;
    if (below / pts.length > MAX_BELOW_SHARE) {
        console.info(`levelOnGround: no support plane (${(100 * below / pts.length).toFixed(1)}% of points below the best plane) - orientation kept`);
        return null;
    }

    const q = new THREE.Quaternion().setFromUnitVectors(plane.normal.clone(), new THREE.Vector3(0, 1, 0));
    obj.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    obj.updateMatrixWorld(true);
    const groundPoint = plane.coplanarPoint(new THREE.Vector3()).applyQuaternion(q);
    obj.position.y -= groundPoint.y;
    obj.updateMatrixWorld(true);

    return {
        inlierShare: inliers / pts.length,
        tiltDeg: THREE.MathUtils.radToDeg(plane.normal.angleTo(new THREE.Vector3(0, 1, 0))),
        threshold,
        sigma,
        diag
    };
}

/**
 * Second pass after levelOnGround: refit the plane using only the ground around the
 * object. Reconstructed ground far from the object is often slightly curved (pose drift,
 * lens distortion), so the plane of the whole scene can pass above the real ground
 * under the object and cut through the wheels. Returns the local sigma or null.
 */
function refitLocalGround(obj, level) {
    obj.updateMatrixWorld(true);
    const pts = collectSample(obj);
    const { diag, threshold } = level;

    // The object = what is clearly above the ground; robust centre and radius of its footprint.
    const objPts = pts.filter(p => p.y > 0.03 * diag);
    if (objPts.length < 50) return null;
    const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
    const cx = med(objPts.map(p => p.x)), cz = med(objPts.map(p => p.z));
    const r = objPts.map(p => Math.hypot(p.x - cx, p.z - cz)).sort((a, b) => a - b);
    const R = r[Math.floor(r.length * 0.8)];

    // Ground candidates: around the object, in a wide band around the global plane.
    const cand = pts.filter(p => Math.hypot(p.x - cx, p.z - cz) < 1.5 * R && Math.abs(p.y) < 0.02 * diag);
    if (cand.length < 100) return null;
    const { plane: rough } = ransacPlane(cand, threshold);
    if (!rough) return null;
    let plane = refinePlane(cand, rough, threshold);
    const sigmaOf = () => {
        const d = cand.map(p => Math.abs(plane.distanceToPoint(p))).filter(x => x < threshold).sort((a, b) => a - b);
        return 1.4826 * d[d.length >> 1];
    };
    plane = refinePlane(cand, plane, Math.max(3 * sigmaOf(), 1e-9));
    const sigma = sigmaOf();
    if (plane.normal.y < 0) plane.negate();

    const q = new THREE.Quaternion().setFromUnitVectors(plane.normal.clone(), new THREE.Vector3(0, 1, 0));
    obj.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    obj.updateMatrixWorld(true);
    obj.position.y -= plane.coplanarPoint(new THREE.Vector3()).applyQuaternion(q).y;
    obj.updateMatrixWorld(true);

    return {
        sigma,
        localTiltDeg: THREE.MathUtils.radToDeg(plane.normal.angleTo(new THREE.Vector3(0, 1, 0))),
        // local ground height relative to the global plane (+ = above)
        localGroundOffset: -plane.constant,
        objectRadius: R
    };
}

// ======================================================================
// Interactive ground cut: prepare -> preview(cutY) ... -> apply(cutY) | cancel
// The operator picks the cut height with a slider; the preview hides everything
// below the cut with a renderer clipping plane (geometry untouched) and shows the
// cut plane as a translucent sheet. Only Apply changes the geometry.
// ======================================================================

let preview = null; // { clip: THREE.Plane, sheet: THREE.Mesh, materials: [] }

function modelMaterials(obj) {
    const mats = new Set();
    obj.traverse(n => {
        if ((n.isMesh || n.isPoints) && n.material) {
            (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => mats.add(m));
        }
    });
    return [...mats];
}

/**
 * Levels the model on the ground (global, then local refit) without removing anything.
 * Returns { suggested, min, max, objectHeight, sigma } in scene units, or null if no
 * near-horizontal ground was found.
 */
export function prepareGroundCut() {
    const obj = getCurrentModel();
    if (!obj) return null;
    const level = levelOnGround(obj);
    if (!level) return null;
    const local = refitLocalGround(obj, level);
    const sigma = local ? local.sigma : level.sigma;

    // Object height: high percentile of the sample above the ground (robust to spikes).
    const ys = collectSample(obj).map(p => p.y).filter(y => y > 0).sort((a, b) => a - b);
    const objectHeight = ys.length ? ys[Math.floor(ys.length * 0.98)] : level.diag * 0.1;

    const info = {
        suggested: CUT_SIGMAS * sigma,
        min: -0.05 * objectHeight,
        max: 0.25 * objectHeight,
        objectHeight,
        sigma
    };
    console.log("Ground cut prepared:", { ...info, level, local });
    return info;
}

/** Show the result of cutting at height cutY without changing the geometry. */
export function previewGroundCut(cutY, renderer, scene) {
    const obj = getCurrentModel();
    if (!obj) return;
    if (!preview) {
        renderer.localClippingEnabled = true;
        const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const materials = modelMaterials(obj);
        materials.forEach(m => { m.clippingPlanes = [clip]; m.needsUpdate = true; });

        const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
        const s = 1.2 * Math.max(size.x, size.z);
        const sheet = new THREE.Mesh(
            new THREE.PlaneGeometry(s, s),
            new THREE.MeshBasicMaterial({
                color: 0xff6a3d, transparent: true, opacity: 0.25,
                side: THREE.DoubleSide, depthWrite: false
            })
        );
        sheet.rotation.x = -Math.PI / 2;
        const c = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
        sheet.position.set(c.x, 0, c.z);
        scene.add(sheet);
        preview = { clip, sheet, materials };
    }
    // Plane keeps points with y > cutY: normal (0,1,0), constant -cutY.
    preview.clip.constant = -cutY;
    preview.sheet.position.y = cutY;
}

/** Remove the preview (clipping and the sheet); geometry is unchanged. */
export function clearGroundCutPreview(scene) {
    if (!preview) return;
    preview.materials.forEach(m => { m.clippingPlanes = null; m.needsUpdate = true; });
    scene.remove(preview.sheet);
    preview.sheet.geometry.dispose();
    preview.sheet.material.dispose();
    preview = null;
}

/** Remove triangles/points lying entirely below cutY. Returns the number removed. */
export function applyGroundCut(cutY, scene) {
    clearGroundCutPreview(scene);
    const obj = getCurrentModel();
    if (!obj) return 0;
    obj.updateMatrixWorld(true);
    let removed = 0;
    obj.traverse(n => {
        if (n.isMesh && n.geometry) {
            removed += filterTriangles(n, (a, b, c) => Math.max(a.y, b.y, c.y) > cutY);
        } else if (n.isPoints && n.geometry) {
            removed += filterPoints(n, p => p.y > cutY);
        }
    });
    console.log("Ground cut applied:", { cutY, removed });
    return removed;
}

