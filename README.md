# 📘 Video → 3D Mesh Pipeline (Docker-first)
### COLMAP (CUDA, офіційний образ) + OpenMVS (Docker) + Web Viewer

Пайплайн для **Windows 11 + Docker Desktop (WSL2) + NVIDIA GPU**. На Linux працює так само.

> **`input/video/<file>.mp4` → `input/images/` → COLMAP (GPU) → `workspace/dense/` → OpenMVS → `workspace/output/model.obj`**

- COLMAP: офіційний образ **`colmap/colmap:latest`** (4.x, CUDA). Збирати нічого не треба.
- OpenMVS: збирається локально з `docker/Dockerfile.openmvs` (v2.2.0, CPU).
- ffmpeg: з хоста, якщо встановлений, інакше з Docker-образу.
- Вʼювер: React + Three.js у `viewer/`.

---

## 📂 Структура

```text
photogram/                   # корінь проєкту (будь-де: C:\, D:\ або всередині WSL)
  photogram.ps1              # запуск з PowerShell (Windows)
  docker-compose.yml
  docker/Dockerfile.openmvs
  scripts/                   # bash-скрипти (Linux / WSL)
    lib/common.sh            # спільні налаштування (образи, GPU, шляхи)
    0_build_docker_images.sh
    1_extract_frames.sh
    2_run_colmap.sh
    3_convert_bin_to_txt.sh  # опційно
    4_run_openmvs.sh
    run_all.sh
  input/
    video/                   # сюди класти відео
    images/                  # кадри (створюються автоматично)
  workspace/
    database.db              # база COLMAP
    sparse/0, 1, ...         # sparse-моделі від mapper
    dense/                   # найбільша модель після андисторсії: images/ + sparse/
    mvs/                     # проміжні файли OpenMVS
    output/model.obj         # результат
  viewer/                    # WebGL-вʼювер
```

### Шлях до проєкту

Шлях **ніде не прописується**: скрипти визначають корінь проєкту за своїм розташуванням,
і він монтується в контейнери як `/data`. Це те саме, що робить ручна команда

```powershell
docker run --rm --gpus all -v "D:\...\colmap_project:/data" colmap/colmap:latest colmap ...
```

Необовʼязкова змінна **`PROJECT_DIR`** (за замовчуванням порожня) потрібна тільки тоді,
коли дані (`input/`, `workspace/`) мають лежати окремо від коду:

```powershell
$env:PROJECT_DIR = "E:\scans\boat"; .\photogram.ps1 all E:\scans\boat\input\video\boat.mp4
# або: .\photogram.ps1 all ... -ProjectDir E:\scans\boat
```

```bash
PROJECT_DIR=~/scans/boat bash scripts/run_all.sh ~/scans/boat/input/video/boat.mp4
```

### Де тримати проєкт на Windows

| Розташування | Як запускати | Швидкість I/O у Docker |
|---|---|---|
| `C:\...` / `D:\...` | `.\photogram.ps1 ...` з PowerShell | працює, але повільніше (файли йдуть через шар спільного доступу WSL2) |
| всередині WSL, напр. `~/photogram` (`\\wsl$\Ubuntu\home\<user>\photogram`) | `bash scripts/...` у терміналі WSL або той самий `.\photogram.ps1` | найшвидше |

Для великих відео (тисячі кадрів) краще варіант у WSL. Скрипти попереджають, якщо проєкт лежить на диску Windows.

---

## 🧱 Попередні вимоги

1. **Docker Desktop** з бекендом WSL2.
2. Драйвер **NVIDIA** для Windows (CUDA всередині WSL2 ставити окремо не треба).
3. Перевірка, що GPU видно в контейнері:

```powershell
docker run --rm --gpus all colmap/colmap:latest nvidia-smi
```

4. Для запуску з PowerShell, якщо скрипти заблоковані політикою:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

5. Якщо клонуєте репозиторій з Windows, `.gitattributes` сам тримає `*.sh` з LF.
   Якщо репо вже було склоноване з CRLF, закомітьте або збережіть свої зміни (команда нижче їх відкине)
   і перечитайте файли з репозиторію: `git rm --cached -r . ; git reset --hard`.

---

## 🚀 Швидкий старт

### Windows (PowerShell)

```powershell
cd D:\colmap_project_with_viewer_final\colmap_project   # або де лежить проєкт
.\photogram.ps1 setup                                   # pull COLMAP/ffmpeg, збірка OpenMVS, перевірка GPU
.\photogram.ps1 all input\video\boat.mp4                # повний пайплайн
```

Окремі кроки:

```powershell
.\photogram.ps1 gpu                            # nvidia-smi у контейнері
.\photogram.ps1 frames input\video\boat.mp4    # кадри (-Factor 4 = кожен 4-й)
.\photogram.ps1 colmap                         # COLMAP на GPU
.\photogram.ps1 colmap -Cpu                    # COLMAP без GPU
.\photogram.ps1 txt                            # опційно: BIN -> TXT
.\photogram.ps1 openmvs                        # OpenMVS (-SkipRefine, -DenseResLevel 2 ...)
Get-Help .\photogram.ps1 -Detailed             # усі параметри
```

### Linux / WSL (bash)

```bash
bash scripts/0_build_docker_images.sh
bash scripts/run_all.sh input/video/boat.mp4

# окремо
bash scripts/1_extract_frames.sh input/video/boat.mp4
bash scripts/2_run_colmap.sh
USE_GPU=0 bash scripts/2_run_colmap.sh          # без GPU
bash scripts/4_run_openmvs.sh
```

---

## ⚙️ Параметри

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `USE_GPU` | `-Cpu` | `1` | GPU для SIFT, матчингу і bundle adjustment |
| `CAMERA_MODEL` | `-CameraModel` | `OPENCV` | модель камери (з дисторсією; далі андисторсія) |
| `MAX_IMAGE_SIZE` | `-MaxImageSize` | `4096` | макс. сторона кадру для SIFT |
| `SEQ_OVERLAP` | `-SeqOverlap` | `15` | скільки сусідніх кадрів матчити |
| `QUADRATIC_OVERLAP` | `-NoQuadraticOverlap` | `1` | ще й кадри з розривом 16, 32, 64…; вимкнути для симетричних об'єктів (перед/зад авто з однаковим номером дають хибні пари) |
| `TWO_VIEW_MIN_INLIERS` | `-TwoViewMinInliers` | `15` | мінімум інлаєрів для пари кадрів. На авто 100 відсіяв і слабкі справжні пари: модель розпалась на 3 частини. Залишаємо 15 |
| `PAIR_FILTER` | `-PairFilter` | `0` | перевіряє далекі пари проти орієнтацій, усереднених лише за сусідніми кадрами, і видаляє хибні (симетрія перед/зад). Потрібен Node.js |
| `PAIR_FILTER_MAX_DEG` | `-PairFilterMaxDeg` | `30` | допуск розбіжності повороту для далекої пари, градуси |
| `LOOP_CLOSURE` | `-LoopClosure` | `0` | другий прохід: пари між колами зйомки, знайдені за позами першого проходу, матчаться, фільтруються (як `PAIR_FILTER`), і mapper запускається ще раз. Краще з `-NoQuadraticOverlap`. Потрібен Node.js |
| `LOOP_REF` | `-LoopRef` | `short` | еталон фільтра пар петлі: `short` = орієнтації з ланцюжка сусідніх пар (на довгих відео дрейфує на 30–40° і відкидає справжні пари); `firstpass` = пози першого проходу mapper (зберігаються в прогоні як `sparse_firstpass`) |
| `MASK_PATH` | `-MaskPath` | — | тека з масками об'єкта `<кадр>.mask.png` (255 = об'єкт) для DensifyPointCloud, напр. `workspace\masks` від `scripts/masks/sam2_video_masks.py`; фон (земля) не потрапляє в хмару |
| `SAVE_RUN` | `-NoSaveRun` | `1` | копіювати результат кожного кроку в `workspace/runs/<дата-час>_colmap_<прапорці>/` (OpenMVS у підпапку `openmvs/` того прогону COLMAP), з `params.txt` і QA; ~0,6 GB на COLMAP, ~0,3 GB на OpenMVS |
| `RUN_TAG` | `-RunTag` | — | мітка в назві папки прогону, напр. назва об'єкта (`kuga`, `boat1`) |
| `MAPPER` | `-Mapper` | `incremental` | `global` = глобальний SfM (усереднення поворотів, усі пози разом), має краще зводити кола зйомки |
| `MIN_NUM_MATCHES` | `-MinNumMatches` | `15` | мінімум матчів для пари в mapper |
| `ALIGN_UP` | `-NoAlignUp` | `1` | повернути модель «верхом» на +Y за орієнтацією кадрів (`model_orientation_aligner` + поворот); лише поворот, розміри не змінюються |
| `FACTOR` | `-Factor` | авто | брати кожен N-й кадр |
| `DENSE_RES_LEVEL` | `-DenseResLevel` | `1` | DensifyPointCloud `--resolution-level` |
| `REFINE_RES_LEVEL` | `-RefineResLevel` | `2` | RefineMesh `--resolution-level` |
| `MAX_FACE_AREA` | `-MaxFaceArea` | `64` | RefineMesh `--max-face-area` |
| `SKIP_REFINE` | `-SkipRefine` | `0` | пропустити RefineMesh |
| `OPENMVS_FROM` | `-OpenMvsFrom` | `scene` | `mesh` = почати з ReconstructMesh на готовому `scene_dense.mvs` (без повторного Densify) |
| `MESH_MIN_POINT_DIST` | `-MeshMinPointDist` | `2.5` | ReconstructMesh `--min-point-distance` (px); більше = менше точок і RAM |
| `MESH_FREE_SPACE` | `-MeshFreeSpace` | `0` | ReconstructMesh `--free-space-support`: слабко представлені поверхні (глянцевий дах) не «провалюються»; більше RAM |
| `MESH_CLEANUP` | `-NoMeshCleanup` | `1` | лишати лише найбільшу компоненту mesh (прибирає «літаючі» фрагменти фону); `0` = базова лінія для A/B |
| `CLEAN_MIN_RATIO` | `-CleanMinRatio` | `1.0` | лишати ще й компоненти з ≥ ratio × граней найбільшої (напр. `0.2`) |
| `COLMAP_IMAGE` | `-ColmapImage` | `colmap/colmap:latest` | можна закріпити версію, напр. `colmap/colmap:20261109.9263` |
| `OPENMVS_IMAGE` | `-OpenMvsImage` | `openmvs:cuda` (`openmvs:stable` з `-Cpu`) | CUDA-збірка рахує DensifyPointCloud на GPU; `openmvs:stable` — лише CPU |
| `FFMPEG_IMAGE` | `-FfmpegImage` | `jrottenberg/ffmpeg:9.1-ubuntu2404` | |
| `PROJECT_DIR` | `-ProjectDir` | порожньо | тека з даними, якщо вона окремо від коду |

---

## 🧠 Що робить кожен крок

**1. Кадри.** `ffprobe` рахує кадри, коефіцієнт прорідження обирається автоматично
(≤300 → кожен, ≤600 → 3-й, ≤1200 → 5-й, ≤2000 → 8-й, інакше 10-й).

**2. COLMAP** (`2_run_colmap.sh` / `photogram.ps1 colmap`):

1. `feature_extractor`: модель камери `OPENCV`, одна камера на все відео, SIFT на GPU.
2. `sequential_matcher`: матчинг сусідніх кадрів на GPU.
3. `mapper`: bundle adjustment на GPU (`--Mapper.ba_use_gpu`).
4. Обирається **найбільша** модель із `workspace/sparse/*`.
5. `image_undistorter` → `workspace/dense/` (виправлені кадри + PINHOLE-модель для OpenMVS).

> **Зміни CLI після COLMAP 3.8.** `--SiftExtraction.use_gpu/num_threads/max_image_size/gpu_index`
> тепер `--FeatureExtraction.*`, `--SiftMatching.use_gpu/num_threads/gpu_index` тепер `--FeatureMatching.*`.
> Параметри алгоритму SIFT (`--SiftExtraction.max_num_features`, `--SiftMatching.max_ratio` тощо) лишились під старими назвами.
> Скрипти самі визначають, яку схему підтримує образ, тож працюють і зі старими версіями.

**3. (опційно) BIN → TXT**: `workspace/dense/sparse_txt/`.

**4. OpenMVS**: `InterfaceCOLMAP` → `DensifyPointCloud` → `ReconstructMesh` → очистка mesh (найбільша компонента, `scripts/lib/mesh_keep_largest.py`) → `RefineMesh` → `TextureMesh`
→ `workspace/output/model.obj`. Для A/B у `workspace/mvs/` лишаються `mesh.ply` (сирий) і `mesh_clean.ply`.

---

## 🐳 docker compose

```bash
docker compose run --rm colmap colmap -h
docker compose build openmvs
docker compose up viewer        # http://localhost:8080
```

Сервіс `colmap` має резервацію GPU (`deploy.resources.reservations.devices`).

---

## 🌐 Вʼювер (React + Three.js)

```bash
cd viewer
npm install
npm start            # dev-сервер: http://localhost:3000
npm run build        # збірка в viewer/public/dist
```

Після `npm run build` можна віддати збірку через nginx: `docker compose up viewer` → http://localhost:8080,
або `bash scripts/run_viewer.sh` → http://localhost:8000. У вʼювері відкриваєте `workspace/output/model.obj`.
