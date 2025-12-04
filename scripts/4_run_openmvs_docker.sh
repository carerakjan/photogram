#!/bin/bash
set -e

# 4_run_openmvs_docker.sh
# Працює без DensifyPointCloud (через обмеження старої версії OpenMVS)

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

MVS_DIR="/app/workspace/mvs"
OUT_DIR="/app/workspace/output"
SPARSE_DIR="/app/workspace"
IMAGES_DIR="/images"

BIN="/openmvs_build/bin"

echo "==============================================="
echo "   OPENMVS — RECONSTRUCTION PIPELINE (Docker)"
echo "==============================================="
echo "[*] Project root:   $PROJECT_ROOT"
echo "[*] Sparse:         $PROJECT_ROOT/workspace"
echo "[*] MVS (docker):   $MVS_DIR"
echo "[*] Output:         $OUT_DIR"
echo ""


echo "==============================================="
echo " [FIX] Cleaning workspace before run..."
echo "==============================================="

rm -rf "$PROJECT_ROOT/workspace/mvs"
rm -rf "$PROJECT_ROOT/workspace/output"
mkdir -p "$PROJECT_ROOT/workspace/mvs"
mkdir -p "$PROJECT_ROOT/workspace/output"


docker run --rm \
    --user $(id -u):$(id -g) \
    -v "$PROJECT_ROOT":/app \
    -v "$PROJECT_ROOT/input/images":/images \
    -w /app \
    openmvs:stable bash -c "set -e

        echo '==============================================='
        echo ' [FIX] Cleaning workspace inside container...'
        echo '==============================================='

        rm -rf /app/workspace/input/*
        rm -rf /app/workspace/images/*
        rm -rf /app/workspace/mvs/*
        rm -rf /app/workspace/output/*
        mkdir -p /app/workspace/mvs
        mkdir -p /app/workspace/output

        mkdir -p /app/workspace/images
        cp /images/* /app/workspace/images/

        echo '==============================================='
        echo ' [1] InterfaceCOLMAP → scene.mvs'
        echo '==============================================='

        $BIN/InterfaceCOLMAP \
            --input-file $SPARSE_DIR \
            --image-folder $IMAGES_DIR \
            --working-folder $MVS_DIR \
            --output-file $MVS_DIR/scene.mvs

        echo ''
        echo '==============================================='
        echo ' [2] DensifyPointCloud → scene_dense.mvs'
        echo '==============================================='

        $BIN/DensifyPointCloud \
            --input-file $MVS_DIR/scene.mvs \
            --output-file $MVS_DIR/scene_dense.mvs \
            --working-folder $MVS_DIR \
            --resolution-level 1 \
            --min-resolution 800 \
            --max-resolution 4000


        echo ''
        echo '==============================================='
        echo ' [3] ReconstructMesh → mesh.mvs'
        echo '==============================================='

        $BIN/ReconstructMesh \
            --input-file $MVS_DIR/scene_dense.mvs \
            --output-file $MVS_DIR/mesh.mvs \
            --working-folder $MVS_DIR \
            --smooth 1

        echo ''
        echo '==============================================='
        echo ' [4] RefineMesh → mesh_refine.mvs'
        echo '==============================================='

        $BIN/RefineMesh \
            --input-file $MVS_DIR/mesh.mvs \
            --output-file $MVS_DIR/mesh_refine.mvs \
            --working-folder $MVS_DIR \
            --resolution-level 2 \
            --max-face-area 64

        echo ''
        echo '==============================================='
        echo ' [5] TextureMesh → model.obj'
        echo '==============================================='

        $BIN/TextureMesh \
            --input-file $MVS_DIR/mesh_refine.mvs \
            --output-file $OUT_DIR/model.obj \
            --working-folder $MVS_DIR \
            --export-type obj

        echo ''
        echo '==============================================='
        echo ' [FIX] Setting permissions inside container...'
        echo '==============================================='

        chmod -R a+rwx /app/workspace

        echo ''
        echo '==============================================='
        echo '   ✅ OpenMVS pipeline finished'
        echo '   Output model: /app/workspace/output/model.obj'
        echo '==============================================='
    "


echo "==============================================="
echo " [FIX] Fixing host permissions (best-effort)..."
echo "==============================================="

chmod -R u+rwX "$PROJECT_ROOT/workspace" 2>/dev/null || true


echo "==============================================="
echo "   🎉 DONE"
echo "==============================================="
