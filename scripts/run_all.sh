#!/bin/bash
set -e

# run_all.sh
# Повний пайплайн:
#   VIDEO -> frames -> COLMAP sparse (Docker) -> OpenMVS (Docker) -> model.obj
#
# Використання:
#   bash scripts/run_all.sh input/video/my_video.mp4

VIDEO="$1"

if [ -z "$VIDEO" ]; then
    echo "Usage: run_all.sh <path/to/video>"
    echo "Example:"
    echo "  bash scripts/run_all.sh input/video/movie.mp4"
    exit 1
fi

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

bash "$SCRIPT_DIR/1_extract_frames.sh" "$VIDEO"
bash "$SCRIPT_DIR/2_run_colmap_sparse_docker.sh"
bash "$SCRIPT_DIR/4_run_openmvs_docker.sh"

echo "[🔥 COMPLETE] Пайплайн завершено."
echo "[🔥] Подивись workspace/output/model.obj"
