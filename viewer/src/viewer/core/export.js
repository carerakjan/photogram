// src/viewer/core/export.js
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { getSceneState } from "./initScene";
import { getCurrentModel } from "./modelLoader";

export function exportAsGLB() {
    const model = getCurrentModel();
    if (!model) {
        alert("No model to export");
        return;
    }

    const exporter = new GLTFExporter();

    const options = {
        binary: true,
        includeCustomExtensions: true,
        trs: false,
        onlyVisible: true
    };

    exporter.parse(
        model,
        glb => {
            const blob = new Blob([glb], { type: "model/gltf-binary" });

            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "model.glb";
            a.click();
            URL.revokeObjectURL(url);
        },
        error => {
            console.error("Export Error:", error);
        },
        options
    );
}
