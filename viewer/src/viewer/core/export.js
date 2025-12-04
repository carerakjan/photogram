// src/viewer/core/export.js

import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

/**
 * Експортує модель у формат GLB.
 * Зберігає:
 *  - трансформації моделі
 *  - позицію після crop/rotate/flatten
 *  - матеріали
 *  - нормалі
 * 
 * React або Toolbar викликає:
 *     viewerExportGLB()
 */
export function exportAsGLB() {
    const model = getCurrentModel();
    if (!model) {
        console.warn("No model to export");
        return;
    }

    const { scene } = getSceneState();

    // Створюємо тимчасову групу для експорту
    // (щоб експортувати лише модель, а не grid/lights/cropBox)
    const exportScene = new THREE.Scene();

    // копія моделі, щоб не ламати оригінал
    const clone = model.clone(true);
    exportScene.add(clone);

    const exporter = new GLTFExporter();

    exporter.parse(
        exportScene,
        result => {
            // === ЕКСПОРТ GLB ФАЙЛУ ===
            const glb = result instanceof ArrayBuffer ? result : null;
            if (glb) {
                saveArrayBuffer(glb, "model.glb");
            } else {
                // Якщо GLTF (текстовий)
                const json = JSON.stringify(result, null, 2);
                saveString(json, "model.gltf");
            }
        },
        {
            binary: true, // → GLB (один файл)
            onlyVisible: true,
            embedImages: true,
            trs: false,
            forceIndices: true,
            forcePowerOfTwoTextures: false
        }
    );
}

/* ===================================================================== */
/* ============================ HELPERS ================================= */
/* ===================================================================== */

// Зберегти JSON (gltf)
function saveString(text, filename) {
    const blob = new Blob([text], { type: "application/json" });
    saveBlob(blob, filename);
}

// Зберегти GLB (ArrayBuffer)
function saveArrayBuffer(buffer, filename) {
    const blob = new Blob([buffer], { type: "application/octet-stream" });
    saveBlob(blob, filename);
}

// універсальна функція
function saveBlob(blob, filename) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();

    setTimeout(() => {
        URL.revokeObjectURL(link.href);
    }, 100);
}
