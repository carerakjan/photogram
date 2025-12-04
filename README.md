# 📘 Video → 3D Mesh Pipeline (Docker-first)
### COLMAP (Sparse, Docker) + OpenMVS (Dense/Mesh/Texture, Docker) + Web Viewer

Оновлена версія пайплайна під **Ubuntu 25.10**, з єдиною робочою папкою **`workspace/`**
та WebGL-вʼювером для швидкого перегляду моделі.

Основний шлях:

> **`input/video/<file>.mp4` → `input/images/` → COLMAP sparse → OpenMVS → `workspace/output/model.obj`**

- COLMAP запускається переважно **через Docker** (є також локальний скрипт).
- OpenMVS запускається **тільки через Docker**.
- Вʼювер (`/viewer/index.html`) дозволяє відкривати `model.obj` у браузері (Three.js).

---

## 📂 Структура проєкту

```text
colmap_project/
  docker/
    Dockerfile.colmap
    Dockerfile.openmvs
    Dockerfile.open3d
    Dockerfile.blender
  docker-compose.yml

  input/
    video/             # сюди класти відео (boat.mp4 тощо)
    images/            # сюди автоматично будуть збережені кадри

  workspace/
    database.db        # база COLMAP
    sparse/
      0/               # sparse-модель (BIN) від COLMAP
    mvs/               # проміжні файли OpenMVS (scene.mvs, mesh, ... )
    output/            # фінальна модель model.obj

  python/              # допоміжні Python-утиліти
  scripts/             # bash-скрипти пайплайна

viewer/
  index.html           # WebGL-вʼювер (Three.js)
```

Усі Docker-контейнери працюють з проєктом, змонтованим у `/app`:

```yaml
working_dir: /app
volumes:
  - .:/app
```

---

## 🧱 Попередні залежності (на хості)

```bash
sudo apt update
sudo apt install -y ffmpeg bc docker.io docker-compose-plugin
```

Перевірити Docker:

```bash
docker info
```
---

## 🛠️ Права на виконання скриптів

Після клонування або розпакування проєкту надайте скриптам право на виконання:
```bash
chmod +x scripts/*.sh
```
або рекурсивно:
```bash
find scripts/ -type f -name "*.sh" -exec chmod +x {} \;
```
Тепер можна запускати скрипти:
```bash
bash scripts/run_all.sh input/video/boat.mp4
```
або напряму:
```bash
./scripts/2_run_colmap.sh
```
---

## 🐳 1. Зібрати Docker-образи

```bash
cd colmap_project
bash scripts/0_build_docker_images.sh
```

Це створить образи:

- `colmap:cli`
- `openmvs:stable`
- (опційно) `open3d:cli`, `blender:cli`

Альтернатива через compose:

```bash
docker compose build
```

---

## 🎞 2. Витягнути кадри з відео

Поклади відео у:

```text
colmap_project/input/video/boat.mp4
```

Запуск:

```bash
bash scripts/1_extract_frames.sh input/video/boat.mp4
```

Скрипт:

- аналізує відео через `ffprobe` (кількість кадрів),
- підбирає коефіцієнт прорідження (FACTOR = 1/3/5/8/10),
- витягує кадри з `ffmpeg` у:

```text
input/images/frame_00001.jpg, ...
```

---

## 🧠 3. COLMAP sparse reconstruction

Робоча папка — `workspace/`.

### Варіант A — **Docker (рекомендовано)**

```bash
bash scripts/2_run_colmap_sparse_docker.sh
```

COLMAP:

- створює `workspace/database.db`,
- виконує `feature_extractor` + `sequential_matcher`,
- запускає `mapper`,
- результат:

```text
workspace/sparse/0/
    cameras.bin
    images.bin
    points3D.bin
```

### Варіант B — локально (без Docker, якщо COLMAP встановлено на хості)

```bash
bash scripts/2_run_colmap_sparse.sh
```

Робить те саме, але викликає `colmap` напряму на хості.

---

## 🔁 4. (Опціонально) BIN → TXT

Якщо потрібно отримати текстові файли COLMAP (`cameras.txt`, `images.txt`, `points3D.txt`):

### Локально:

```bash
bash scripts/!3_convert_bin_to_txt.sh
```

### Через Docker:

```bash
bash scripts/!3_convert_bin_to_txt_docker.sh
```

> Основний OpenMVS-пайплайн TXT **не потребує**, працює напряму з BIN.

---

## 🧱 5. OpenMVS (dense + mesh + texture через Docker)

Основний скрипт:

```bash
bash scripts/4_run_openmvs_docker.sh
```

Він виконує послідовність:

1. **InterfaceCOLMAP**  
   - читає `workspace/sparse/0` (BIN)  
   - створює `workspace/mvs/scene.mvs`

2. **DensifyPointCloud** (`resolution-level 2`, під твій ноут)  
   - `workspace/mvs/scene_dense.mvs`

3. **ReconstructMesh** (`smooth 1`)  
   - `workspace/mvs/mesh.ply`

4. **RefineMesh** (`resolution-level 2`, `max-face-area 128`)  
   - `workspace/mvs/mesh_refine.ply`  
   - обмежує максимальну площу грані, дає стабільну деталізацію

5. **TextureMesh** (дефолтна якість, без `--quality high`)  
   - `workspace/output/model.obj` (формат OBJ)

---

## 🚀 6. Повний пайплайн однією командою

```bash
bash scripts/run_all.sh input/video/boat.mp4
```

Послідовність:

1. `1_extract_frames.sh input/video/boat.mp4`
2. `2_run_colmap_sparse_docker.sh`
3. `4_run_openmvs_docker.sh`

> BIN→TXT крок *опціональний* і сюди **не входить**.

---

## 🌐 7. WebGL-вʼювер (Three.js)

У корені архіву є папка `viewer/` з файлом `index.html`.

### Варіант A — просто відкрити файл

На десктопі:

```text
viewer/index.html
```

Відкриваєш у браузері (Chrome / Firefox) → обираєш `workspace/output/model.obj`
або `workspace/output/model.ply` (якщо експортуватимеш PLY).

### Варіант B — через Docker / Nginx

```bash
cd colmap_project
docker compose up viewer
```

Потім у браузері:

```text
http://localhost:8080
```

---

## ✅ Очікуваний результат

Після успішного запуску:

- у `workspace/output/model.obj` — готова 3D-модель з текстурами,
- у `viewer/index.html` — можливість швидко подивитись її прямо в браузері.

Ключові моменти конфігурації під Ubuntu 25.10 та твій ноутбук:

- **`workspace/`** містить усі робочі підпапки: `sparse/`, `mvs/`, `output/`
- OpenMVS:
  - `RefineMesh --max-face-area 128` (жорстко задано в скрипті),
  - без `--quality high` у `TextureMesh` (дефолтна якість, стабільність > максимум).
- Немає папки `dense/` в структурі проєкту — усі проміжні dense-дані зберігаються в `workspace/mvs/`.
