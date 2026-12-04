// src/viewer/core/history.js
//
// Undo / redo (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y) for every operation that changes the model.
// A snapshot records, for the model and each node under it: parent/children, transform, visibility
// and the geometry reference, plus the calibration scale. The model object itself is never replaced,
// so tools holding a reference to it keep working. This relies on all editing tools REPLACING
// node.geometry with a new geometry instead of editing it in place (crop, ground cut, select & delete,
// mirror all do), so keeping the old reference is enough to restore it.

import { getCurrentModel } from "./modelLoader";
import { getScaleFactor, setScaleFactor, resetScaleFactor, startMeasureBox, isMeasureBoxActive } from "./measure";

const MAX_STEPS = 40;

let undoStack = [];
let redoStack = [];
let historyCallback = null;

function snapshot(model, label) {
    const nodes = [];
    model.traverse(o => {
        nodes.push({
            o,
            children: o.children.slice(),
            position: o.position.clone(),
            quaternion: o.quaternion.clone(),
            scale: o.scale.clone(),
            visible: o.visible,
            geometry: o.geometry || null,
        });
    });
    return { model, label, nodes, scaleFactor: getScaleFactor() };
}

function restore(s) {
    for (const n of s.nodes) {
        const o = n.o;
        o.children.forEach(c => { if (!n.children.includes(c)) c.parent = null; });
        o.children = n.children.slice();
        o.children.forEach(c => { c.parent = o; });
        o.position.copy(n.position);
        o.quaternion.copy(n.quaternion);
        o.scale.copy(n.scale);
        o.visible = n.visible;
        if (n.geometry) o.geometry = n.geometry;
    }
    if (s.scaleFactor === 1) resetScaleFactor(); else setScaleFactor(s.scaleFactor);
    s.model.updateMatrixWorld(true);
    if (isMeasureBoxActive()) startMeasureBox(); // re-fit the minimal box to the restored model
}

/** Call BEFORE an operation changes the model. */
export function pushState(label = "") {
    const model = getCurrentModel();
    if (!model) return;
    undoStack.push(snapshot(model, label));
    if (undoStack.length > MAX_STEPS) undoStack.shift();
    redoStack = [];
    notifyHistory(label);
}

export function undo() {
    const model = getCurrentModel();
    // drop entries of a previously loaded model
    while (undoStack.length && undoStack[undoStack.length - 1].model !== model) undoStack.pop();
    if (!model || undoStack.length === 0) return false;
    const prev = undoStack.pop();
    redoStack.push(snapshot(model, prev.label));
    restore(prev);
    notifyHistory("undo " + prev.label);
    return prev.label;
}

export function redo() {
    const model = getCurrentModel();
    while (redoStack.length && redoStack[redoStack.length - 1].model !== model) redoStack.pop();
    if (!model || redoStack.length === 0) return false;
    const next = redoStack.pop();
    undoStack.push(snapshot(model, next.label));
    restore(next);
    notifyHistory("redo " + next.label);
    return next.label;
}

/** Drop the last entry if it is `label` (an operation that was opened and then cancelled). */
export function discardState(label) {
    if (undoStack.length && undoStack[undoStack.length - 1].label === label) {
        undoStack.pop();
        notifyHistory("");
    }
}

/** New model loaded: history of the old one is meaningless. */
export function clearHistory() {
    undoStack = [];
    redoStack = [];
    notifyHistory("");
}

export function canUndo() {
    return undoStack.length > 0;
}

export function canRedo() {
    return redoStack.length > 0;
}

export function subscribeHistory(cb) {
    historyCallback = cb;
    return () => { historyCallback = null; };
}

function notifyHistory(action) {
    historyCallback?.({ canUndo: canUndo(), canRedo: canRedo(), action });
}
