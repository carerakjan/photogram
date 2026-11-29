#!/bin/bash
set -euo pipefail

# Опціонально: COLMAP BIN -> TXT (cameras.txt, images.txt, points3D.txt)
# для моделі, яку використовує OpenMVS (workspace/dense/sparse).
# Результат: workspace/dense/sparse_txt/

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

if [ ! -d "$PROJECT_ROOT/workspace/dense/sparse" ]; then
    echo "[!] workspace/dense/sparse not found. Run scripts/2_run_colmap.sh first."
    exit 1
fi

mkdir -p "$PROJECT_ROOT/workspace/dense/sparse_txt"
docker_run "$COLMAP_IMAGE" colmap model_converter \
    --input_path /data/workspace/dense/sparse \
    --output_path /data/workspace/dense/sparse_txt \
    --output_type TXT

echo "[✓] Saved TXT into workspace/dense/sparse_txt"
