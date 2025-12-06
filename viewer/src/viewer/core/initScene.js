// src/viewer/core/initScene.js

import * as THREE from "three";

import viewerCore, { viewerEvents } from "../viewerCore";

let scene, camera, renderer, container;

export function initScene(target) {
    container = target;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111111);

    const w = container.clientWidth;
    const h = container.clientHeight;

    camera = new THREE.PerspectiveCamera(60, w / h, 0.01, 2000);
    camera.position.set(2, 2, 4);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    container.appendChild(renderer.domElement);

    window.addEventListener("resize", () => {
        const w = container.clientWidth;
        const h = container.clientHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
    });
}

export function animate() {
    requestAnimationFrame(animate);

    // 🔥 Передаємо Reactу поточний розмір MeasureBox
    const dims = viewerCore.getMeasureBoxSizeMM?.();
    viewerEvents.emit("measureBox:update", dims || null);
    
    renderer.render(scene, camera);
}

export function disposeScene() {
    renderer.dispose();
}

export function getSceneState() {
    return { scene, camera, renderer, container };
}
