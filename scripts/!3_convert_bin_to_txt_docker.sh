#!/bin/bash
set -e

# !3_convert_bin_to_txt_docker.sh
# Опціональна конвертація BIN → TXT у Docker-контейнері COLMAP.

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SPARSE_DIR="$PROJECT_ROOT/workspace/sparse"
TXT_DIR="$SPARSE_DIR/txt"

USER_ID=$(id -u)
GROUP_ID=$(id -g)

echo "[*] Project root: $PROJECT_ROOT"
echo "[*] Sparse directory: $SPARSE_DIR"

if [ ! -d "$SPARSE_DIR" ]; then
    echo "❌ ERROR: sparse model not found. Run COLMAP step first."
    exit 1
fi

mkdir -p "$TXT_DIR"

echo "[*] Converting BIN → TXT (Docker)..."

docker run --rm \
    --user $USER_ID:$GROUP_ID \
    -v "$PROJECT_ROOT":/app \
    colmap:cli \
    colmap model_converter \
        --input_path /app/workspace/sparse \
        --output_path /app/workspace/sparse/txt \
        --output_type TXT

echo "✅ Saved TXT into: $TXT_DIR"
