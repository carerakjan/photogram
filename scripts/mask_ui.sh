#!/bin/bash
# Mask UI: SAM 2 server (ultralytics container, GPU) + the browser app from masker/.
#   bash scripts/mask_ui.sh            -> http://localhost:8765
# Draft masks: workspace/masks_ui. Save in the UI writes them to MASK_PATH (default workspace/masks),
# the folder OpenMVS reads (MASK_PATH=workspace/masks bash scripts/4_run_openmvs.sh); old masks are
# moved to <folder>_prev_<time>. Dev UI with hot reload: cd masker && npm install && npm start (:3001).
set -euo pipefail
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

MASK_IMAGE="${MASK_IMAGE:-ultralytics/ultralytics:latest}"
MASK_PORT="${MASK_PORT:-8765}"
OUT="${MASK_PATH:-workspace/masks}"
OUT="${OUT#/}"; OUT="${OUT%/}"

[ -d "$PROJECT_ROOT/workspace/dense/images" ] || { echo "[!] workspace/dense/images not found: run 2_run_colmap.sh"; exit 1; }
[ -f "$REPO_ROOT/masker/public/dist/bundle.js" ] || \
    echo "[!] masker/public/dist/bundle.js not built: cd masker && npm install && npm run build (or npm start for :3001)"
mkdir -p "$PROJECT_ROOT/workspace/models" "$PROJECT_ROOT/workspace/masks_ui"

echo "==============================================="
echo "  Mask UI (SAM 2, $MASK_IMAGE) -> http://localhost:$MASK_PORT"
echo "==============================================="
echo "[i] Draft: workspace/masks_ui. Save writes to $OUT. Stop: Ctrl+C (or docker stop photogram-masks)."
docker rm -f photogram-masks >/dev/null 2>&1 || true
TTY=(); [ -t 0 ] && TTY=(-it)
docker run --rm --name photogram-masks "${TTY[@]}" \
    "${DOCKER_USER_ARGS[@]}" -e HOME=/tmp -e YOLO_CONFIG_DIR=/tmp/Ultralytics \
    "${DOCKER_GPU_ARGS[@]}" --shm-size=4g -p "$MASK_PORT":8765 \
    -v "$DOCKER_PROJECT_ROOT":/data -v "$DOCKER_REPO_ROOT":/repo:ro -w /data/workspace/models \
    "$MASK_IMAGE" python3 /repo/scripts/masks/mask_server.py \
    --images /data/workspace/dense/images --work /data/workspace/masks_ui \
    --out "/data/$OUT" --static /repo/masker/public
