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
