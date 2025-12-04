let scene, camera, renderer, controls, currentObj = null;
let rotationStep = 5;
let pivotHeightStep = 0.01; // 1 см в умовних одиницях

let cropBox = null;
let cropControls = null;
let cropActive = false;

let measureMode = false;
let measurePoints = [];
let measureMarkers = [];
let measureLine = null;
let scaleFactor = 1;  // до калібрування 1 модельна одиниця = 1 мм (або просто units)
let cropHistory = [];

let rotateInterval = null;
let holdTimer = null;
let isHoldingRotate = false;
const rotateHoldDelay = 300;



const container = document.getElementById('canvas-container');
const fileInput = document.getElementById('file-input');
const statusEl = document.getElementById('status');

// ⭐ NEW
let pivotMode = false;
let pivotMarker = null;
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();

function setStatus(msg) {
  statusEl.textContent = msg;
}

init();
animate();

/* -----------------------------------------------------------
   INIT
------------------------------------------------------------*/
function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111111);

  const w = container.clientWidth;
  const h = container.clientHeight;

  camera = new THREE.PerspectiveCamera(60, w / h, 0.01, 2000);
  camera.position.set(2, 2, 2);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h);
  container.appendChild(renderer.domElement);

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  /* Lights */
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1.0);
  hemi.position.set(0, 1, 0);
  scene.add(hemi);

  const dir1 = new THREE.DirectionalLight(0xffffff, 0.8);
  dir1.position.set(5, 10, 7);
  scene.add(dir1);

  /* Grid */
  const grid = new THREE.GridHelper(4, 40, 0x555555, 0x333333);
  grid.position.y = -0.0001;
  scene.add(grid);

  fileInput.addEventListener("change", onFileChange);
  window.addEventListener("resize", onResize);

  /* ⭐ NEW — click handler for pivot selection */
  renderer.domElement.addEventListener("pointerdown", onCanvasClick);

  /* Feature #1: вращение + центр */
  document.getElementById("pivot-center").onclick = () => {
    pivotMode = !pivotMode;
    setStatus(pivotMode ? "Оберіть точку на моделі…" : "Pivot вимкнено");
  };

  document.getElementById("rot-step").onchange = (e) => {
        rotationStep = parseFloat(e.target.value);
        setStatus("Крок обертання: " + rotationStep + "°");
    };

    document.getElementById("pivot-step").onchange = (e) => {
        pivotHeightStep = parseFloat(e.target.value);
        setStatus("Крок підняття/опускання: " + pivotHeightStep);
    };


    document.getElementById("pivot-up").onclick = () => movePivotVertically(+pivotHeightStep);
    document.getElementById("pivot-down").onclick = () => movePivotVertically(-pivotHeightStep);


  document.getElementById("rot-x-plus").onclick  = () => rotateModel("x",  rotationStep);
  document.getElementById("rot-x-minus").onclick = () => rotateModel("x", -rotationStep);
  document.getElementById("rot-y-plus").onclick  = () => rotateModel("y",  rotationStep);
  document.getElementById("rot-y-minus").onclick = () => rotateModel("y", -rotationStep);
  document.getElementById("rot-z-plus").onclick  = () => rotateModel("z",  rotationStep);
  document.getElementById("rot-z-minus").onclick = () => rotateModel("z", -rotationStep);
  
  bindHoldRotate("rot-x-plus", "x", 1);
    bindHoldRotate("rot-x-minus", "x", -1);
    bindHoldRotate("rot-y-plus", "y", 1);
    bindHoldRotate("rot-y-minus", "y", -1);
    bindHoldRotate("rot-z-plus", "z", 1);
    bindHoldRotate("rot-z-minus", "z", -1);


  document.getElementById("flatten").onclick = () => flattenModel();

  document.getElementById("save-glb").onclick = () => saveAsGLB();

  document.getElementById("crop-show").onclick = () => showCropBox();
    document.getElementById("crop-hide").onclick = () => hideCropBox();
    document.getElementById("crop-apply").onclick = () => applyCrop();
    document.getElementById("crop-move").onclick = () => setCropMode("translate");
document.getElementById("crop-scale").onclick = () => setCropMode("scale");
document.getElementById("btnMeasure").onclick = startMeasure;
document.getElementById("btnUndoCrop").onclick = undoCrop;
document.getElementById("btnResetScale").onclick = resetScaleFactor;






  setStatus("Очікую на файл…");
}

/* -----------------------------------------------------------
   WINDOW RESIZE
------------------------------------------------------------*/
function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

/* -----------------------------------------------------------
   FILE LOAD
------------------------------------------------------------*/
function onFileChange(e) {
  const file = e.target.files[0];
  if (!file) return;

  const name = file.name.toLowerCase();
  const reader = new FileReader();

  if (currentObj) {
    scene.remove(currentObj);
    currentObj = null;
  }

  setStatus("Завантаження: " + file.name);

  if (name.endsWith(".ply")) {
    reader.onload = ev => {
      try {
        const loader = new THREE.PLYLoader();
        const geom = loader.parse(ev.target.result);
        geom.computeVertexNormals();

        const mesh = new THREE.Mesh(
          geom,
          new THREE.MeshStandardMaterial({
            color: 0xcccccc,
            roughness: 0.8,
            metalness: 0.1
          })
        );

        addObject(mesh);
      } catch (err) {
        console.error(err);
        setStatus("Помилка при читанні PLY");
      }
    };
    reader.readAsArrayBuffer(file);
  }

  else if (name.endsWith(".obj")) {
    reader.onload = ev => {
      try {
        const loader = new THREE.OBJLoader();
        const obj = loader.parse(ev.target.result);
        addObject(obj);
      } catch (err) {
        console.error(err);
        setStatus("Помилка при читанні OBJ");
      }
    };
    reader.readAsText(file);
  }

  else if (name.endsWith(".glb")) {
        reader.onload = ev => {
            try {
                const arrayBuffer = ev.target.result;

                // ВАЖЛИВО: створюємо Blob URL
                const blob = new Blob([arrayBuffer], { type: "model/gltf-binary" });
                const url = URL.createObjectURL(blob);

                const loader = new THREE.GLTFLoader();

                loader.load(
                    url,
                    gltf => {
                        const obj = gltf.scene;
                        addObject(obj);

                        URL.revokeObjectURL(url);
                        setStatus("GLB завантажено успішно");
                    },
                    undefined,
                    err => {
                        console.error("GLB load error:", err);
                        URL.revokeObjectURL(url);
                        setStatus("Помилка при читанні GLB");
                    }
                );
            } catch (err) {
                console.error(err);
                setStatus("GLB не може бути прочитаний");
            }
        };

        // GLB потрібно читати як ArrayBuffer
        reader.readAsArrayBuffer(file);
    }

}

/* -----------------------------------------------------------
   AUTOCENTER + AUTOSCALE
------------------------------------------------------------*/
function addObject(obj) {
  obj.rotation.x = -Math.PI / 2;
  obj.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());

  obj.traverse(node => {
    if (node.isMesh) {
      node.geometry.translate(-center.x, -center.y, -center.z);
    }
  });

  obj.position.set(0, 0, 0);

  const box2 = new THREE.Box3().setFromObject(obj);
  const size = box2.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  const scaleFactor = 1.5 / maxDim;
  obj.scale.setScalar(scaleFactor);

  scene.add(obj);
  currentObj = obj;

  const dist = maxDim * 2.0;
  camera.position.set(dist, dist, dist);
  controls.target.set(0, 0, 0);
  controls.update();

  setStatus("Модель завантажено");
}

function showCropBox() {

    if (!currentObj) return;

    // --- 0. Видаляємо старий crop-box ---
    if (cropBox) {
        scene.remove(cropBox);
        cropBox.geometry?.dispose?.();
        cropBox.material?.dispose?.();
        cropBox = null;
    }

    if (cropControls) {
        scene.remove(cropControls);
        cropControls.dispose?.();
        cropControls = null;
    }

    currentObj.updateMatrixWorld(true);

    // --- 1. Bounding box ТІЛЬКИ ДЛЯ РОЗМІРУ ---
    const box = new THREE.Box3().setFromObject(currentObj);
    const size = box.getSize(new THREE.Vector3());

    // --- 2. Pivot або fallback = центр моделі ---
    let pivotPos = new THREE.Vector3();

    if (pivotMarker) {
        pivotMarker.updateMatrixWorld(true);
        pivotMarker.getWorldPosition(pivotPos);
    } else {
        // fallback – центр моделі
        pivotPos.copy(box.getCenter(new THREE.Vector3()));   
    }

    // --- Центр cropBox = pivot ---
    const modelCenter = pivotPos.clone();

    // --- 3. Геометрія crop-box ---
    const geom = new THREE.BoxGeometry(size.x, size.y, size.z);
    geom.computeBoundingBox();

    // --- 4. Mesh crop-box ---
    const mat = new THREE.MeshBasicMaterial({
        color: 0x00ff00,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        side: THREE.DoubleSide
    });

    cropBox = new THREE.Mesh(geom, mat);
    cropBox.position.copy(modelCenter);
    cropBox.updateMatrixWorld(true);
    scene.add(cropBox);

    // --- 5. Ребра ---
    const edges = new THREE.EdgesGeometry(geom);
    const edgeLines = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0x00ff00, opacity: 0.85, transparent: true })
    );
    cropBox.add(edgeLines);

    // --- 6. Діагоналі ---
    const bb = geom.boundingBox;
    const min = bb.min;
    const max = bb.max;

    const diagVerts = [
        min.x, min.y, min.z, max.x, max.y, max.z,
        min.x, min.y, max.z, max.x, max.y, min.z,
        min.x, max.y, min.z, max.x, min.y, max.z,
        max.x, min.y, min.z, min.x, max.y, max.z
    ];

    const diagGeom = new THREE.BufferGeometry();
    diagGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(diagVerts, 3)
    );

    const diagLines = new THREE.LineSegments(
        diagGeom,
        new THREE.LineBasicMaterial({ color: 0x00ff00, opacity: 0.45, transparent: true })
    );
    cropBox.add(diagLines);

    // --- 7. TransformControls ---
    cropControls = new THREE.TransformControls(camera, renderer.domElement);
    cropControls.attach(cropBox);

    // --- 8. Адаптивний розмір гізмо ---
    const diag = size.length();
    cropControls.size = Math.max(diag * 0.12, 0.8);

    cropControls.setMode("scale");
    cropControls.setSpace("local");
    scene.add(cropControls);

    cropControls.addEventListener("dragging-changed", e => {
        controls.enabled = !e.value;
    });

    cropActive = true;
}



function setCropMode(mode) {
    if (!cropControls) return;

    if (mode === "translate") {
        cropControls.setMode("translate");
        cropControls.setSpace("world");  // Move працює у світових координатах
    }
    else if (mode === "scale") {
        cropControls.setMode("scale");
        cropControls.setSpace("local");  // Scale працює навколо локального центру
        cropControls.showX = true;
        cropControls.showY = true;
        cropControls.showZ = true;
    }

    setStatus("Crop mode: " + mode);
}


function hideCropBox() {
    if (cropBox) cropBox.visible = false;
    if (cropControls) cropControls.visible = false;
    cropActive = false;
    setStatus("Crop Box приховано");
}

function undoCrop() {
    if (cropHistory.length === 0) {
        setStatus("Немає що відміняти");
        return;
    }

    // Забираємо останній запис з історії
    const last = cropHistory.pop();
    const node = last.node;
    const prevGeom = last.prevGeom;

    if (!node) {
        setStatus("Неможливо відмінити: mesh не знайдено");
        return;
    }

    // Чистимо поточну геометрію, якщо є
    if (node.geometry) {
        node.geometry.dispose();
    }

    // Відновлюємо попередню геометрію
    node.geometry = prevGeom;
    node.visible = true;
    node.updateMatrixWorld(true);

    // Прибираємо crop box та контрол
    if (cropBox) {
        scene.remove(cropBox);
        cropBox = null;
    }
    if (cropControls) {
        scene.remove(cropControls);
        cropControls = null;
    }

    cropActive = false;
    setStatus("Останній crop скасовано");
}



function applyCrop() {
    if (!currentObj || !cropBox) {
        setStatus("Немає Crop Box або моделі");
        return;
    }

    currentObj.updateMatrixWorld(true);
    cropBox.updateMatrixWorld(true);

    // Box у світових координатах
    const cropWorldBox = new THREE.Box3().setFromObject(cropBox);

    const invWorldMatrix = new THREE.Matrix4();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const v3 = new THREE.Vector3();

    currentObj.traverse(node => {
        if (!node.isMesh || !node.geometry || !node.geometry.isBufferGeometry) return;

        const geom = node.geometry;

        // Робимо non-indexed для простоти
        const nonIndexed = geom.index ? geom.toNonIndexed() : geom.clone();
        nonIndexed.computeBoundingBox();

        const posAttr = nonIndexed.attributes.position;
        const newPositions = [];

        // матриця світу й її інверсія
        const worldMatrix = node.matrixWorld.clone();
        invWorldMatrix.copy(worldMatrix).invert();

        for (let i = 0; i < posAttr.count; i += 3) {
            v1.fromBufferAttribute(posAttr, i);
            v2.fromBufferAttribute(posAttr, i + 1);
            v3.fromBufferAttribute(posAttr, i + 2);

            // Переносимо у світові координати
            v1.applyMatrix4(worldMatrix);
            v2.applyMatrix4(worldMatrix);
            v3.applyMatrix4(worldMatrix);

            // Якщо ВСІ вершини трикутника всередині crop-бокса — залишаємо
            if (cropWorldBox.containsPoint(v1) &&
                cropWorldBox.containsPoint(v2) &&
                cropWorldBox.containsPoint(v3)) {

                // Повертаємо їх назад у локальні координати меша
                v1.applyMatrix4(invWorldMatrix);
                v2.applyMatrix4(invWorldMatrix);
                v3.applyMatrix4(invWorldMatrix);

                newPositions.push(
                    v1.x, v1.y, v1.z,
                    v2.x, v2.y, v2.z,
                    v3.x, v3.y, v3.z
                );
            }
        }

        if (newPositions.length > 0) {
            const newGeom = new THREE.BufferGeometry();
            const posArray = new Float32Array(newPositions);
            newGeom.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
            newGeom.computeVertexNormals();

            // Зберігаємо попередню геометрію для Undo
            cropHistory.push({
                node: node,
                prevGeom: node.geometry.clone()
            });

            node.geometry.dispose();
            node.geometry = newGeom;
        } else {
            // Якщо все відфільтрували — можна просто прибрати меш
            node.visible = false;
        }
    });

    // Прибираємо crop box і контрол
    scene.remove(cropBox);
    scene.remove(cropControls);
    cropBox = null;
    cropControls = null;
    cropActive = false;

    currentObj.updateMatrixWorld(true);
    setStatus("Crop застосовано");
}


/* -----------------------------------------------------------
   ⭐ NEW — Canvas click for pivot selection
------------------------------------------------------------*/
function onCanvasClick(event) {
  if (!pivotMode || !currentObj) return;

  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const hit = raycaster.intersectObject(currentObj, true);

  if (!hit.length) return;

  const point = hit[0].point.clone();

  setPivotPoint(point);
  pivotMode = false;
  setStatus("Pivot встановлено");
}

/* -----------------------------------------------------------
   ⭐ NEW — Create pivot marker + set new OrbitControls center
------------------------------------------------------------*/
function setPivotPoint(point) {
    if (pivotMarker) scene.remove(pivotMarker);

    pivotMarker = new THREE.Group();

    // ----- НОВИЙ, КОМПАКТНИЙ ХРЕСТИК -----
    const crossSize = 0.03;
    const crossGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(point.x - crossSize, point.y, point.z),
        new THREE.Vector3(point.x + crossSize, point.y, point.z),

        new THREE.Vector3(point.x, point.y - crossSize, point.z),
        new THREE.Vector3(point.x, point.y + crossSize, point.z),

        new THREE.Vector3(point.x, point.y, point.z - crossSize),
        new THREE.Vector3(point.x, point.y, point.z + crossSize)
    ]);
    const crossMat = new THREE.LineBasicMaterial({ color: 0xff4444 });
    const cross = new THREE.LineSegments(crossGeom, crossMat);
    pivotMarker.add(cross);

    // ----- ОСІ -----
    const axisLen = 0.12;     // короткі осі
    const labelOffset = 0.125;  // зміщення тексту від лінії

    const axes = [
        { dir: new THREE.Vector3(axisLen, 0, 0), color: 0xff0000, label: "X" },
        { dir: new THREE.Vector3(0, axisLen, 0), color: 0x00ff00, label: "Y" },
        { dir: new THREE.Vector3(0, 0, axisLen), color: 0x0000ff, label: "Z" }
    ];

    axes.forEach(a => {
        // Лінія осі
        const geom = new THREE.BufferGeometry().setFromPoints([
            point,
            new THREE.Vector3(point.x + a.dir.x, point.y + a.dir.y, point.z + a.dir.z)
        ]);

        const mat = new THREE.LineBasicMaterial({ color: a.color, linewidth: 1 });
        const line = new THREE.Line(geom, mat);
        pivotMarker.add(line);

        // ПІДПИС ОСІ – тримаємо подалі від лінії
        const labelPos = new THREE.Vector3(
            point.x + a.dir.x * (labelOffset / axisLen),
            point.y + a.dir.y * (labelOffset / axisLen),
            point.z + a.dir.z * (labelOffset / axisLen)
        );

        const sprite = makeTextSprite(a.label, a.color);
        sprite.position.copy(labelPos);
        pivotMarker.add(sprite);
    });

    scene.add(pivotMarker);

    controls.target.copy(point);
    controls.update();
}

/* -----------------------------------------------------------
   EXISTING ALIGNMENT (unchanged)
------------------------------------------------------------*/
function rotateModel(axis, deg) {
    if (!currentObj) return;

    const rad = THREE.MathUtils.degToRad(deg);
    const pivot = controls.target.clone();   // точка, навколо якої обертаємо

    // 1 — переносимо модель, щоб pivot став у (0,0,0)
    currentObj.position.sub(pivot);

    // 2 — обертання навколо осі
    currentObj.rotation[axis] += rad;

    // 3 — повертаємо модель назад у сцену
    currentObj.position.add(pivot);

    currentObj.updateMatrixWorld(true);
}

// function flattenModel() {
//     if (!currentObj) return;

//     // pivot – точка обертання
//     const pivot = controls.target.clone();

//     // наскільки потрібно зсунути модель вниз/вгору до Y = 0
//     const offsetY = pivot.y;

//     // зміщуємо модель (pivot стане на сітку)
//     currentObj.position.y -= offsetY;

//     // оновлюємо target (точка обертання тепер на сітці)
//     controls.target.y = 0;

//     currentObj.updateMatrixWorld(true);
//     controls.update();

//     setStatus("Модель опущена на сітку (орієнтація збережена)");
// }

function flattenModel() {
    if (!currentObj) return;

    // pivot — наша точка обертання
    const pivot = controls.target.clone();

    // наскільки треба зрушити модель вниз/вгору, щоб pivot.y = 0
    const offsetY = pivot.y;

    // 1) опускаємо модель
    currentObj.position.y -= offsetY;

    // 2) pivot marker теж треба зрушити ТАК САМО
    if (pivotMarker) {
        pivotMarker.position.y -= offsetY;
    }

    // 3) pivot тепер на сітці (y = 0)
    controls.target.y = 0;

    currentObj.updateMatrixWorld(true);
    controls.update();

    setStatus("Модель опущена на сітку разом із pivot");
}

function makeTextSprite(text, color) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    ctx.font = 'sprite.scale.set(0.1, 0.05, 1);20px Arial';
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(0.12, 0.06, 1);

    return sprite;
}

// function movePivotVertically(deltaY) {
//     if (!currentObj) return;

//     // pivot = точка, яка повинна залишатись на місці
//     const pivot = controls.target.clone();

//     // Якщо pivot знаходиться вище/нижче — ми рухаємо модель
//     // pivot сам не змінюється, модель зміщується відносно нього
//     currentObj.position.y += deltaY;

//     currentObj.updateMatrixWorld(true);
//     controls.update();
// }

function movePivotVertically(deltaY) {
    if (!currentObj) return;

    // рухаємо модель
    currentObj.position.y += deltaY;

    // рухаємо pivot-маркер разом із моделлю
    if (pivotMarker) {
        pivotMarker.position.y += deltaY;
    }

    // pivot = controls.target → теж рухаємо на той самий дельтаY
    controls.target.y += deltaY;

    currentObj.updateMatrixWorld(true);
    controls.update();
}

function bakeTransforms(obj) {
    obj.updateMatrixWorld(true);

    obj.traverse(node => {
        if (node.isMesh) {

            // Створюємо глибоку копію геометрії
            const g = node.geometry.clone();
            g.applyMatrix4(node.matrixWorld);

            node.geometry = g;

            // Скидаємо трансформації вузла
            node.position.set(0, 0, 0);
            node.rotation.set(0, 0, 0);
            node.scale.set(1, 1, 1);
            node.updateMatrixWorld(true);
        }
    });
}

function downloadGLB(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
}

function saveAsGLB() {
    if (!currentObj) {
        setStatus("Немає моделі для збереження");
        return;
    }

    // Клонуємо модель, щоб не ламати сцену
    const clone = currentObj.clone(true);

    // Важливо: пропікаємо всі трансформації
    bakeTransforms(clone);

    const exporter = new THREE.GLTFExporter();

    exporter.parse(
        clone,
        gltf => {
            const blob = new Blob([gltf], { type: "model/gltf-binary" });
            downloadGLB(blob, "model_fixed.glb");
        },
        { binary: true }
    );
}

/* -----------------------------------------------------------
   RULER TOOL
------------------------------------------------------------*/
function createCrossMarker(size = 1, color = 0xff3333) {
    const group = new THREE.Group();

    const mat = new THREE.LineBasicMaterial({
        color: color,
        linewidth: 2,
        depthTest: false,
        transparent: true
    });

    const half = size * 0.5;

    // X
    {
        const pos = new Float32Array([
            -half, 0, 0,
             half, 0, 0
        ]);
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const line = new THREE.Line(geom, mat);
        group.add(line);
    }

    // Y
    {
        const pos = new Float32Array([
            0, -half, 0,
            0,  half, 0
        ]);
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const line = new THREE.Line(geom, mat);
        group.add(line);
    }

    // Z
    {
        const pos = new Float32Array([
            0, 0, -half,
            0, 0,  half
        ]);
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const line = new THREE.Line(geom, mat);
        group.add(line);
    }

    return group;
}


function startMeasure() {
    measureMode = true;
    measurePoints = [];
    
    // видаляємо старі маркери, якщо були
    measureMarkers.forEach(m => scene.remove(m));
    measureMarkers = [];

    setStatus("Оберіть дві точки на моделі");
}

window.addEventListener("pointerdown", onMeasureClick, false);

function onMeasureClick(event) {
    if (!measureMode || !currentObj) return;

    const rect = renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
    );

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObject(currentObj, true);

    // ❗ Якщо не попали в модель → це клік по OrbitControls → камера вільно крутиться
    if (hits.length === 0) return;

    // Додаємо маркер
    addMeasureMarker(hits[0].point.clone());

    // Якщо обрано дві точки → або калібруємо, або виводимо результат
    if (measureMarkers.length === 2) {

        const p1 = measureMarkers[0].position;
        const p2 = measureMarkers[1].position;
        const distModel = p1.distanceTo(p2);

        if (scaleFactor === 1) {

            // Перше калібрування
            const realStr = prompt("Введіть реальну довжину (мм):");

            if (!realStr || isNaN(realStr) || realStr <= 0) {
                setStatus("Калібрування скасовано");
            } else {
                calibrateScale(parseFloat(realStr), distModel);
            }

        } else {

            // Усі наступні вимірювання — одразу в мм
            const distMM = distModel * scaleFactor;
            setStatus(`Відстань: ${distMM.toFixed(1)} мм`);
        }

        // Вихід з режиму лінійки після 2 точок
        measureMode = false;
    }
}


function addMeasureMarker(pos) {
    const marker = createCrossMarker(2);
    marker.position.copy(pos);

    scene.add(marker);
    measureMarkers.push(marker);

    updateMeasureLine();
}


function updateMeasureLine() {
    if (measureMarkers.length < 2) return;

    const p1 = measureMarkers[0].position;
    const p2 = measureMarkers[1].position;

    // Оновити або створити лінію
    if (!measureLine) {
        const geom = new THREE.BufferGeometry().setFromPoints([p1, p2]);
        const mat = new THREE.LineBasicMaterial({ color: 0xffff00 });
        measureLine = new THREE.Line(geom, mat);
        scene.add(measureLine);
    } else {
        measureLine.geometry.setFromPoints([p1, p2]);
        measureLine.geometry.attributes.position.needsUpdate = true;
    }

    // Розрахунок відстані у мм
    const distModel = p1.distanceTo(p2);
    const distMM = distModel * scaleFactor;

    setStatus(`Відстань: ${distMM.toFixed(1)} мм`);
}


function calibrateScale(realMM, distModel) {

    scaleFactor = realMM / distModel;

    setStatus("Калібрування виконано. Тепер всі відстані в мм.");

    // Очищаємо маркери
    measureMarkers.forEach(m => scene.remove(m));
    measureMarkers = [];

    // Видаляємо лінію
    if (measureLine) {
        scene.remove(measureLine);
        measureLine.geometry.dispose();
        measureLine = null;
    }
}

function resetScaleFactor() {

    // Скидаємо масштаб
    scaleFactor = 1;

    // Очищаємо всі вимірювальні точки
    measureMarkers.forEach(m => scene.remove(m));
    measureMarkers = [];

    // Прибираємо лінію вимірювання
    if (measureLine) {
        scene.remove(measureLine);
        measureLine.geometry.dispose();
        measureLine = null;
    }

    // Скидаємо буфер останньої відстані
    lastModelDistance = null;

    setStatus("Масштаб скинуто. Використовуйте лінійку для нового калібрування.");
}

// AUTOROTATE LOGIC
function startAutoRotate(axis, direction) {
    if (rotateInterval) return;

    rotateInterval = setInterval(() => {
        rotateModel(axis, direction * rotationStep);
    }, 50); 
}

function stopAutoRotate() {
    if (rotateInterval) {
        clearInterval(rotateInterval);
        rotateInterval = null;
    }
}

function bindHoldRotate(btnId, axis, direction) {
    const btn = document.getElementById(btnId);

    btn.addEventListener("mousedown", () => {
        isHoldingRotate = true;

        holdTimer = setTimeout(() => {
            if (isHoldingRotate) {
                startAutoRotate(axis, direction);
            }
        }, rotateHoldDelay);
    });

    btn.addEventListener("mouseup", () => {
        isHoldingRotate = false;
        stopAutoRotate();
    });

    btn.addEventListener("mouseleave", () => {
        isHoldingRotate = false;
        stopAutoRotate();
    });

    // короткий клік = одиничний поворот
    btn.addEventListener("click", () => {
        if (!isHoldingRotate) {
            rotateModel(axis, direction * rotationStep);
        }
    });
}




/* -----------------------------------------------------------
   RENDER LOOP
------------------------------------------------------------*/
function animate() {
    requestAnimationFrame(animate);

    // --- Авто-скейл хрестиків ---
    if (measureMarkers.length > 0) {
        for (let m of measureMarkers) {
            const dist = camera.position.distanceTo(m.position);
            const scale = dist * 0.01; // підбирається досвідом
            m.scale.set(scale, scale, scale);
        }
    }

    // --- Оновлення лінії, якщо вона є ---
    if (measureLine && measureMarkers.length >= 2) {
        const p1 = measureMarkers[0].position;
        const p2 = measureMarkers[1].position;

        measureLine.geometry.setFromPoints([p1, p2]);
        measureLine.geometry.attributes.position.needsUpdate = true;
    }

    renderer.render(scene, camera);
}


