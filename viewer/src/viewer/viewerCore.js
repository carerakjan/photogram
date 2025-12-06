// src/viewer/viewerCore.js

// ====== Scene & Core Modules ======
import { initScene, disposeScene, getSceneState, animate } from "./core/initScene";

import { 
    initSceneHelpers,
    toggleGrid,
    toggleAxes,
    isAxesVisible,
    isGridVisible
} from "./core/helpers";

import { initControls } from "./core/controls";

import { loadModel, getCurrentModel } from "./core/modelLoader";

import { raycastFromMouseEvent } from "./core/raycast";

import {
    enableCrop,
    applyCrop,
    cancelCrop,
    undoLastCrop,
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
    startMeasureMode,
    stopMeasureMode,
    handleSceneClick as measureHandle,
    getScaleFactor,
    applyCalibration
} from "./core/measure";

import {
    rotateModel,
    clickRotate,
    beginHoldRotate,
    endHoldRotate,
    setRotationStep
} from "./core/rotate";

import { flattenModel } from "./core/flattenModel";

import {
    initTransformControls,
    attachTransform,
    detachTransform,
    setTransformMode,
    updateTransformScale
} from "./core/transform";

import { exportAsGLB } from "./core/export";

import {
    pushState,
    undo,
    redo,
    canUndo,
    canRedo,
    subscribeHistory
} from "./core/history";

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

        // 5. Стартуємо безкінечний рендер-цикл
        animate();
    },


    dispose() {
        disposeScene();
    },

    // -------------------------------------------------------------------
    // FILE LOADING
    // -------------------------------------------------------------------
    async loadFile(file) {
        pushState("before-load");
        await loadModel(file);
    },

    getModel() {
        return getCurrentModel();
    },

    // -------------------------------------------------------------------
    // SCENE CLICK HANDLING
    // -------------------------------------------------------------------
    onCanvasClick(event) {
        const point = raycastFromMouseEvent(event);
        if (!point) return;

        // 1) Pivot mode
        if (handlePivotPlacement(point)) return;

        // 2) Measurement mode
        const m = measureHandle(point);
        if (m === "CALIBRATION_REQUIRED") {
            return { calibration: true };
        }
        if (m?.mm) {
            return { distanceMM: m.mm };
        }

        return { clickedPoint: point };
    },

    // -------------------------------------------------------------------
    // PIVOT
    // -------------------------------------------------------------------
    enablePivotMode() {
        pushState("pivot-mode");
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
        pivotMoveHoldStart(delta);
    },
    pivotMoveHoldStop() {
        pivotMoveHoldStop();
    },

    // -------------------------------------------------------------------
    // MEASUREMENT
    // -------------------------------------------------------------------
    startMeasure() {
        startMeasureMode();
    },

    stopMeasure() {
        stopMeasureMode();
    },

    applyCalibration(mm) {
        applyCalibration(mm);
    },

    getScaleFactor() {
        return getScaleFactor();
    },

    // =============================
    //    MEASUREMENT API
    // =============================
    startCalibration() {
        enableMeasureCalibrationMode();
    },

    startMeasureBox() {
        createMeasureBox();
    },

    cancelMeasureBox() {
        destroyMeasureBox();
    },


    // -------------------------------------------------------------------
    // ROTATION
    // -------------------------------------------------------------------
    rotateOnce(axis, direction) {
        pushState("rotate");
        clickRotate(axis, direction);
    },

    rotateHoldStart(axis, direction) {
        beginHoldRotate(axis, direction);
    },

    rotateHoldStop() {
        endHoldRotate();
    },

    setRotationStep(deg) {
        setRotationStep(deg);
    },

    // -------------------------------------------------------------------
    // TRANSFORM CONTROLS
    // -------------------------------------------------------------------

    transformTranslate() {
        cancelCrop?.();
        const model = getCurrentModel();
        if (!model) return;

        attachTransform(model);
        setTransformMode("translate");
    },

    transformRotate() {
        cancelCrop?.();
        const model = getCurrentModel();
        if (!model) return;

        attachTransform(model);
        setTransformMode("rotate");
    },

    transformScale() {
        cancelCrop?.();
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

    // -------------------------------------------------------------------
    // UNDO / REDO
    // -------------------------------------------------------------------
    undo() {
        undo();
    },

    redo() {
        redo();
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
        detachTransform();      // прибираємо гізмо трансформу
        enableCrop();           // вмикаємо cropBox
    },

    finishCrop() {
        applyCrop();
    },

    cancelCrop() {
        cancelCrop();
    },

    undoCrop() {
        undoLastCrop();
    },

    cropTranslate() {
        setCropModeTranslate();
    },

    cropScale() {
        setCropModeScale();
    }
};

export default viewerCore;
