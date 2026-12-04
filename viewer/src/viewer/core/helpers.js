// src/viewer/core/helpers.js

import * as THREE from "three";
import { getSceneState } from "./initScene";

let gridHelper = null;
let axesHelper = null;
let lights = [];

/**
 * Створює стандартні хелпери сцени:
 *  - grid
 *  - axes
 *  - lighting setup
 *
 * Викликається один раз у initScene()
 */
export function initSceneHelpers() {
    const { scene } = getSceneState();

    // ---------------- GRID ----------------
    gridHelper = new THREE.GridHelper(10, 20, 0x444444, 0x222222);
    gridHelper.material.opacity = 0.45;
    gridHelper.material.transparent = true;
    gridHelper.renderOrder = -10; // нижче всього
    scene.add(gridHelper);

    // ---------------- AXES ----------------
    axesHelper = new THREE.AxesHelper(1.5);
    axesHelper.visible = false; // hidden by default (toggle in the toolbar)
    scene.add(axesHelper);

    // ---------------- LIGHTS ----------------
    addLights(scene);

    // theme chosen before the scene existed
    setSceneTheme(sceneTheme);
}

/**
 * Додає променеве освітлення та ambient.
 */
function addLights(scene) {
    // Мʼяке фонове освітлення
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);

    // Направлене світло
    const d1 = new THREE.DirectionalLight(0xffffff, 0.8);
    d1.position.set(3, 5, 2);
    scene.add(d1);

    const d2 = new THREE.DirectionalLight(0xffffff, 0.4);
    d2.position.set(-5, 4, -3);
    scene.add(d2);

    lights.push(ambient, d1, d2);
}

// ======================================================================
//       API: toggle visibility
// ======================================================================

export function toggleGrid() {
    if (gridHelper) {
        gridHelper.visible = !gridHelper.visible;
    }
}

export function toggleAxes() {
    if (axesHelper) {
        axesHelper.visible = !axesHelper.visible;
    }
}

// ======================================================================
//       API: theme (scene background + grid colours)
// ======================================================================

// Light background helps to see and crop dark objects.
const SCENE_THEMES = {
    dark: { background: 0x111111, gridCenter: 0x444444, grid: 0x222222 },
    light: { background: 0xe9ecef, gridCenter: 0x868e96, grid: 0xb8bec4 },
};

let sceneTheme = "dark";

export function setSceneTheme(name) {
    sceneTheme = name;
    const t = SCENE_THEMES[name] || SCENE_THEMES.dark;
    const { scene } = getSceneState();
    if (!scene) return; // applied by initSceneHelpers()
    scene.background = new THREE.Color(t.background);
    if (gridHelper) {
        // GridHelper bakes its colours into the geometry: rebuild it, keep visibility.
        const visible = gridHelper.visible;
        scene.remove(gridHelper);
        gridHelper.geometry.dispose();
        gridHelper.material.dispose();
        gridHelper = new THREE.GridHelper(10, 20, t.gridCenter, t.grid);
        gridHelper.material.opacity = 0.45;
        gridHelper.material.transparent = true;
        gridHelper.renderOrder = -10;
        gridHelper.visible = visible;
        scene.add(gridHelper);
    }
}

export function setGridVisibility(v) {
    if (gridHelper) gridHelper.visible = v;
}

export function setAxesVisibility(v) {
    if (axesHelper) axesHelper.visible = v;
}

// ======================================================================
//       API: cleanup (if ever switching scene)
// ======================================================================

export function disposeSceneHelpers() {
    const { scene } = getSceneState();

    if (gridHelper) {
        scene.remove(gridHelper);
        gridHelper.geometry.dispose();
        gridHelper.material.dispose();
        gridHelper = null;
    }

    if (axesHelper) {
        scene.remove(axesHelper);
        axesHelper = null;
    }

    lights.forEach(light => scene.remove(light));
    lights = [];
}

export function isGridVisible() {
    return gridHelper ? gridHelper.visible : true;
}

export function isAxesVisible() {
    return axesHelper ? axesHelper.visible : false; // toolbar may ask before init: hidden by default
}

