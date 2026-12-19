// src/viewer/viewerCore.js

// ====== Scene & Core Modules ======
import { initScene, disposeScene, animate } from "./core/initScene";

import { 
    initSceneHelpers,
    toggleGrid,
    toggleAxes,
    isAxesVisible,
    isGridVisible,
    setSceneTheme
} from "./core/helpers";

import { initControls } from "./core/controls";

import { loadModel, getCurrentModel } from "./core/modelLoader";

import { raycastFromMouseEvent } from "./core/raycast";

import {
    enableCrop,
    applyCrop,
    cancelCrop,
    setCropModeTranslate,
    setCropModeScale
} from "./core/crop";

import { 
    setPivotMode,
    handlePivotPlacement,
    getPivotPosition,
    movePivot,
    pivotMoveHoldStart,
    pivotMoveHoldStop
} from "./core/pivot";

import {
  startMeasureBox,
  cancelMeasureBox,
  setMeasureBoxMode,
  getMeasureBoxSizeMM,
  viewAlongMeasureBox,
  restorePerspectiveView,
  alignModelToMeasureBox,
  beginFineAlign,
  setFineAlign,
  refitMeasureBox,
  endFineAlign,
  setMeasureBoxGizmoVisible,
  isMeasureBoxGizmoVisible
} from "./core/measure";

import { flattenModel } from "./core/flattenModel";
import {
    prepareGroundCut,
    previewGroundCut,
    applyGroundCut,
    clearGroundCutPreview
} from "./core/groundCut";
import { getSceneState } from "./core/initScene";
import {
    startSelection,
    stopSelection,
    setSelectionMode,
    clearSelection,
    deleteSelection,
    isSelectionActive
} from "./core/selection";
import {
    startRectCalibration,
    stopRectCalibration,
    isRectCalibrationActive,
    setRectReference,
    setRectMode,
    undoRectPoint,
    resetRectPoints,
    applyRectCalibration
} from "./core/calibrateRect";

import {
    initTransformControls,
    attachTransform,
    detachTransform,
    setTransformMode
} from "./core/transform";

import { startMirror, setMirror, applyMirror, cancelMirror } from "./core/mirror";

import { exportAsGLB, saveModelAs, isCalibrated } from "./core/export";

import {
    pushState,
    undo,
    redo,
    clearHistory,
    discardState,
    canUndo,
    canRedo,
    subscribeHistory
} from "./core/history";

import { EventEmitter } from "./core/EventEmitter";

import { initKeyboardControls } from "./core/keyboardControls";


export const viewerEvents = new EventEmitter();

// ===========================================================================
//                         VIEWER CORE FACADE API
// ===========================================================================

const viewerCore = {

    // -------------------------------------------------------------------
    // INITIALIZATION
    // -------------------------------------------------------------------
    init(container) {
        // 1. Створюємо сцену, камеру, рендерер
        initScene(container);

        // 2. Додаємо grid, axes, світло
        initSceneHelpers();

        // 3. Ініціалізуємо OrbitControls
        initControls();

        // 4. Ініціалізуємо TransformControls (обертання/переміщення моделі)
        initTransformControls();

        initKeyboardControls();

        // Стартуємо безкінечний рендер-цикл
        animate();
    },


    dispose() {
        disposeScene();
    },

    // -------------------------------------------------------------------
    // FILE LOADING
    // -------------------------------------------------------------------
    async loadFile(file) {
        await loadModel(file);
        clearHistory();
    },

    getModel() {
        return getCurrentModel();
    },

    // -------------------------------------------------------------------
    // SCENE CLICK HANDLING
    // -------------------------------------------------------------------
    onCanvasClick(event) {
        // Select & Delete and rectangle calibration handle their own pointer events.
        if (isSelectionActive() || isRectCalibrationActive()) return;
        const point = raycastFromMouseEvent(event);
        if (!point) return;

        // 1) Pivot mode
        if (handlePivotPlacement(point)) return;

        return { clickedPoint: point };
    },

    // -------------------------------------------------------------------
    // PIVOT
    // -------------------------------------------------------------------
    enablePivotMode() {
        setPivotMode(true);
    },

    getPivot() {
        return getPivotPosition();
    },

    movePivot(delta) {
        pushState("move-pivot");
        movePivot(delta);
    },

    pivotMoveHoldStart(delta) {
        pushState("move-pivot");
        pivotMoveHoldStart(delta);
    },
    pivotMoveHoldStop() {
        pivotMoveHoldStop();
    },

    // -------------------------------------------------------------------
    // MEASUREMENT
    // -------------------------------------------------------------------
    startMeasureBox() {
        this.disableAllTools();
        startMeasureBox();
    },


    cancelMeasureBox() {
        cancelMeasureBox();
    },

    setMeasureBoxMode(mode) {
        setMeasureBoxMode(mode); // рекурсія в самого себе / або взагалі не було
    },

    getMeasureBoxSizeMM() {
        return getMeasureBoxSizeMM();
    },

    // Rectangle calibration panel (events calib:open / calib:update / calib:close).
    calibRectStart() {
        startRectCalibration(info => viewerEvents.emit("calib:update", info));
        setRectMode("edges");
        setRectReference(520, 112);
        viewerEvents.emit("calib:open");
        // re-emit the initial state after the panel subscribed
        setRectReference(520, 112);
    },

    calibSetReference(w, h) {
        setRectReference(w, h);
    },

    calibSetMode(mode) {
        setRectMode(mode);
    },

    calibUndoPoint() {
        undoRectPoint();
    },

    calibReset() {
        resetRectPoints();
    },

    calibApply() {
        pushState("calibrate");
        const r = applyRectCalibration();
        if (r) console.log("Rectangle calibration applied:", r);
        viewerEvents.emit("calib:close");
        return r;
    },

    calibCancel() {
        stopRectCalibration();
        viewerEvents.emit("calib:close");
    },

    toggleMeasureBoxGizmo() {
        setMeasureBoxGizmoVisible(!isMeasureBoxGizmoVisible());
        return isMeasureBoxGizmoVisible();
    },

    viewAlongMeasureBox(view) {
        if (view === "persp") restorePerspectiveView();
        else viewAlongMeasureBox(view);
    },

    alignModelToMeasureBox() {
        pushState("align-to-box");
        alignModelToMeasureBox();
    },

    // Align panel: box parallel to the axes, then roll/pitch/yaw sliders (event "align:open").
    alignStart() {
        pushState("fine-align");
        if (!beginFineAlign()) return;
        viewerEvents.emit("align:open");
    },

    alignSet(roll, pitch, yaw) {
        setFineAlign(roll, pitch, yaw);
    },

    alignFitBox() {
        refitMeasureBox();
    },

    alignApply() {
        refitMeasureBox();
        endFineAlign(true);
        viewerEvents.emit("align:close");
    },

    alignCancel() {
        endFineAlign(false);
        discardState("fine-align"); // nothing changed
        viewerEvents.emit("align:close");
    },

    // -------------------------------------------------------------------
    // TRANSFORM CONTROLS
    // -------------------------------------------------------------------

    transformTranslate() {
        this.disableAllTools();
        const model = getCurrentModel();
        if (!model) return;

        attachTransform(model);
        setTransformMode("translate");
    },

    transformRotate() {
        this.disableAllTools();
        const model = getCurrentModel();
        if (!model) return;

        attachTransform(model);
        setTransformMode("rotate");
    },

    transformScale() {
        this.disableAllTools();
        const model = getCurrentModel();
        if (!model) return;

        attachTransform(model);
        setTransformMode("scale");
    },

    transformOff() {
        detachTransform();
    },


    // -------------------------------------------------------------------
    // GEOMETRY OPERATIONS
    // -------------------------------------------------------------------
    // Ground cut with operator control: start levels the model on the ground and opens
    // the panel (event "groundCut:open"); preview/apply/cancel are driven by its slider.
    groundCutStart() {
        pushState("ground-cut");
        const info = prepareGroundCut();
        if (!info) {
            viewerEvents.emit("groundCut:error", "noGroundPlane");  // error code, the UI shows its own text
            return null;
        }
        const { renderer, scene } = getSceneState();
        previewGroundCut(info.suggested, renderer, scene);
        viewerEvents.emit("groundCut:open", info);
        return info;
    },

    groundCutPreview(cutY) {
        const { renderer, scene } = getSceneState();
        previewGroundCut(cutY, renderer, scene);
    },

    groundCutApply(cutY) {
        const { scene } = getSceneState();
        const removed = applyGroundCut(cutY, scene);
        viewerEvents.emit("groundCut:close");
        return removed;
    },

    // Select & Delete: click a fragment or drag a box, preview in red, Delete removes.
    selectStart() {
        startSelection(info => viewerEvents.emit("select:update", info));
        viewerEvents.emit("select:open");
    },

    selectMode(mode) {
        setSelectionMode(mode);
    },

    selectClear() {
        clearSelection();
    },

    selectDelete() {
        return deleteSelection(() => pushState("delete-selection"));
    },

    selectDone() {
        stopSelection();
        viewerEvents.emit("select:close");
    },

    // Mirror by symmetry (one-sided captures): panel events mirror:open / mirror:update / mirror:close.
    mirrorStart() {
        const info = startMirror();
        if (!info) { viewerEvents.emit("mirror:close"); return null; }
        viewerEvents.emit("mirror:open", info);
        return info;
    },

    mirrorSet(angleOffsetDeg, dOffset) {
        const info = setMirror(angleOffsetDeg, dOffset);
        if (info) viewerEvents.emit("mirror:update", info);
    },

    mirrorApply() {
        pushState("mirror");
        applyMirror();
        viewerEvents.emit("mirror:close");
    },

    mirrorCancel() {
        cancelMirror();
        viewerEvents.emit("mirror:close");
    },

    // Keeps the levelling (useful on its own), removes only the preview.
    groundCutCancel() {
        const { scene } = getSceneState();
        clearGroundCutPreview(scene);
        viewerEvents.emit("groundCut:close");
    },

    flatten() {
        pushState("flatten");
        flattenModel();
    },

    // -------------------------------------------------------------------
    // GRID / AXES
    // -------------------------------------------------------------------
    toggleGrid() {
        toggleGrid();
        return isGridVisible();
    },

    toggleAxes() {
        toggleAxes();
        return isAxesVisible();
    },

    // "dark" | "light": 3D background and grid; the UI theme is switched by Mantine.
    setTheme(name) {
        setSceneTheme(name);
    },

    getGridState() {
        return isGridVisible();
    },

    getAxesState() {
        return isAxesVisible();
    },

    // -------------------------------------------------------------------
    // EXPORT
    // -------------------------------------------------------------------
    exportGLB() {
        exportAsGLB();
    },

    // Save As: { format: glb|obj|ply|stl, units: m|mm|model, fileName } -> { name, units, bytes } or null.
    saveAs(opts) {
        return saveModelAs(opts);
    },

    isCalibrated() {
        return isCalibrated();
    },

    // -------------------------------------------------------------------
    // UNDO / REDO
    // -------------------------------------------------------------------
    undo() {
        return undo();
    },

    redo() {
        return redo();
    },

    canUndo() {
        return canUndo();
    },

    canRedo() {
        return canRedo();
    },

    subscribeHistory(cb) {
        return subscribeHistory(cb);
    },

    // CROP
    startCrop() {
        this.disableAllTools();
        enableCrop();
    },


    finishCrop() {
        pushState("crop");
        applyCrop();
    },

    cancelCrop() {
        cancelCrop();
    },

    undoCrop() {
        undo();
    },

    cropTranslate() {
        setCropModeTranslate();
    },

    cropScale() {
        setCropModeScale();
    },

    // DISABLE ALL TOOLS: MEASURE, CROP, TRANSFORM
    disableAllTools() {
        // вимикаємо transform gizmo
        detachTransform?.();

        // вимикаємо crop
        cancelCrop?.();

        // вимикаємо measure box
        cancelMeasureBox?.();

    }

};

export default viewerCore;
