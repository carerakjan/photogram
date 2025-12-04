import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { getSceneState } from "./initScene";

let controls;

export function initControls() {
    const { camera, renderer } = getSceneState();

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
}

export function getControls() {
    return controls;
}
