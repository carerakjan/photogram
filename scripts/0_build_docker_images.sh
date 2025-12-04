#!/bin/bash
set -e

###############################################
#  0_build_docker_images.sh
#  Збірка Docker-образів для COLMAP + OpenMVS
###############################################

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DOCKER_DIR="$PROJECT_ROOT/docker"

echo "==========================================="
echo "  🐳 Building Docker Images for Pipeline"
echo "==========================================="
echo "[*] Project root:   $PROJECT_ROOT"
echo "[*] Dockerfiles dir: $DOCKER_DIR"
echo ""

# COLMAP image
echo "[*] Building colmap:cli ..."
docker build -f "$DOCKER_DIR/Dockerfile.colmap" -t colmap:cli "$PROJECT_ROOT"

# OpenMVS image
echo "[*] Building openmvs:stable ..."
docker build -f "$DOCKER_DIR/Dockerfile.openmvs" -t openmvs:stable "$PROJECT_ROOT"

# (Optional) Open3D
if [ -f "$DOCKER_DIR/Dockerfile.open3d" ]; then
  echo "[*] Building open3d:cli ..."
  docker build -f "$DOCKER_DIR/Dockerfile.open3d" -t open3d:cli "$PROJECT_ROOT" || echo '[!] Failed to build open3d:cli (optional)'
fi

# (Optional) Blender
if [ -f "$DOCKER_DIR/Dockerfile.blender" ]; then
  echo "[*] Building blender:cli ..."
  docker build -f "$DOCKER_DIR/Dockerfile.blender" -t blender:cli "$PROJECT_ROOT" || echo '[!] Failed to build blender:cli (optional)'
fi

echo ""
echo "==============================================="
echo "Images ready:"
echo "   • colmap:cli"
echo "   • openmvs:stable"
echo "   • open3d:cli    (optional, if built)"
echo "   • blender:cli   (optional, if built)"
echo ""
echo "Now you can run the pipeline with:"
echo "   bash scripts/run_all.sh input/video/your_video.mp4"
echo ""
