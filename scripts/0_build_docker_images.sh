#!/bin/bash
set -euo pipefail

# Підготовка Docker-образів:
#   * COLMAP  — офіційний образ з CUDA (pull, не збираємо)
#   * OpenMVS — збираємо з docker/Dockerfile.openmvs (з CUDA; USE_GPU=0 -> лише CPU)
#   * перевірка, що GPU видно в контейнері

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

banner "Docker images for pipeline"

echo "[*] Pulling $COLMAP_IMAGE ..."
docker pull "$COLMAP_IMAGE"

echo "[*] Building $OPENMVS_IMAGE ..."
OPENMVS_BUILD_ARGS=()
if [ "$USE_GPU" != "1" ]; then
    OPENMVS_BUILD_ARGS=(--build-arg BASE_IMAGE=ubuntu:22.04 --build-arg USE_CUDA=OFF)
fi
docker build -f "$DOCKER_REPO_ROOT/docker/Dockerfile.openmvs" "${OPENMVS_BUILD_ARGS[@]}" -t "$OPENMVS_IMAGE" "$DOCKER_REPO_ROOT"

if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "[*] ffmpeg not found on host, pulling $FFMPEG_IMAGE ..."
    docker pull "$FFMPEG_IMAGE"
fi

if [ "$USE_GPU" = "1" ]; then
    echo "[*] GPU check:"
    docker run --rm "${DOCKER_GPU_ARGS[@]}" "$COLMAP_IMAGE" nvidia-smi -L \
        || echo "[!] GPU is not visible in Docker. Use USE_GPU=0 or fix Docker Desktop GPU support."
fi

echo ""
echo "Ready. Run:  bash scripts/run_all.sh input/video/your_video.mp4"
