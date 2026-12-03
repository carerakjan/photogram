#!/bin/bash
set -euo pipefail

############################################################
#  COLMAP SPARSE + UNDISTORT (Docker, офіційний образ colmap/colmap)
#
#  input/images/  ->  workspace/database.db
#                 ->  workspace/sparse/<N>/        (усі моделі від mapper)
#                 ->  workspace/dense/             (найбільша модель після
#                                                   андисторсії: images/ + sparse/,
#                                                   це вхід для OpenMVS)
#
#  Параметри (змінні оточення):
#    USE_GPU=1|0            GPU для SIFT, матчингу та bundle adjustment
#    CAMERA_MODEL=OPENCV    модель камери (OPENCV / SIMPLE_RADIAL / PINHOLE ...)
#    SINGLE_CAMERA=1        усі кадри з однієї камери (відео)
#    MAX_IMAGE_SIZE=4096    максимальна сторона кадру для SIFT
#    SEQ_OVERLAP=15         скільки сусідніх кадрів матчити
#    QUADRATIC_OVERLAP=1    ще й кадри з розривом 16, 32, 64...; 0 = лише сусіди.
#                           Симетричні об'єкти (перед/зад авто з однаковим номером)
#                           дають хибні пари, і частина траєкторії «перевертається»
#    TWO_VIEW_MIN_INLIERS=15  мінімум інлаєрів, щоб пара кадрів вважалась справжньою.
#                           На авто 100 відсіяв і слабкі справжні пари: модель розпалась
#                           на 3 частини. Підбирати під об'єкт не варто
#    MIN_NUM_MATCHES=15     мінімум матчів для пари в mapper
#    MAPPER=incremental     incremental (класичний) | global (GLOMAP-підхід: усі пози
#                           разом через усереднення поворотів; краще зводить кола зйомки)
#    PAIR_FILTER=0          1 = перевірити далекі пари (розрив > SEQ_OVERLAP) проти орієнтацій,
#                           усереднених лише за сусідніми кадрами; хибні (симетрія) видаляються
#                           до mapper. Потрібен Node.js. PAIR_FILTER_MAX_DEG=30 - допуск
#    LOOP_CLOSURE=0         1 = другий прохід: пари між колами зйомки, знайдені за позами
#                           першого проходу, матчаться, фільтруються (як PAIR_FILTER), і
#                           mapper запускається ще раз. Краще з QUADRATIC_OVERLAP=0
#    LOOP_REF=short         еталон фільтра пар петлі: short = орієнтації з ланцюжка сусідніх пар
#                           (стара поведінка; на довгих відео дрейфує на 30-40 град), firstpass =
#                           пози першого проходу mapper (зберігаються в sparse_firstpass/)
#    ALIGN_UP=1            повернути модель так, щоб «верх» (за орієнтацією кадрів)
#                           був +Y; лише поворот, на розміри не впливає. 0 = як є
############################################################

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

CAMERA_MODEL="${CAMERA_MODEL:-OPENCV}"
SINGLE_CAMERA="${SINGLE_CAMERA:-1}"
MAX_IMAGE_SIZE="${MAX_IMAGE_SIZE:-4096}"
SEQ_OVERLAP="${SEQ_OVERLAP:-15}"
ALIGN_UP="${ALIGN_UP:-1}"
MAPPER="${MAPPER:-incremental}"
PAIR_FILTER="${PAIR_FILTER:-0}"
PAIR_FILTER_MAX_DEG="${PAIR_FILTER_MAX_DEG:-30}"
LOOP_CLOSURE="${LOOP_CLOSURE:-0}"
LOOP_REF="${LOOP_REF:-short}"   # еталон фільтра пар петлі: short (ланцюжок сусідів) | firstpass (пози першого проходу)
case "$LOOP_REF" in short|firstpass) ;; *) echo "[!] LOOP_REF must be short or firstpass"; exit 1 ;; esac
REL_POSE=0
if [ "$PAIR_FILTER" = "1" ] || [ "$LOOP_CLOSURE" = "1" ]; then REL_POSE=1; fi
case "$MAPPER" in
    incremental|global) ;;
    *) echo "[!] Unknown MAPPER=$MAPPER (use incremental or global)"; exit 1 ;;
esac
QUADRATIC_OVERLAP="${QUADRATIC_OVERLAP:-1}"
TWO_VIEW_MIN_INLIERS="${TWO_VIEW_MIN_INLIERS:-15}"
MIN_NUM_MATCHES="${MIN_NUM_MATCHES:-15}"
NUM_THREADS="${NUM_THREADS:--1}"

WS="$PROJECT_ROOT/workspace"
IMG="$PROJECT_ROOT/input/images"

banner "COLMAP SPARSE (Docker, $COLMAP_IMAGE)"
echo "[*] Project root: $PROJECT_ROOT"
echo "[*] Host:         $HOST_OS"
echo "[*] GPU:          $([ "$USE_GPU" = "1" ] && echo "on (--gpus $DOCKER_GPUS)" || echo off)"
echo "[*] Camera model: $CAMERA_MODEL"
echo ""
warn_if_slow_mount

if ! ls "$IMG"/*.jpg >/dev/null 2>&1; then
    echo "[!] No frames in $IMG. Run scripts/1_extract_frames.sh first."
    exit 1
fi

colmap_run() {
    docker_run "${DOCKER_GPU_ARGS[@]}" "$COLMAP_IMAGE" colmap "$@"
}

############################################################
# 0. Визначаємо, які прапорці підтримує ця версія COLMAP.
#    До 3.12: --SiftExtraction.use_gpu / --SiftMatching.use_gpu
#    3.12+ та 4.x: --FeatureExtraction.use_gpu / --FeatureMatching.use_gpu
############################################################
EXTRACT_HELP="$(docker run --rm "$COLMAP_IMAGE" colmap feature_extractor -h 2>&1 || true)"
MAPPER_HELP="$(docker run --rm "$COLMAP_IMAGE" colmap mapper -h 2>&1 || true)"

if grep -q -- "--FeatureExtraction.use_gpu" <<<"$EXTRACT_HELP"; then
    FE="FeatureExtraction"; FM="FeatureMatching"
    echo "[*] COLMAP CLI: new option names (FeatureExtraction.* / FeatureMatching.*)"
else
    FE="SiftExtraction"; FM="SiftMatching"
    echo "[*] COLMAP CLI: legacy option names (SiftExtraction.* / SiftMatching.*)"
fi

BA_GPU_ARGS=()
if [ "$USE_GPU" = "1" ] && grep -q -- "--Mapper.ba_use_gpu" <<<"$MAPPER_HELP"; then
    BA_GPU_ARGS=(--Mapper.ba_use_gpu 1 --Mapper.ba_gpu_index "$GPU_INDEX")
fi

if [ "$USE_GPU" = "1" ]; then
    echo "[*] Checking GPU inside container..."
    if ! docker run --rm "${DOCKER_GPU_ARGS[@]}" "$COLMAP_IMAGE" nvidia-smi -L; then
        echo "[!] GPU is not visible in Docker. Check Docker Desktop + NVIDIA driver,"
        echo "    or run on CPU: USE_GPU=0 bash scripts/2_run_colmap.sh"
        exit 1
    fi
fi

banner "Cleaning previous COLMAP results"
rm -rf "$WS/database.db" "$WS/database.db-shm" "$WS/database.db-wal" "$WS/sparse" "$WS/sparse_up" "$WS/dense" "$WS/pair_filter" "$WS/pair_filter.json" "$WS/qa_colmap.json" "$WS/loop_pairs.txt" "$WS/last_run.txt" "$WS/sparse_firstpass"
mkdir -p "$WS/sparse"

############################################################
# 1. FEATURE EXTRACTION
############################################################
banner "[1/4] feature_extractor"
colmap_run feature_extractor \
    --database_path /data/workspace/database.db \
    --image_path /data/input/images \
    --ImageReader.camera_model "$CAMERA_MODEL" \
    --ImageReader.single_camera "$SINGLE_CAMERA" \
    --$FE.use_gpu "$USE_GPU" \
    --$FE.gpu_index "$GPU_INDEX" \
    --$FE.max_image_size "$MAX_IMAGE_SIZE" \
    --$FE.num_threads "$NUM_THREADS"

############################################################
# 2. SEQUENTIAL MATCHING (кадри з відео)
############################################################
banner "[2/4] sequential_matcher"
colmap_run sequential_matcher \
    --database_path /data/workspace/database.db \
    --SequentialMatching.overlap "$SEQ_OVERLAP" \
    --SequentialMatching.quadratic_overlap "$QUADRATIC_OVERLAP" \
    --TwoViewGeometry.min_num_inliers "$TWO_VIEW_MIN_INLIERS" \
    --TwoViewGeometry.compute_relative_pose "$REL_POSE" \
    --$FM.use_gpu "$USE_GPU" \
    --$FM.gpu_index "$GPU_INDEX" \
    --$FM.num_threads "$NUM_THREADS"

############################################################
# Функції, що можуть запускатись двічі (другий прохід із замиканням петлі)
############################################################

# Фільтр далеких пар: орієнтації кадрів з сусідніх пар (rotation_averager),
# далека пара має з ними узгоджуватись (інакше це «двійник»: перед/зад, симетрія)
run_pair_filter() {  # $1 (необов'язково) = модель-еталон замість rotation_averager
    if ! command -v node >/dev/null 2>&1; then
        echo "[!] Node.js not found: pair filter skipped"
        return 0
    fi
    if [ -n "${1:-}" ]; then
        echo "[*] Pair filter reference: $1"
        node --no-warnings "$PROJECT_ROOT/scripts/qa/pair_filter.js" apply \
            "$WS/database.db" "$1" "$SEQ_OVERLAP" "$PAIR_FILTER_MAX_DEG"
        return 0
    fi
    local PF="$WS/pair_filter"
    mkdir -p "$PF/rot"
    node --no-warnings "$PROJECT_ROOT/scripts/qa/pair_filter.js" strip \
        "$WS/database.db" "$PF/short.db" "$SEQ_OVERLAP"
    colmap_run rotation_averager --database_path /data/workspace/pair_filter/short.db \
        --output_path /data/workspace/pair_filter/rot
    node --no-warnings "$PROJECT_ROOT/scripts/qa/pair_filter.js" apply \
        "$WS/database.db" "$PF/rot" "$SEQ_OVERLAP" "$PAIR_FILTER_MAX_DEG"
    rm -rf "$PF"
}

run_mapper() {
    rm -rf "$WS/sparse"
    mkdir -p "$WS/sparse"
    if [ "$MAPPER" = "global" ]; then
        banner "$1 global_mapper"
        colmap_run global_mapper \
            --database_path /data/workspace/database.db \
            --image_path /data/input/images \
            --output_path /data/workspace/sparse \
            --GlobalMapper.num_threads "$NUM_THREADS" \
            --GlobalMapper.min_num_matches "$MIN_NUM_MATCHES" \
            --GlobalMapper.gp_use_gpu "$USE_GPU" \
            --GlobalMapper.ba_ceres_use_gpu "$USE_GPU"
    else
        banner "$1 mapper"
        colmap_run mapper \
            --database_path /data/workspace/database.db \
            --image_path /data/input/images \
            --output_path /data/workspace/sparse \
            --Mapper.num_threads "$NUM_THREADS" \
            --Mapper.min_num_matches "$MIN_NUM_MATCHES" \
            "${BA_GPU_ARGS[@]}"
    fi
}

# Найбільша модель (за кількістю зареєстрованих кадрів; images.bin росте
# лінійно з їх кількістю, тож беремо найбільший файл) -> $best
pick_best_model() {
    best=""
    local best_size=-1 d size name
    for d in "$WS"/sparse/*/; do
        [ -f "$d/images.bin" ] || continue
        size=$(wc -c < "$d/images.bin")
        name=$(basename "$d")
        echo "[*] Model $name: images.bin = $size bytes"
        if [ "$size" -gt "$best_size" ]; then
            best_size=$size
            best=$name
        fi
    done
    if [ -z "$best" ]; then
        echo "[!] COLMAP did not produce any sparse model."
        echo "    Try more overlap between frames, or SEQ_OVERLAP=30, or MIN_NUM_MATCHES=8."
        exit 1
    fi
}

if [ "$PAIR_FILTER" = "1" ]; then
    banner "[2b] Long-range pair filter"
    run_pair_filter
fi

############################################################
# 3. MAPPER
############################################################
run_mapper "[3/4]"
pick_best_model

############################################################
# 3c. Замикання петлі за позами першого проходу: кадри з різних кіл, зняті з
#     близького місця під схожим кутом -> матчинг -> фільтр поворотів -> mapper ще раз
############################################################
if [ "$LOOP_CLOSURE" = "1" ]; then
    if command -v node >/dev/null 2>&1; then
        banner "[3c] Loop closure: candidates from first-pass poses"
        node --no-warnings "$PROJECT_ROOT/scripts/qa/loop_candidates.js" \
            "$WS/sparse/$best" "$WS/loop_pairs.txt" "$SEQ_OVERLAP"
        if [ -s "$WS/loop_pairs.txt" ]; then
            colmap_run matches_importer \
                --database_path /data/workspace/database.db \
                --match_list_path /data/workspace/loop_pairs.txt \
                --match_type pairs \
                --TwoViewGeometry.min_num_inliers "$TWO_VIEW_MIN_INLIERS" \
                --TwoViewGeometry.compute_relative_pose 1 \
                --$FM.use_gpu "$USE_GPU" \
                --$FM.gpu_index "$GPU_INDEX" \
                --$FM.num_threads "$NUM_THREADS"
            if [ "$LOOP_REF" = "firstpass" ]; then
                # перший прохід = еталон (mapper очистить sparse/), зберігається з прогоном
                rm -rf "$WS/sparse_firstpass"
                cp -r "$WS/sparse/$best" "$WS/sparse_firstpass"
                run_pair_filter "$WS/sparse_firstpass"
            else
                run_pair_filter
            fi
            run_mapper "[3c] second pass:"
            pick_best_model
        else
            echo "[i] No loop candidates (orbits do not overlap); keeping the first pass."
        fi
    else
        echo "[!] Node.js not found: loop closure skipped"
    fi
fi
echo "[✓] Using sparse model: workspace/sparse/$best"

############################################################
# 3b. Орієнтація: «верх» = +Y
#     model_orientation_aligner (IMAGE-ORIENTATION) оцінює вертикаль за тим, як
#     тримали камеру, і кладе її на вісь Y COLMAP (Y вниз). Далі поворот на 180°
#     навколо X (файл: scale qw qx qy qz tx ty tz), щоб у вʼювері (Y вгору) модель
#     стояла правильно для будь-якого об'єкта, з землею чи без (вода).
############################################################
UNDIST_INPUT="/data/workspace/sparse/$best"
if [ "$ALIGN_UP" = "1" ]; then
    banner "[3b] Align model up (+Y) by camera orientation"
    mkdir -p "$WS/sparse_up/aligned" "$WS/sparse_up/model"
    if docker_run "$COLMAP_IMAGE" bash -c "set -e
        colmap model_orientation_aligner --image_path /data/input/images \
            --input_path /data/workspace/sparse/$best --output_path /data/workspace/sparse_up/aligned \
            --method IMAGE-ORIENTATION
        echo '1 0 1 0 0 0 0 0' > /tmp/flip_x.txt
        colmap model_transformer --input_path /data/workspace/sparse_up/aligned \
            --output_path /data/workspace/sparse_up/model --transform_path /tmp/flip_x.txt"; then
        UNDIST_INPUT="/data/workspace/sparse_up/model"
    else
        echo "[!] Orientation alignment failed; continuing with the original orientation."
    fi
fi

############################################################
# 4. UNDISTORT -> workspace/dense (вхід для OpenMVS)
############################################################
banner "[4/4] image_undistorter"
colmap_run image_undistorter \
    --image_path /data/input/images \
    --input_path "$UNDIST_INPUT" \
    --output_path /data/workspace/dense \
    --output_type COLMAP

# Короткий звіт про модель
docker_run "$COLMAP_IMAGE" colmap model_analyzer --path /data/workspace/dense/sparse || true

# QA траєкторії (стрибки, перевороти, «верх», замикання петлі) -> workspace/qa_colmap.json
if command -v node >/dev/null 2>&1; then
    node --no-warnings "$PROJECT_ROOT/scripts/qa/colmap_qa.js" "$WS" "$SEQ_OVERLAP" || true
else
    echo "[i] Node.js not found: trajectory QA skipped (scripts/qa/colmap_qa.js)"
fi

save_colmap_run

echo ""
banner "✅ COLMAP COMPLETE"
echo "  Sparse models:     workspace/sparse/"
echo "  Undistorted model: workspace/dense/  (images/ + sparse/)"
