// src/viewer/core/toolState.js

let activeTool = null;
let activeMode = null;

// tool = {
//   type: "transform" | "crop" | "measure",
//   target: THREE.Object3D,
//   onChanged?: fn
// }

export function setActiveTool(tool, mode = null) {
    activeTool = tool;      // "transform" | "measureBox" | "cropBox" | null
    activeMode = mode;      // "translate" | "rotate" | "scale" | null
}

export function getActiveTool() {
    return activeTool;
}

export function getActiveMode() {
    return activeMode;
}

export function setActiveMode(mode) {
    activeMode = mode;
}

export function clearActiveTool() {
    activeTool = null;
    activeMode
}

