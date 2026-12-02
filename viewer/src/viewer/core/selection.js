// src/viewer/core/selection.js
//
// Select & Delete for meshes:
//   - "fragment" mode: click a triangle -> the whole connected piece of the mesh
//     (floating fragments, ground patches, spikes) is selected;
//   - "box" mode: drag a rectangle on the screen -> every triangle whose centre
//     projects inside it is selected (through the model, not only the visible side).
// Plain click/drag replaces the selection, Shift adds, Ctrl subtracts.
// Selected triangles are highlighted in red (overlay in the scene, not in the model,
// so history clones stay clean); deleteSelection() removes them from the geometry.

import * as THREE from "three";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { getControls } from "./controls";

let active = false;
let mode = "fragment";
let onChange = null;

let model = null;            // model the caches below belong to
let selected = new Map();    // mesh -> Set<triangle index>
let components = new Map();  // mesh -> Int32Array component id per triangle
let overlays = new Map();    // mesh -> overlay THREE.Mesh in the scene

let drag = null;             // { x0, y0, x1, y1, moved, additive, subtractive }
let rectDiv = null;
let savedButtons = null;

const raycaster = new THREE.Raycaster();

// ----------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------

function meshes() {
    const out = [];
    model?.traverse(n => { if (n.isMesh && n.geometry?.attributes?.position) out.push(n); });
    return out;
}

// Work on non-indexed geometry: triangle i = vertices 3i..3i+2.
function ensureNonIndexed(mesh) {
    if (mesh.geometry.index) {
        const g = mesh.geometry.toNonIndexed();
        mesh.geometry = g; // old geometry stays referenced by history clones
    }
}

function resetIfModelChanged() {
    const current = getCurrentModel();
    if (current !== model) {
        clearOverlays();
        model = current;
        selected = new Map();
        components = new Map();
        meshes().forEach(ensureNonIndexed);
    }
}

function count() {
    let n = 0;
    selected.forEach(s => (n += s.size));
    return n;
}

function notify() {
    onChange?.({ count: count(), mode, active });
}

// Connected components over triangles; vertices are matched by exact position
// (OBJ/PLY corners of adjacent triangles share the same coordinates).
function componentsOf(mesh) {
    if (components.has(mesh)) return components.get(mesh);
    const pos = mesh.geometry.attributes.position.array;
    const nTri = pos.length / 9;
    const parent = new Int32Array(nTri);
    for (let i = 0; i < nTri; i++) parent[i] = i;
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const firstTri = new Map();
    for (let t = 0; t < nTri; t++) {
        for (let k = 0; k < 3; k++) {
            const o = (t * 3 + k) * 3;
            const key = pos[o] + "," + pos[o + 1] + "," + pos[o + 2];
            const other = firstTri.get(key);
            if (other === undefined) firstTri.set(key, t);
            else {
                const ra = find(t), rb = find(other);
                if (ra !== rb) parent[ra] = rb;
            }
        }
    }
    const comp = new Int32Array(nTri);
    for (let t = 0; t < nTri; t++) comp[t] = find(t);
    components.set(mesh, comp);
    return comp;
}

function applyToSelection(mesh, tris, how) {
    let set = selected.get(mesh);
    if (!set) { set = new Set(); selected.set(mesh, set); }
    if (how === "subtract") tris.forEach(t => set.delete(t));
    else tris.forEach(t => set.add(t));
}

// ----------------------------------------------------------------------
// highlight overlay
// ----------------------------------------------------------------------

function clearOverlays() {
    const { scene } = getSceneState();
    overlays.forEach(o => { scene.remove(o); o.geometry.dispose(); o.material.dispose(); });
    overlays = new Map();
}

function rebuildOverlays() {
    const { scene } = getSceneState();
    clearOverlays();
    selected.forEach((set, mesh) => {
        if (!set.size) return;
        const pos = mesh.geometry.attributes.position.array;
        const out = new Float32Array(set.size * 9);
        let i = 0;
        set.forEach(t => { out.set(pos.subarray(t * 9, t * 9 + 9), i); i += 9; });
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(out, 3));
        const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
            color: 0xff2a2a, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
            depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
        }));
        mesh.updateMatrixWorld(true);
        o.matrixAutoUpdate = false;
        o.matrix.copy(mesh.matrixWorld);
        o.renderOrder = 10;
        scene.add(o);
        overlays.set(mesh, o);
    });
}

// ----------------------------------------------------------------------
// selection operations
// ----------------------------------------------------------------------

function howFrom(e) {
    if (e.ctrlKey || e.metaKey) return "subtract";
    if (e.shiftKey) return "add";
    return "replace";
}

function selectFragmentAt(e) {
    const { camera, renderer } = getSceneState();
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(meshes(), false)[0];
    const how = howFrom(e);
    if (how === "replace") selected = new Map();
    if (!hit || hit.faceIndex == null) { rebuildOverlays(); notify(); return; }
    const comp = componentsOf(hit.object);
    const id = comp[hit.faceIndex];
    const tris = [];
    for (let t = 0; t < comp.length; t++) if (comp[t] === id) tris.push(t);
    applyToSelection(hit.object, tris, how);
    rebuildOverlays();
    notify();
}

function selectBox(x0, y0, x1, y1, how) {
    const { camera, renderer } = getSceneState();
    const rect = renderer.domElement.getBoundingClientRect();
    const toNdcX = x => ((x - rect.left) / rect.width) * 2 - 1;
    const toNdcY = y => -((y - rect.top) / rect.height) * 2 + 1;
    const minX = Math.min(toNdcX(x0), toNdcX(x1)), maxX = Math.max(toNdcX(x0), toNdcX(x1));
    const minY = Math.min(toNdcY(y0), toNdcY(y1)), maxY = Math.max(toNdcY(y0), toNdcY(y1));

    if (how === "replace") selected = new Map();
    const v = new THREE.Vector3();
    camera.updateMatrixWorld(true);
    for (const mesh of meshes()) {
        mesh.updateMatrixWorld(true);
        const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,
            new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld));
        const pos = mesh.geometry.attributes.position.array;
        const tris = [];
        for (let t = 0, o = 0; o < pos.length; t++, o += 9) {
            v.set((pos[o] + pos[o + 3] + pos[o + 6]) / 3,
                  (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3,
                  (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3).applyMatrix4(m);
            if (v.z < -1 || v.z > 1) continue; // behind the camera / outside depth range
            if (v.x >= minX && v.x <= maxX && v.y >= minY && v.y <= maxY) tris.push(t);
        }
        if (tris.length) applyToSelection(mesh, tris, how);
    }
    rebuildOverlays();
    notify();
}

// ----------------------------------------------------------------------
// pointer handling
// ----------------------------------------------------------------------

function onPointerDown(e) {
    if (!active || e.button !== 0) return;
    resetIfModelChanged();
    drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, moved: false, how: howFrom(e) };
}

function onPointerMove(e) {
    if (!drag) return;
    drag.x1 = e.clientX; drag.y1 = e.clientY;
    if (Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 4) drag.moved = true;
    if (mode === "box" && drag.moved) showRect();
}

function onPointerUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideRect();
    if (mode === "box" && d.moved) selectBox(d.x0, d.y0, d.x1, d.y1, d.how);
    else if (!d.moved) selectFragmentAt(e);   // a click selects a fragment in both modes
}

function onKeyDown(e) {
    if (!active) return;
    if (e.key === "Delete") deleteSelection();
    if (e.key === "Escape") clearSelection();
}

function showRect() {
    if (!rectDiv) {
        rectDiv = document.createElement("div");
        Object.assign(rectDiv.style, {
            position: "fixed", border: "1px dashed #ff5a5a", background: "rgba(255,60,60,0.12)",
            pointerEvents: "none", zIndex: 250
        });
        document.body.appendChild(rectDiv);
    }
    const { x0, y0, x1, y1 } = drag;
    Object.assign(rectDiv.style, {
        left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px",
        width: Math.abs(x1 - x0) + "px", height: Math.abs(y1 - y0) + "px", display: "block"
    });
}

function hideRect() {
    if (rectDiv) rectDiv.style.display = "none";
}

// Box mode: left drag draws the rectangle, so orbiting moves to the right button.
function applyMouseButtons() {
    const controls = getControls();
    if (!controls) return;
    if (!savedButtons) savedButtons = { ...controls.mouseButtons };
    if (active && mode === "box") {
        controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    } else {
        controls.mouseButtons = { ...savedButtons };
    }
}

// ----------------------------------------------------------------------
// public API
// ----------------------------------------------------------------------

export function isSelectionActive() {
    return active;
}

export function startSelection(listener) {
    const { renderer } = getSceneState();
    onChange = listener;
    if (!active) {
        active = true;
        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("keydown", onKeyDown);
    }
    model = null;
    resetIfModelChanged();
    applyMouseButtons();
    notify();
}

export function setSelectionMode(m) {
    mode = m;
    applyMouseButtons();
    notify();
}

export function clearSelection() {
    selected = new Map();
    rebuildOverlays();
    notify();
}

/** Removes the selected triangles (new geometry objects; history keeps the old ones). */
export function deleteSelection(beforeChange) {
    resetIfModelChanged();
    if (!count()) return 0;
    beforeChange?.();
    let removed = 0;
    selected.forEach((set, mesh) => {
        if (!set.size) return;
        const src = mesh.geometry;
        const nTri = src.attributes.position.count / 3;
        const keep = [];
        for (let t = 0; t < nTri; t++) if (!set.has(t)) keep.push(t);
        const g = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(src.attributes)) {
            const size = attr.itemSize;
            const out = new attr.array.constructor(keep.length * 3 * size);
            keep.forEach((t, i) => out.set(attr.array.subarray(t * 3 * size, (t + 1) * 3 * size), i * 3 * size));
            g.setAttribute(name, new THREE.BufferAttribute(out, size, attr.normalized));
        }
        if (!g.attributes.normal) g.computeVertexNormals();
        mesh.geometry = g;
        removed += set.size;
    });
    selected = new Map();
    components = new Map();
    rebuildOverlays();
    notify();
    console.log("Deleted triangles:", removed);
    return removed;
}

export function stopSelection() {
    const { renderer } = getSceneState();
    if (active) {
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("keydown", onKeyDown);
    }
    active = false;
    applyMouseButtons();
    hideRect();
    selected = new Map();
    clearOverlays();
    notify();
    onChange = null;
}
