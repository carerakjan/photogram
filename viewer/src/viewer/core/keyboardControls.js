import { getActiveTool, getActiveMode } from "./toolState";
import { getTransformControls } from "./transform";
import { getCropControls } from "./crop";
import { getMeasureBoxControls } from "./measure";
import { pushState, undo, redo } from "./history";

export function initKeyboardControls() {
    window.addEventListener("keydown", handleKey);
}


const MOVE_STEP = 0.02;
const MOVE_STEP_FINE = 0.002;

const ROT_STEP = 0.03;
const ROT_STEP_FINE = 0.002;

const SCALE_STEP = 0.02;
const SCALE_STEP_FINE = 0.002;


// Ctrl+Z undo, Ctrl+Shift+Z / Ctrl+Y redo (by physical key, so any keyboard layout works).
function handleHistoryKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return false;
    if (e.code === "KeyZ" && !e.shiftKey) { e.preventDefault(); undo(); return true; }
    if ((e.code === "KeyZ" && e.shiftKey) || e.code === "KeyY") { e.preventDefault(); redo(); return true; }
    return false;
}

function handleKey(e) {
    if (handleHistoryKey(e)) return;

    const tool = getActiveTool();
    const mode = getActiveMode();

    if (!tool || !mode) return;

    let tc = null;

    switch (tool) {
        case "transform":
            tc = getTransformControls();
            break;
        case "measureBox":
            tc = getMeasureBoxControls();
            break;
        case "cropBox":
            tc = getCropControls();
            break;
    }

    if (!tc || !tc.object) return;

    const obj = tc.object;

    // one undo step per key press on the model (not per auto-repeat)
    const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    if (tool === "transform" && arrows.includes(e.key) && !e.repeat) pushState("transform-key");

    // FINE MODE
    const fine = e.shiftKey;
    const moveStep = fine ? MOVE_STEP_FINE : MOVE_STEP;
    const rotStep = fine ? ROT_STEP_FINE : ROT_STEP;
    const scaleStep = fine ? SCALE_STEP_FINE : SCALE_STEP;

    // ===========================
    // MODE: TRANSLATE (Move)
    // ===========================
    if (mode === "translate") {

        // X/Y axes
        if (!e.ctrlKey) {      

            if (e.key === "ArrowUp")    obj.position.y += moveStep;
            if (e.key === "ArrowDown")  obj.position.y -= moveStep;
            if (e.key === "ArrowLeft")  obj.position.x -= moveStep;
            if (e.key === "ArrowRight") obj.position.x += moveStep;
        }

        // Z axis — via CTRL + arrows
        if (e.ctrlKey) {    
            if (e.key === "ArrowUp")    obj.position.z += moveStep;
            if (e.key === "ArrowDown")  obj.position.z -= moveStep;
        }
    }

    // ===========================
    // MODE: ROTATE
    // ===========================
    if (mode === "rotate") {

        // X/Y rotation
        if (!e.ctrlKey) {
            if (e.key === "ArrowUp")    obj.rotation.x += rotStep;
            if (e.key === "ArrowDown")  obj.rotation.x -= rotStep;
            if (e.key === "ArrowLeft")  obj.rotation.y += rotStep;
            if (e.key === "ArrowRight") obj.rotation.y -= rotStep;
        }

        // Z rotation — CTRL + arrows
        if (e.ctrlKey) {
            if (e.key === "ArrowUp")  obj.rotation.z += rotStep;
            if (e.key === "ArrowDown") obj.rotation.z -= rotStep;
        }
    }

    // ===========================
    // MODE: SCALE
    // ===========================
    if (mode === "scale") {

        if (!e.ctrlKey) {
            if (e.key === "ArrowUp")    obj.scale.y += scaleStep;
            if (e.key === "ArrowDown")  obj.scale.y -= scaleStep;
            if (e.key === "ArrowLeft")  obj.scale.x -= scaleStep;
            if (e.key === "ArrowRight") obj.scale.x += scaleStep;
        }

        // Z scale — CTRL
        if (e.ctrlKey) {
            if (e.key === "ArrowUp")    obj.scale.z += scaleStep;
            if (e.key === "ArrowDown")  obj.scale.z -= scaleStep;
        }
    }

    obj.updateMatrixWorld(true);
}
