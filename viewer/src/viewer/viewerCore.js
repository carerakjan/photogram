// src/viewer/viewerCore.js

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";

let scene, camera, renderer, controls;

export function initViewer(container) {

    // 1) СЦЕНА
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111111);

    // 2) КАМЕРА
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera = new THREE.PerspectiveCamera(60, w/h, 0.1, 2000);
    camera.position.set(2,2,4);

    // 3) РЕНДЕР
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    container.appendChild(renderer.domElement);

    // 4) ОРБІТ КОНТРОЛИ
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    // 5) Світло + сітка
    scene.add(new THREE.AmbientLight(0xffffff, 0.4));
    const dir = new THREE.DirectionalLight(0xffffff, 1);
    dir.position.set(5,10,5);
    scene.add(dir);

    const grid = new THREE.GridHelper(10, 20, 0x444444, 0x222222);
    scene.add(grid);

    // 6) Анімаційний цикл
    function animate(){
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene,camera);
    }
    animate();
}

export function disposeViewer() {
    // очищення якщо потрібно
}
