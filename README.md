# 📘 Video → 3D Mesh Pipeline (Docker-first)
### COLMAP (CUDA, офіційний образ) + SAM 2 маски + OpenMVS (CUDA) + Web Viewer

Пайплайн для **Windows 11 + Docker Desktop (WSL2) + NVIDIA GPU**. На Linux працює так само.

> **`input/video/<file>.mp4` → `input/images/` → COLMAP (GPU) → QA траєкторії → `workspace/dense/` → маски SAM 2 (опційно) → OpenMVS → `workspace/output/model.obj` → вʼювер (калібрування масштабу, Measure Box)**

- COLMAP: офіційний образ **`colmap/colmap:latest`** (4.x, CUDA). Збирати нічого не треба.
- OpenMVS: збирається локально з `docker/Dockerfile.openmvs` (v2.2.0). Образ `openmvs:cuda` рахує DensifyPointCloud на GPU, `openmvs:stable` працює лише на CPU.
- Маски об'єкта: SAM 2.1 (Ultralytics) у Docker-образі `ultralytics/ultralytics`, офлайн.
- QA і службові скрипти: Node.js (`scripts/qa/*.js`; потрібен Node 22+ через `node:sqlite`).
- ffmpeg: з хоста, якщо встановлений, інакше з Docker-образу.
- Вʼювер: React + Three.js у `viewer/`.

### Мета

Інструмент для визначення **габаритних розмірів** об'єкта (довжина, ширина, висота) за відео, знятим
по колу навколо нього. Розробляється для морських безекіпажних апаратів (МБеК): глянцевий однотонний корпус,
вода, віддзеркалення. Тестується на авто та відкритих наборах із лазерним еталоном (Tanks and Temples).

- **Критерій успіху** — менша похибка габаритів (мм і %) і стабільність між прогонами, а не «гарніша модель».
- **Кожна зміна** приймається лише після A/B-порівняння з базовою лінією на 3–5 об'єктах; нове вмикається
  параметром, а значення за замовчуванням лишаються старими.
- **Офлайн:** усі обчислення локально в Docker; реальні матеріали не завантажуються на сторонні сервіси.
- **Похибка має два джерела**, і їх оцінюють окремо: геометрія моделі (траєкторія камер, щільна реконструкція)
  і калібрування масштабу оператором (див. «Точність проти лазерного скану»).

---

## 📂 Структура

```text
photogram/                   # корінь проєкту (будь-де: C:\, D:\ або всередині WSL)
  photogram.ps1              # запуск з PowerShell (Windows)
  docker-compose.yml
  docker/Dockerfile.openmvs
  scripts/                   # bash-скрипти (Linux / WSL)
    lib/common.sh            # спільні налаштування (образи, GPU, шляхи, збереження прогонів)
    lib/mesh_keep_largest.py # очистка mesh: найбільша компонента
    0_build_docker_images.sh
    1_extract_frames.sh
    2_run_colmap.sh
    3_convert_bin_to_txt.sh  # опційно
    4_run_openmvs.sh
    run_all.sh
    masks/sam2_video_masks.py  # маски об'єкта SAM 2 для OpenMVS
    qa/                      # перевірки якості та точності
      colmap_qa.js           # QA траєкторії (запускається автоматично після COLMAP)
      pair_filter.js         # фільтр далеких пар (симетричні «двійники»)
      loop_candidates.js     # кандидати на замикання петлі за позами першого проходу
      gt_dims.js             # еталонні габарити з лазерного скану
      gt_compare.py          # точність моделі проти лазерного скану (Open3D)
      traj.js, far.js, up.js, loop.js   # ручні діагностичні утиліти
  input/
    video/                   # сюди класти відео
    images/                  # кадри (створюються автоматично)
  workspace/
    database.db              # база COLMAP
    sparse/0, 1, ...         # sparse-моделі від mapper
    sparse_firstpass/        # перший прохід (лише з -LoopRef firstpass)
    dense/                   # найбільша модель після андисторсії: images/ + sparse/
    masks/                   # маски SAM 2 <кадр>.mask.png + params.txt + _contact_sheet.jpg
    models/                  # ваги SAM 2 (sam2.1_b.pt, качаються автоматично)
    mvs/                     # проміжні файли OpenMVS
    output/model.obj         # результат
    runs/                    # архів усіх прогонів (див. «Архів прогонів»)
    gt/<об'єкт>/             # еталонні лазерні скани (Tanks and Temples)
    qa_colmap.json, pair_filter.json, loop_pairs.txt, frames_params.txt, last_run.txt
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

6. **Node.js 22+** на хості для QA, фільтра пар і замикання петлі (без нього ці кроки пропускаються з попередженням).

7. **Памʼять WSL2.** ReconstructMesh на 10–15 млн точок потребує > 10 ГБ RAM. У `%USERPROFILE%\.wslconfig`
   задайте `memory=` і `swap=16GB`; тека з `swapFile=` **має існувати**, інакше swap мовчки дорівнює 0
   (після змін: `wsl --shutdown` і перезапуск Docker Desktop). Маски SAM 2 зменшують потребу в RAM.

---

## 🚀 Швидкий старт

### Windows (PowerShell)

```powershell
cd D:\colmap_project_with_viewer_final\colmap_project   # або де лежить проєкт
.\photogram.ps1 setup                                   # pull COLMAP/ffmpeg, збірка OpenMVS, перевірка GPU
.\photogram.ps1 all input\video\boat.mp4                # повний пайплайн з налаштуваннями за замовчуванням
```

Окремі кроки:

```powershell
.\photogram.ps1 gpu                            # nvidia-smi у контейнері
.\photogram.ps1 frames input\video\boat.mp4    # кадри (-Factor 4 = кожен 4-й)
.\photogram.ps1 colmap                         # COLMAP на GPU
.\photogram.ps1 colmap -Cpu                    # COLMAP без GPU
.\photogram.ps1 txt                            # опційно: BIN -> TXT
.\photogram.ps1 openmvs                        # OpenMVS (-SkipRefine, -DenseResLevel 2 ...)
.\photogram.ps1 masks                          # UI масок SAM 2 у браузері: http://localhost:8765
.\photogram.ps1 viewer                         # вʼювер / редактор моделі: http://localhost:8080
Get-Help .\photogram.ps1 -Detailed             # усі параметри
```

### Рекомендований порядок для обходу об'єкта по колу (перевірено на авто і вантажівці)

```powershell
# 1. Кадри: ціль ~300–400 кадрів (для довгих відео задавайте -Factor явно)
.\photogram.ps1 frames input\video\object.mp4 -Factor 20

# 2. COLMAP: глобальний SfM, без quadratic overlap, із замиканням петлі між колами
.\photogram.ps1 colmap -Mapper global -NoQuadraticOverlap -LoopClosure -LoopRef firstpass -RunTag object
#    -> подивіться QA наприкінці (workspace\qa_colmap.json). Попередження про стрибки = не йти в OpenMVS.

# 3. Маски SAM 2: .\photogram.ps1 masks -> http://localhost:8765 (інструкція: masker\MANUAL.md)

# 4. OpenMVS з масками. Для 4K-кадрів: -DenseResLevel 2 -RefineResLevel 3
.\photogram.ps1 openmvs -MaskPath workspace\masks -RunTag object
```

> `-LoopRef firstpass` додано після тестів на Truck і Caterpillar (див. «COLMAP», крок 3c); A/B триває,
> тому за замовчуванням лишається `short`.

### Linux / WSL (bash)

```bash
bash scripts/0_build_docker_images.sh
bash scripts/run_all.sh input/video/boat.mp4

# окремо
bash scripts/1_extract_frames.sh input/video/boat.mp4
bash scripts/2_run_colmap.sh
USE_GPU=0 bash scripts/2_run_colmap.sh          # без GPU
MAPPER=global QUADRATIC_OVERLAP=0 LOOP_CLOSURE=1 LOOP_REF=firstpass RUN_TAG=object bash scripts/2_run_colmap.sh
MASK_PATH=workspace/masks bash scripts/4_run_openmvs.sh
```

---

## ⚙️ Параметри

Параметри передаються кроку, якого стосуються. У PowerShell — прапорцем після назви кроку
(`.\photogram.ps1 colmap -Mapper global`), у bash — змінною оточення перед скриптом
(`MAPPER=global bash scripts/2_run_colmap.sh`). `.\photogram.ps1 all` / `run_all.sh` приймає параметри всіх кроків.

| Крок | PowerShell | bash | Контейнер / утиліта |
|---|---|---|---|
| кадри | `.\photogram.ps1 frames <відео>` | `scripts/1_extract_frames.sh <відео>` | ffmpeg / ffprobe (хост або `FFMPEG_IMAGE`) |
| COLMAP | `.\photogram.ps1 colmap` | `scripts/2_run_colmap.sh` | `colmap/colmap` (`COLMAP_IMAGE`) + Node.js на хості (QA, фільтр пар, петля) |
| маски (UI) | `.\photogram.ps1 masks` | `scripts/mask_ui.sh` | `ultralytics/ultralytics` (`MASK_IMAGE`) + Node.js на хості для збірки UI |
| маски (CLI) | `docker run … sam2_video_masks.py` (див. крок 4) | те саме | `ultralytics/ultralytics` |
| OpenMVS | `.\photogram.ps1 openmvs` | `scripts/4_run_openmvs.sh` | `openmvs:cuda` / `openmvs:stable` (`OPENMVS_IMAGE`) |
| вʼювер | `.\photogram.ps1 viewer` | `scripts/run_viewer.sh` | `nginx:alpine` (`VIEWER_IMAGE`) + Node.js на хості для збірки |

### Кадри — `frames` / `1_extract_frames.sh`

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `FACTOR` | `-Factor` | авто | брати кожен N-й кадр. Авто розраховане на короткі відео (>2000 кадрів → 10); для довгих задавайте так, щоб вийшло ~300–400 кадрів (250 с 4K → 20, 380 с → 30) |
| `FFMPEG_IMAGE` | `-FfmpegImage` | `jrottenberg/ffmpeg:9.1-ubuntu2404` | образ ffmpeg, якщо його немає на хості |

### COLMAP — `colmap` / `2_run_colmap.sh`

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `USE_GPU` | `-Cpu` | `1` | GPU для SIFT, матчингу і bundle adjustment (`-Cpu` вимикає; діє і на OpenMVS) |
| `COLMAP_IMAGE` | `-ColmapImage` | `colmap/colmap:latest` | можна закріпити версію, напр. `colmap/colmap:20261109.9263` |
| `CAMERA_MODEL` | `-CameraModel` | `OPENCV` | модель камери (з дисторсією; далі андисторсія) |
| `MAX_IMAGE_SIZE` | `-MaxImageSize` | `4096` | макс. сторона кадру для SIFT |
| `SEQ_OVERLAP` | `-SeqOverlap` | `15` | скільки сусідніх кадрів матчити |
| `QUADRATIC_OVERLAP` | `-NoQuadraticOverlap` | `1` | ще й кадри з розривом 16, 32, 64…; вимкнути для симетричних об'єктів (перед/зад авто з однаковим номером дають хибні пари) |
| `TWO_VIEW_MIN_INLIERS` | `-TwoViewMinInliers` | `15` | мінімум інлаєрів для пари кадрів. На авто 100 відсіяв і слабкі справжні пари: модель розпалась на 3 частини. Залишаємо 15 |
| `MIN_NUM_MATCHES` | `-MinNumMatches` | `15` | мінімум матчів для пари в mapper |
| `MAPPER` | `-Mapper` | `incremental` | `global` = глобальний SfM (усереднення поворотів, усі пози разом), краще зводить кола зйомки. Bundle adjustment у ньому йде на CPU (Ceres в образі без CUDA) |
| `PAIR_FILTER` | `-PairFilter` | `0` | перевіряє далекі пари проти орієнтацій, усереднених лише за сусідніми кадрами, і видаляє хибні (симетрія перед/зад). Потрібен Node.js |
| `PAIR_FILTER_MAX_DEG` | `-PairFilterMaxDeg` | `30` | допуск розбіжності повороту для далекої пари, градуси (і для фільтра пар петлі) |
| `LOOP_CLOSURE` | `-LoopClosure` | `0` | другий прохід: пари між колами зйомки, знайдені за позами першого проходу, матчаться, фільтруються, і mapper запускається ще раз. Краще з `-NoQuadraticOverlap`. Потрібен Node.js |
| `LOOP_REF` | `-LoopRef` | `short` | еталон фільтра пар петлі: `short` = орієнтації з ланцюжка сусідніх пар (на довгих відео дрейфує на 30–40° і відкидає справжні пари); `firstpass` = пози першого проходу mapper (зберігаються в прогоні як `sparse_firstpass`) |
| `ALIGN_UP` | `-NoAlignUp` | `1` | повернути модель «верхом» на +Y за орієнтацією кадрів (`model_orientation_aligner` + поворот); лише поворот, розміри не змінюються |

### OpenMVS — `openmvs` / `4_run_openmvs.sh`

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `OPENMVS_IMAGE` | `-OpenMvsImage` | `openmvs:cuda` (`openmvs:stable` з `-Cpu`) | CUDA-збірка рахує DensifyPointCloud на GPU; `openmvs:stable` — лише CPU |
| `MASK_PATH` | `-MaskPath` | — | тека з масками об'єкта `<кадр>.mask.png` (255 = об'єкт) для DensifyPointCloud, напр. `workspace\masks`; фон (земля) не потрапляє в хмару |
| `DENSE_RES_LEVEL` | `-DenseResLevel` | `1` | DensifyPointCloud `--resolution-level`. Для 4K ставте `2`: на `1` фільтрація карт глибини не вміщається в 11 ГБ RAM |
| `REFINE_RES_LEVEL` | `-RefineResLevel` | `2` | RefineMesh `--resolution-level`. Для 4K `3` (та сама робоча роздільність, що 1/2 на 1080p) |
| `MAX_FACE_AREA` | `-MaxFaceArea` | `64` | RefineMesh `--max-face-area` |
| `SKIP_REFINE` | `-SkipRefine` | `0` | пропустити RefineMesh |
| `OPENMVS_FROM` | `-OpenMvsFrom` | `scene` | `mesh` = почати з ReconstructMesh на готовому `scene_dense.mvs` (без повторного Densify) |
| `MESH_MIN_POINT_DIST` | `-MeshMinPointDist` | `2.5` | ReconstructMesh `--min-point-distance` (px); більше = менше точок і RAM |
| `MESH_FREE_SPACE` | `-MeshFreeSpace` | `0` | ReconstructMesh `--free-space-support`: слабко представлені поверхні (глянцевий дах) не «провалюються»; більше RAM |
| `MESH_CLEANUP` | `-NoMeshCleanup` | `1` | лишати лише найбільшу компоненту mesh (прибирає «літаючі» фрагменти фону); `0` = базова лінія для A/B |
| `CLEAN_MIN_RATIO` | `-CleanMinRatio` | `1.0` | лишати ще й компоненти з ≥ ratio × граней найбільшої (напр. `0.2`) |

### Спільні (COLMAP і OpenMVS)

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `SAVE_RUN` | `-NoSaveRun` | `1` | копіювати результат кроку в `workspace/runs/` (див. «Архів прогонів») |
| `RUN_TAG` | `-RunTag` | — | мітка в назві папки прогону, напр. назва об'єкта (`kuga`, `truck`) |
| `PROJECT_DIR` | `-ProjectDir` | порожньо | тека з даними, якщо вона окремо від коду (усі кроки) |

### UI масок і вʼювер — `masks` / `viewer`

Обидва — застосунки в браузері (React + Mantine, українська за замовчуванням, перемикач UA / EN).
Перед запуском скрипт сам збирає `<app>/public/dist/bundle.js` (`npm install` + `npm run build`),
якщо збірки немає або вихідні файли новіші. Зупинка: Ctrl+C.

| bash (змінна) | PowerShell | За замовч. | Опис |
|---|---|---|---|
| `MASK_IMAGE` | `-MaskImage` | `ultralytics/ultralytics:latest` | образ сервера масок (SAM 2, GPU) |
| `MASK_PORT` | `-MaskPort` | `8765` | UI масок: http://localhost:8765. Чернетка: `workspace/masks_ui`; «Зберегти» пише в `MASK_PATH` (`workspace/masks`) |
| `VIEWER_IMAGE` | `-ViewerImage` | `nginx:alpine` | образ вебсервера вʼювера |
| `VIEWER_PORT` | `-ViewerPort` | `8080` | вʼювер: http://localhost:8080 |

### Маски SAM 2 — `scripts/masks/sam2_video_masks.py` (у контейнері `ultralytics/ultralytics`)

| Аргумент | За замовч. | Опис |
|---|---|---|
| `--images` | — | кадри: `/data/workspace/dense/images` (undistorted, після COLMAP) |
| `--out` | — | тека масок, напр. `/data/workspace/masks` (далі `-MaskPath workspace\masks`) |
| `--points` | — | `"x,y,мітка;…"` у пікселях кадру-підказки: `1` = об'єкт, `0` = фон |
| `--frame` | `0` | індекс кадру-підказки |
| `--model` | `sam2.1_b.pt` | ваги SAM 2 (качаються в робочу теку контейнера, `-w /data/workspace/models`) |
| `--imgsz` | `1024` | роздільність інференсу |
| `--dilate` | `6` | розширення маски, px (щоб не зрізати край об'єкта) |
| `--sheet-every` | `20` | кожен N-й кадр у `_contact_sheet.jpg` |
| `--limit` | `0` | лише перші N кадрів (тест) |

**Правило:** нова поведінка вмикається лише параметром, значення за замовчуванням зберігає попередню.
Тому прогони, зроблені раніше без нового параметра, відтворюються тим самим кодом.

---

## 🧠 Що робить кожен крок

**1. Кадри.** `ffprobe` рахує кадри, коефіцієнт прорідження обирається автоматично
(≤300 → кожен, ≤600 → 3-й, ≤1200 → 5-й, ≤2000 → 8-й, інакше 10-й) або задається `-Factor`.
Параметри нарізки пишуться у `workspace/frames_params.txt` і потрапляють в архів наступного прогону COLMAP.

**2. COLMAP** (`2_run_colmap.sh` / `photogram.ps1 colmap`):

1. `feature_extractor`: модель камери `OPENCV`, одна камера на все відео, SIFT на GPU.
2. `sequential_matcher`: матчинг сусідніх кадрів на GPU. З `-PairFilter` або `-LoopClosure` для кожної
   пари ще зберігається відносна поза (`--TwoViewGeometry.compute_relative_pose 1`).
3. **[2b] фільтр далеких пар** (`-PairFilter`): орієнтації кадрів усереднюються лише за сусідніми парами
   (`colmap rotation_averager`); далека пара, що не узгоджується з ними більш ніж на 30°, видаляється.
   Так прибираються симетричні «двійники» (перед і зад авто з однаковим номером).
4. **mapper**: `incremental` (за замовчуванням) або `global_mapper` (`-Mapper global`).
5. **[3c] замикання петлі** (`-LoopClosure`): за позами першого проходу шукаються кадри з різних кіл,
   зняті з близького місця під схожим кутом (`loop_candidates.js`), вони матчаться (`matches_importer`),
   фільтруються і mapper запускається ще раз. Еталон фільтра задає `-LoopRef`:
   - `short` — ланцюжок сусідніх кадрів. На машині (323 кадри) похибка ланцюжка ~0.6°, двійники 70–177° → працює.
     На довгих відео ланцюжок дрейфує на 30–40°: на Truck відкинуто 468 справжніх пар, на Caterpillar
     відкинуто всі сильні пари між колами, і модель подвоїлась.
   - `firstpass` — пози першого проходу (усі камери розставлені разом, без дрейфу ланцюжка).
     Справжні пари узгоджуються з ними в межах 0.3–5°. Допуск той самий, 30°.
6. **[3b] орієнтація**: «верх» моделі = +Y за орієнтацією кадрів.
7. Обирається **найбільша** модель із `workspace/sparse/*`, `image_undistorter` → `workspace/dense/`
   (виправлені кадри + PINHOLE-модель для OpenMVS).
8. **QA траєкторії** (`scripts/qa/colmap_qa.js`, < 1 с) → консоль і `workspace/qa_colmap.json`:
   частка зареєстрованих кадрів, кількість моделей, стрибки позиції й орієнтації (> 5× медіанного кроку),
   нахил «верху», далекі пари, злиті в спільні 3D-точки (= замикання петлі працює).
   **Будь-яке WARN (стрибок, перевернутий відрізок) = не запускати OpenMVS**, модель буде подвоєна.
9. Збереження прогону в `workspace/runs/`.

> **Зміни CLI після COLMAP 3.8.** `--SiftExtraction.use_gpu/num_threads/max_image_size/gpu_index`
> тепер `--FeatureExtraction.*`, `--SiftMatching.use_gpu/num_threads/gpu_index` тепер `--FeatureMatching.*`.
> Параметри алгоритму SIFT (`--SiftExtraction.max_num_features`, `--SiftMatching.max_ratio` тощо) лишились під старими назвами.
> Скрипти самі визначають, яку схему підтримує образ, тож працюють і зі старими версіями.

**3. (опційно) BIN → TXT**: `workspace/dense/sparse_txt/`.

**4. Маски об'єкта (SAM 2)**, опційно, між COLMAP і OpenMVS. Маски робляться на **undistorted** кадрах
`workspace/dense/images/`, тож OpenMVS приймає їх без перетворень. Оператор задає кілька точок на першому
кадрі (`x,y,1` = об'єкт, `x,y,0` = фон), SAM 2 відстежує об'єкт через усе відео:

```powershell
docker run --rm --gpus all --shm-size=4g -v "${PWD}:/data" -w /data/workspace/models ultralytics/ultralytics:latest `
  python3 /data/scripts/masks/sam2_video_masks.py --images /data/workspace/dense/images --out /data/workspace/masks `
  --points "850,400,1;1400,400,1;200,650,0" --sheet-every 12
```

- Ваги `sam2.1_b.pt` качаються в `workspace/models/` при першому запуску.
- Постобробка: найбільша компонента + dilate 6 px.
- Результат: `<кадр>.mask.png`, `_contact_sheet.jpg` (кожен N-й кадр із контуром маски), `params.txt` (точки, покриття).
- Якщо маска на якихось кадрах < 8% кадру, скрипт попереджає (трекер загубив об'єкт, напр. коли камера підходить
  впритул). Тоді повторний прогін лише на цих кадрах з точками на першому з них, і маски копіюються в основну теку.
- Швидкість на RTX 3080 Ti: ~0.4 с/кадр 1080p, ~1.7–2 с/кадр 4K.

**5. OpenMVS**: `InterfaceCOLMAP` → `DensifyPointCloud` (з `-MaskPath`: `--mask-path … --ignore-mask-label 0`,
бо маски в OpenMVS за замовчуванням вимкнені) → `ReconstructMesh` → очистка mesh (найбільша компонента,
`scripts/lib/mesh_keep_largest.py`) → `RefineMesh` → `TextureMesh` → `workspace/output/model.obj`.
Для A/B у `workspace/mvs/` лишаються `mesh.ply` (сирий) і `mesh_clean.ply`.

Ефект масок на авто: щільних точок −32%, ReconstructMesh у 3 рази швидше і з меншою RAM, земля в модель не потрапляє.

> Не запускайте інших контейнерів у `workspace/`, поки йде OpenMVS: перерваний `docker run` продовжує працювати
> у фоні й може зіпсувати файли поточного прогону (`depthNNNN.dmap`).

---

## 🗄 Архів прогонів (`workspace/runs/`)

Кожен прогін зберігається автоматично (`-NoSaveRun` вимикає):

```text
runs/<yyyymmdd-HHMM>_colmap_<mapper>_<прапорці>_<RunTag>/
  params.txt            # команда, усі параметри COLMAP, git-коміт (+ "uncommitted changes")
  frames_params.txt     # з якого відео і з яким кроком нарізано кадри
  database.db, sparse/, dense/sparse/, sparse_firstpass/ (з -LoopRef firstpass)
  qa_colmap.json, pair_filter.json, loop_pairs.txt
  openmvs/              # OpenMVS на цьому прогоні COLMAP (повтор: openmvs_HHMM/)
    params.txt          # параметри OpenMVS + коміт
    masks_params.txt    # як робились маски (точки SAM 2, покриття)
    output/model.obj …, mesh_clean.ply, *.log
```

Прапорці в назві: `noquad`, `pf`, `loop`, `lrfp` (= `-LoopRef firstpass`), `inl<N>`, `noup`.
Будь-який прогін відтворюється через `git checkout <коміт з params.txt>` і ту саму команду.
COLMAP не детермінований (RANSAC, GPU), тож повтор дає близький, а не ідентичний результат.
Розмір: ~0.6 ГБ на COLMAP, ~0.3 ГБ на OpenMVS.

---

## 📏 Точність проти лазерного скану (Tanks and Temples)

Для тренувального набору Tanks and Temples (Truck, Caterpillar, Barn, …) є публічні лазерні скани.
Покладіть `<Сцена>.ply` і `<Сцена>.json` (зона обрізки) у `workspace/gt/<сцена>/`.

```powershell
# еталонні габарити: обрізка зоною бенчмарку, площина землі (RANSAC), мінімальний орієнтований бокс
node --max-old-space-size=8000 scripts\qa\gt_dims.js workspace\gt\truck\Truck.ply workspace\gt\truck\Truck.json

# модель проти скану: ICP з масштабом -> справжній масштаб одиниці моделі, відхилення поверхні,
# precision / recall / F-score при tau, габарити зіставленої моделі тим самим методом
docker run --rm -v "${PWD}:/data" -w /data/workspace ultralytics/ultralytics:latest sh -c `
  "apt-get -qq update; apt-get -qq install -y libegl1 libgl1 libgomp1 libusb-1.0-0 libx11-6; pip install -q open3d; `
   python3 /data/scripts/qa/gt_compare.py --model output/model.obj --gt gt/truck/Truck.ply --crop gt/truck/Truck.json --out gt/truck/compare.json"
```

`gt_compare.py` відділяє похибку геометрії від похибки калібрування масштабу: справжній масштаб
(м на одиницю моделі) дозволяє перевірити калібрування оператора у вʼювері.
Fitness ICP ~0.3 замість ~0.9 означає, що модель не схожа на скан (напр. подвоєна): порівнювати габарити не можна.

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

```powershell
.\photogram.ps1 viewer      # http://localhost:8080 (bash: scripts/run_viewer.sh); збирає вʼювер, якщо треба
```

Розробка з гарячим перезавантаженням: `cd viewer; npm install; npm start` → http://localhost:3000.
Тексти інтерфейсу: `viewer/src/i18n/translations.json` (ua, en), керування: `npm run i18n -- list | get | set | rm | rename | check`
(так само, як у `masker/`). У вʼювері відкриваєте `workspace/output/model.obj`
(з `.mtl` і текстурою). Модель автоматично стає «на землю» (якщо знайдено опорну площину).

### Порядок вимірювання габаритів

1. **Очистка** (меню Crop): *Cut Ground…* — відсікти землю повзунком із живим прев'ю;
   *Select & Delete…* — клік по фрагменту або рамка, Delete. З масками SAM 2 зазвичай не потрібно.
2. **Калібрування масштабу** (меню Measure → *Calibrate by Rectangle…*), за прямокутником відомого розміру
   (номерний знак, аркуш A4, маркер):
   - пресети: UA 520×112, EU 520×110, **US 305×152**, A4 297×210, свій розмір;
     перевірте рядок **Reference used**: саме з ним рахується масштаб;
   - **By edges** (за замовчуванням): по 2–3 кліки на прямій частині **кожної** сторони, подалі від кутів
     і пошкоджених місць. Програма вписує прямокутник, кути = перетини прямих. Закруглені й побиті кути не впливають.
     Точки розфарбовуються за стороною, до якої їх віднесено;
   - **By corners**: 4 кліки в кути. На заокруглених кутах дає систематичну похибку (+2.8% у синтетичному тесті,
     +5% на реальному номері);
   - панель показує сторони в мм, розкид кліків, розбіжність масштабу за довгою і короткою сторонами
     та **невизначеність масштабу ±%** (good ≤ 0.5%, fair ≤ 1.5%, інакше poor).
   *Calibrate (2 points)* лишився як старий спосіб (повторюваність ±1–2%).
3. **Measure Box**: стартує як **мінімальний орієнтований бокс** навколо моделі (min-area прямокутник у площині
   землі + висота). Розміри: Length / Width / Height.
4. **Fine Align…**: панель із повзунками Pitch / Roll / Yaw (±20°, крок 0.1°) і кнопками виду; вирівняйте модель
   так, щоб низ коліс лежав на нижній грані бокса. Без вирівнювання нахил у кілька градусів завищує висоту на 5–10%.
5. **View along box** Top / Side / Front: майже ортогональний вид уздовж осі бокса, щоб бачити дотик граней;
   Persp повертає звичайну камеру.
6. *Show / Hide Gizmo* (за замовчуванням прихований) — ручка переміщення бокса; *Move / Rotate / Scale Box* для ручної корекції.

Осі (Axes) за замовчуванням приховані. Меню Edit (Undo/Redo) вимкнене: історія поки покриває не всі дії.

**Застереження.** Тонкі виступні деталі (дзеркала, антени, леєри) реконструюються нестабільно, іноді з одного боку
зникають. Габарит із ними може «гуляти» на десятки мм, тому міряйте їх окремо або позначайте як ненадійні.
