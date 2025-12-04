#!/bin/bash
set -e

############################################################
#  COLMAP SPARSE RECONSTRUCTION (DOCKER VERSION)
#  Sequential matcher (video optimized)
#  OpenMVS-compatible PINHOLE camera model
############################################################

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

DB="$PROJECT_ROOT/workspace/database.db"
IMG="$PROJECT_ROOT/input/images"
SPARSE="$PROJECT_ROOT/workspace/sparse"

USER_ID=$(id -u)
GROUP_ID=$(id -g)

mkdir -p "$PROJECT_ROOT/workspace" "$SPARSE"

echo "==============================================="
echo "  COLMAP SPARSE (Docker)"
echo "==============================================="
echo "[*] Project root: $PROJECT_ROOT"
echo "[*] Images:       $IMG"
echo "[*] Workspace:    $PROJECT_ROOT/workspace"
echo ""

echo "==============================================="
echo " Cleaning workspace before run..."
echo "==============================================="

rm -rf "$PROJECT_ROOT/workspace/database.db"

############################################################
# 1. FEATURE EXTRACTION
############################################################
docker run --rm \
    --user $USER_ID:$GROUP_ID \
    -v "$PROJECT_ROOT":/app \
    colmap:cli colmap feature_extractor \
        --database_path /app/workspace/database.db \
        --image_path /app/input/images \
        --ImageReader.camera_model PINHOLE \
        --ImageReader.single_camera 1 \
        --SiftExtraction.use_gpu 0 \
        --SiftExtraction.max_image_size 4096 \
        --SiftExtraction.num_threads 8

############################################################
# 2. SEQUENTIAL MATCHING
############################################################
docker run --rm \
    --user $USER_ID:$GROUP_ID \
    -v "$PROJECT_ROOT":/app \
    colmap:cli colmap sequential_matcher \
        --database_path /app/workspace/database.db \
        --SequentialMatching.overlap 15 \
        --SiftMatching.use_gpu 0 \
        --SiftMatching.num_threads 4

############################################################
# 3. MAPPER
############################################################
docker run --rm \
    --user $USER_ID:$GROUP_ID \
    -v "$PROJECT_ROOT":/app \
    colmap:cli colmap mapper \
        --database_path /app/workspace/database.db \
        --image_path /app/input/images \
        --output_path /app/workspace/sparse \
        --Mapper.num_threads 4 \
        --Mapper.min_num_matches 8

############################################################
# SELECT LARGEST MODEL AND FLATTEN STRUCTURE
############################################################

echo "[*] Checking sparse models in: $SPARSE"

models=$(ls -1 "$SPARSE")

if [ -z "$models" ]; then
    echo "[!] No sparse models produced by COLMAP."
    exit 1
fi

# Беремо першу (або найбільшу за потреби — тут спрощено)
largest=$(echo "$models" | head -n1)

if [ -d "$SPARSE/$largest" ]; then
    echo "[*] Using COLMAP sparse model: $largest"
    mv "$SPARSE/$largest"/* "$SPARSE/"
    rm -rf "$SPARSE/$largest"
else
    echo "[*] Single sparse model already flattened in $SPARSE"
fi

echo ""
echo "==============================================="
echo "  ✅ COLMAP SPARSE RECONSTRUCTION COMPLETE"
echo "  Final model directory:"
echo "     $SPARSE"
echo "==============================================="
