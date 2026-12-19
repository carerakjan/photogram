// src/viewer/core/export.js
// Save As: the model as it is now (crop, cuts, deletions, mirror, rotation) in GLB / OBJ / PLY / STL,
// optionally scaled by the calibration to metres or millimetres. GLB also stores the units, so a saved
// calibrated model opens already calibrated.
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { getCurrentModel } from "./modelLoader";
import { getScaleFactor } from "./measure";

export const SAVE_FORMATS = {
    glb: { ext: "glb", mime: "model/gltf-binary", label: "GLB (geometry + texture)" },
    obj: { ext: "obj", mime: "text/plain", label: "OBJ (geometry only)" },
    ply: { ext: "ply", mime: "application/octet-stream", label: "PLY (geometry / point cloud)" },
    stl: { ext: "stl", mime: "model/stl", label: "STL (geometry, CAD / print)" },
};

export function isCalibrated() {
    return getScaleFactor() !== 1;
}

// mm per world unit -> factor applied to world coordinates.
function unitFactor(units) {
    const mm = getScaleFactor();
    if (units === "m") return mm / 1000;
    if (units === "mm") return mm;
    return 1;
}

// World-space copy of the visible model inside a group scaled to the chosen units.
function buildExportRoot(model, units) {
    model.updateMatrixWorld(true);
    const clone = model.clone(true);
    const hidden = [];
    clone.traverse(o => { if (o !== clone && !o.visible) hidden.push(o); });
    hidden.forEach(o => o.parent && o.parent.remove(o));
    clone.matrixAutoUpdate = false;
    clone.matrix.copy(model.matrixWorld);

    const root = new THREE.Group();
    root.name = "photogram-export";
    root.scale.setScalar(unitFactor(units));
    root.userData.photogram = { units: units === "m" || units === "mm" ? units : "model" };
    root.add(clone);
    root.updateMatrixWorld(true);
    return root;
}

function encode(root, format) {
    if (format === "glb") {
        return new Promise((resolve, reject) => new GLTFExporter().parse(
            root, glb => resolve(glb), reject,
            { binary: true, onlyVisible: true, trs: false, includeCustomExtensions: true }));
    }
    if (format === "obj") return Promise.resolve(new OBJExporter().parse(root));
    if (format === "ply") {
        return new Promise(resolve => new PLYExporter().parse(root, r => resolve(r), { binary: true }));
    }
    if (format === "stl") return Promise.resolve(new STLExporter().parse(root, { binary: true }));
    return Promise.reject(new Error("Unknown format " + format));
}

// Ask where to save first (needs the click's user gesture), then encode and write.
export async function saveModelAs({ format = "glb", units = "m", fileName = "model" } = {}) {
    const model = getCurrentModel();
    if (!model) throw Object.assign(new Error("No model to save"), { code: "noModel" });  // the UI shows its own text for this code
    const f = SAVE_FORMATS[format];
    if (!f) throw new Error("Unknown format " + format);
    if ((units === "m" || units === "mm") && !isCalibrated()) units = "model";
    const name = `${(fileName || "model").replace(/\.[a-z0-9]+$/i, "")}.${f.ext}`;

    let handle = null;
    if (window.showSaveFilePicker) {
        try {
            handle = await window.showSaveFilePicker({
                suggestedName: name,
                types: [{ description: f.label, accept: { [f.mime]: ["." + f.ext] } }],
            });
        } catch (e) {
            if (e.name === "AbortError") return null; // user cancelled
            handle = null;                            // picker unavailable -> download
        }
    }

    const data = await encode(buildExportRoot(model, units), format);
    const blob = data instanceof Blob ? data : new Blob([data], { type: f.mime });

    if (handle) {
        const w = await handle.createWritable();
        await w.write(blob);
        await w.close();
        return { name: handle.name, units, bytes: blob.size };
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return { name, units, bytes: blob.size };
}

// Kept for the old call sites: calibrated GLB in metres if calibrated, else model units.
export function exportAsGLB() {
    return saveModelAs({ format: "glb", units: "m" });
}
