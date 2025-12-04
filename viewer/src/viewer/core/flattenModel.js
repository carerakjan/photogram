// src/viewer/core/flattenModel.js

import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";
import { getControls } from "./controls";
import { getPivotPosition, getPivotMarkerMesh } from "./pivot";

/**
 * flattenModel()
 * 
 * Опускає модель на сітку так, щоб Y-координата pivot (контрольна точка)
 * стала рівно 0. Модель і pivotMarker рухаються синхронно.
 */
export function flattenModel() {
    const obj = getCurrentModel();
    if (!obj) return;

    const controls = getControls();
    const pivotMarker = getPivotMarkerMesh();

    // Поточний pivot у world-space
    const pivot = getPivotPosition() || controls.target.clone();

    // Наскільки треба зрушити модель по Y
    const offsetY = pivot.y;

    // 1) зрушуємо модель вниз/вгору, щоб pivot.y → 0
    obj.position.y -= offsetY;

    // 2) рухаємо pivotMarker разом з моделлю
    if (pivotMarker) {
        pivotMarker.position.y -= offsetY;
    }

    // 3) target OrbitControls теж приводимо до y = 0
    controls.target.y = 0;
    controls.update();

    obj.updateMatrixWorld(true);

    console.log("Model flattened. OffsetY =", offsetY);
}
