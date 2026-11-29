#!/bin/bash
set -euo pipefail

# Повний пайплайн:
#   VIDEO -> frames -> COLMAP (Docker, GPU) -> OpenMVS (Docker) -> model.obj
#
# Використання:
#   bash scripts/run_all.sh input/video/my_video.mp4
#   USE_GPU=0 bash scripts/run_all.sh input/video/my_video.mp4   # без GPU

VIDEO="${1:-}"
if [ -z "$VIDEO" ]; then
    echo "Usage: run_all.sh <path/to/video>"
    echo "  bash scripts/run_all.sh input/video/movie.mp4"
    exit 1
fi

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

bash "$SCRIPT_DIR/1_extract_frames.sh" "$VIDEO"
bash "$SCRIPT_DIR/2_run_colmap.sh"
bash "$SCRIPT_DIR/4_run_openmvs.sh"

echo "[🔥 COMPLETE] Пайплайн завершено: workspace/output/model.obj"
