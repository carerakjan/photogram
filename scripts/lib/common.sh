#!/bin/bash
# Спільні налаштування для всіх скриптів пайплайна.
# Підключається через:  source "$SCRIPT_DIR/lib/common.sh"
#
# Усі параметри можна перевизначити змінними оточення, наприклад:
#   USE_GPU=0 bash scripts/2_run_colmap.sh
#   COLMAP_IMAGE=colmap/colmap:20261109.9263 bash scripts/run_all.sh input/video/boat.mp4

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[1]:-${BASH_SOURCE[0]}}" )" && pwd )"
REPO_ROOT="$( cd "$SCRIPT_DIR/.." && pwd )"

# Корінь проєкту визначається з розташування скриптів, тож запускати можна з будь-якої теки.
# PROJECT_DIR (необовʼязково, за замовчуванням порожня): тека з даними
# (input/, workspace/), якщо вона лежить окремо від коду.
if [ -n "${PROJECT_DIR:-}" ]; then
    mkdir -p "$PROJECT_DIR"
    PROJECT_ROOT="$( cd "$PROJECT_DIR" && pwd )"
else
    PROJECT_ROOT="$REPO_ROOT"
fi

# ---- Docker-образи ----
COLMAP_IMAGE="${COLMAP_IMAGE:-colmap/colmap:latest}"
FFMPEG_IMAGE="${FFMPEG_IMAGE:-jrottenberg/ffmpeg:9.1-ubuntu2404}"

# ---- GPU ----
# USE_GPU=1  -> контейнер COLMAP запускається з --gpus, SIFT/матчинг/BA на CUDA
# USE_GPU=0  -> усе на CPU (наприклад, для машини без NVIDIA)
USE_GPU="${USE_GPU:-1}"
GPU_INDEX="${GPU_INDEX:--1}"     # -1 = усі доступні GPU (як у COLMAP)
DOCKER_GPUS="${DOCKER_GPUS:-all}"

# OpenMVS: openmvs:cuda (DensifyPointCloud на GPU) або openmvs:stable (лише CPU)
if [ "$USE_GPU" = "1" ]; then
    OPENMVS_IMAGE="${OPENMVS_IMAGE:-openmvs:cuda}"
else
    OPENMVS_IMAGE="${OPENMVS_IMAGE:-openmvs:stable}"
fi

# ---- Хост ----
HOST_OS="linux"
case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) HOST_OS="windows-msys" ;;
esac
if [ "$HOST_OS" = "linux" ] && grep -qi microsoft /proc/version 2>/dev/null; then
    HOST_OS="wsl"
fi

# Шлях до проєкту у форматі, який зрозуміє Docker.
# У Git Bash (MSYS) потрібен шлях виду C:/..., а не /c/...
if [ "$HOST_OS" = "windows-msys" ]; then
    export MSYS_NO_PATHCONV=1
    DOCKER_PROJECT_ROOT="$(cd "$PROJECT_ROOT" && pwd -W)"
    DOCKER_REPO_ROOT="$(cd "$REPO_ROOT" && pwd -W)"
else
    DOCKER_PROJECT_ROOT="$PROJECT_ROOT"
    DOCKER_REPO_ROOT="$REPO_ROOT"
fi

# На Linux/WSL запускаємо контейнери від імені поточного користувача,
# щоб файли у workspace/ не належали root. У Git Bash id -u не має сенсу.
DOCKER_USER_ARGS=()
if [ "$HOST_OS" != "windows-msys" ]; then
    DOCKER_USER_ARGS=(--user "$(id -u):$(id -g)")
fi

DOCKER_GPU_ARGS=()
if [ "$USE_GPU" = "1" ]; then
    DOCKER_GPU_ARGS=(--gpus "$DOCKER_GPUS")
fi

# docker run з проєктом, змонтованим у /data
docker_run() {
    docker run --rm \
        "${DOCKER_USER_ARGS[@]}" \
        -e HOME=/tmp \
        -v "$DOCKER_PROJECT_ROOT":/data \
        -w /data \
        "$@"
}

warn_if_slow_mount() {
    if [ "$HOST_OS" = "wsl" ]; then
        case "$PROJECT_ROOT" in
            /mnt/[a-z]/*)
                echo "[!] Проєкт лежить на диску Windows ($PROJECT_ROOT)."
                echo "    Docker читає такі файли через 9P, це у рази повільніше."
                echo "    Краще тримати репозиторій у файловій системі WSL, наприклад ~/photogram"
                echo ""
                ;;
        esac
    fi
}

banner() {
    echo "==============================================="
    echo "  $*"
    echo "==============================================="
}

############################################################
# Історія прогонів: результат кожного кроку копіюється в workspace/runs/,
# щоб A/B не залежало від ручного копіювання. SAVE_RUN=0 вимикає,
# RUN_TAG=kuga додає мітку об'єкта в назву.
#   runs/<yyyymmdd-HHMM>_colmap_<прапорці>[_tag]/  sparse, dense/sparse, database.db, QA, params.txt
#   .../openmvs[_HHMM]/                             model.obj/mtl/jpg, mesh_clean.ply, логи, params.txt
# OpenMVS кладеться в папку того прогону COLMAP, з якого зібраний (workspace/last_run.txt).
############################################################
SAVE_RUN="${SAVE_RUN:-1}"
RUN_TAG="${RUN_TAG:-}"

write_run_params() {  # $1 = dest, $2 = step, $3 = file name (default params.txt), $4 = extra line
    local commit dirty=""
    commit="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    if [ -n "$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
        dirty=" (uncommitted changes)"
    fi
    {
        echo "step:     $2"
        echo "date:     $(date '+%Y-%m-%d %H:%M:%S')"
        echo "commit:   $commit$dirty"
        # Лише параметри цього кроку: для openmvs параметри COLMAP лежать у батьківській папці
        [ "$2" = "colmap" ] && echo "colmap:   image=$COLMAP_IMAGE gpu=$USE_GPU camera=${CAMERA_MODEL:-} max_image_size=${MAX_IMAGE_SIZE:-} seq_overlap=${SEQ_OVERLAP:-} quadratic_overlap=${QUADRATIC_OVERLAP:-} two_view_min_inliers=${TWO_VIEW_MIN_INLIERS:-} min_num_matches=${MIN_NUM_MATCHES:-} mapper=${MAPPER:-} pair_filter=${PAIR_FILTER:-} pair_filter_max_deg=${PAIR_FILTER_MAX_DEG:-} loop_closure=${LOOP_CLOSURE:-} loop_ref=${LOOP_REF:-short} align_up=${ALIGN_UP:-}"
        [ "$2" = "frames" ] && echo "${4:-}"
        [ "$2" = "openmvs" ] && echo "openmvs:  image=${OPENMVS_IMAGE:-} from=${OPENMVS_FROM:-} dense_res=${DENSE_RES_LEVEL:-} refine_res=${REFINE_RES_LEVEL:-} max_face_area=${MAX_FACE_AREA:-} skip_refine=${SKIP_REFINE:-} min_point_dist=${MESH_MIN_POINT_DIST:-} free_space=${MESH_FREE_SPACE:-} cleanup=${MESH_CLEANUP:-} clean_min_ratio=${CLEAN_MIN_RATIO:-} mask_path=${MASK_PATH:-}"
        true  # останній [ ] && ... не має повертати 1 під set -e
    } > "$1/${3:-params.txt}"
}

save_colmap_run() {
    [ "$SAVE_RUN" = "1" ] || return 0
    local ws="$PROJECT_ROOT/workspace" tags="colmap_${MAPPER:-incremental}" name dest f
    [ "${QUADRATIC_OVERLAP:-1}" = "0" ] && tags="${tags}_noquad"
    [ "${PAIR_FILTER:-0}" = "1" ] && tags="${tags}_pf"
    [ "${LOOP_CLOSURE:-0}" = "1" ] && tags="${tags}_loop"
    [ "${LOOP_CLOSURE:-0}" = "1" ] && [ "${LOOP_REF:-short}" = "firstpass" ] && tags="${tags}_lrfp"
    [ "${TWO_VIEW_MIN_INLIERS:-15}" != "15" ] && tags="${tags}_inl${TWO_VIEW_MIN_INLIERS}"
    [ "${ALIGN_UP:-1}" = "0" ] && tags="${tags}_noup"
    [ -n "$RUN_TAG" ] && tags="${tags}_$(printf "%s" "$RUN_TAG" | tr -c 'A-Za-z0-9_-' '_')"
    name="$(date '+%Y%m%d-%H%M')_$tags"
    dest="$ws/runs/$name"
    mkdir -p "$dest/dense"
    cp -r "$ws/sparse" "$dest/"
    cp -r "$ws/dense/sparse" "$dest/dense/"
    [ -d "$ws/sparse_firstpass" ] && cp -r "$ws/sparse_firstpass" "$dest/"
    for f in database.db qa_colmap.json pair_filter.json loop_pairs.txt frames_params.txt; do
        [ -f "$ws/$f" ] && cp "$ws/$f" "$dest/"
    done
    write_run_params "$dest" colmap
    echo "$name" > "$ws/last_run.txt"
    echo "[✓] Run saved: workspace/runs/$name"
}

save_openmvs_run() {
    [ "$SAVE_RUN" = "1" ] || return 0
    local ws="$PROJECT_ROOT/workspace" name="" dest
    [ -f "$ws/last_run.txt" ] && name="$(head -n1 "$ws/last_run.txt" | tr -d '\r\n ')"
    if [ -n "$name" ] && [ -d "$ws/runs/$name" ]; then
        dest="$ws/runs/$name/openmvs"
        [ -e "$dest" ] && dest="$ws/runs/$name/openmvs_$(date '+%H%M')"
    else
        dest="$ws/runs/$(date '+%Y%m%d-%H%M')_openmvs${RUN_TAG:+_$(printf "%s" "$RUN_TAG" | tr -c 'A-Za-z0-9_-' '_')}"
    fi
    mkdir -p "$dest"
    cp -r "$ws/output" "$dest/"
    [ -f "$ws/mvs/mesh_clean.ply" ] && cp "$ws/mvs/mesh_clean.ply" "$dest/"
    cp "$ws"/mvs/*.log "$dest/" 2>/dev/null || true
    # як робилися маски (підказки SAM 2, повторні підказки, покриття): пише sam2_video_masks.py
    [ -n "${MASK_PATH:-}" ] && [ -f "$PROJECT_ROOT/$MASK_PATH/params.txt" ] && cp "$PROJECT_ROOT/$MASK_PATH/params.txt" "$dest/masks_params.txt"
    write_run_params "$dest" openmvs
    echo "[✓] Run saved: ${dest#$PROJECT_ROOT/}"
}
