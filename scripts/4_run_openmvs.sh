#!/bin/bash
set -euo pipefail

############################################################
#  OPENMVS: dense -> mesh -> refine -> texture (Docker)
#
#  Вхід:  workspace/dense/  (після scripts/2_run_colmap.sh:
#                            undistorted images/ + sparse/)
#  Вихід: workspace/output/model.obj
#
#  Параметри (змінні оточення):
#    DENSE_RES_LEVEL=1     resolution-level для DensifyPointCloud (0 = повна)
#    REFINE_RES_LEVEL=2    resolution-level для RefineMesh
#    MAX_FACE_AREA=64      max-face-area для RefineMesh
#    SKIP_REFINE=0         1 = пропустити RefineMesh (швидше, менше RAM)
############################################################

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

DENSE_RES_LEVEL="${DENSE_RES_LEVEL:-1}"
REFINE_RES_LEVEL="${REFINE_RES_LEVEL:-2}"
MAX_FACE_AREA="${MAX_FACE_AREA:-64}"
SKIP_REFINE="${SKIP_REFINE:-0}"

BIN="/openmvs_build/bin"
MVS="/data/workspace/mvs"
OUT="/data/workspace/output"

banner "OPENMVS (Docker, $OPENMVS_IMAGE)"
warn_if_slow_mount

if [ ! -d "$PROJECT_ROOT/workspace/dense/sparse" ]; then
    echo "[!] workspace/dense/sparse not found. Run scripts/2_run_colmap.sh first."
    exit 1
fi

rm -rf "$PROJECT_ROOT/workspace/mvs" "$PROJECT_ROOT/workspace/output"
mkdir -p "$PROJECT_ROOT/workspace/mvs" "$PROJECT_ROOT/workspace/output"

MESH_FOR_TEXTURE="$MVS/mesh_refine.mvs"
[ "$SKIP_REFINE" = "1" ] && MESH_FOR_TEXTURE="$MVS/mesh.mvs"

docker_run "$OPENMVS_IMAGE" bash -c "set -e
    echo '[1/5] InterfaceCOLMAP -> scene.mvs'
    $BIN/InterfaceCOLMAP \
        --input-file /data/workspace/dense \
        --image-folder /data/workspace/dense/images \
        --working-folder $MVS \
        --output-file $MVS/scene.mvs

    echo '[2/5] DensifyPointCloud -> scene_dense.mvs'
    $BIN/DensifyPointCloud \
        --input-file $MVS/scene.mvs \
        --output-file $MVS/scene_dense.mvs \
        --working-folder $MVS \
        --resolution-level $DENSE_RES_LEVEL \
        --min-resolution 800 \
        --max-resolution 4000

    echo '[3/5] ReconstructMesh -> mesh.mvs'
    $BIN/ReconstructMesh \
        --input-file $MVS/scene_dense.mvs \
        --output-file $MVS/mesh.mvs \
        --working-folder $MVS \
        --smooth 1

    if [ '$SKIP_REFINE' != '1' ]; then
        echo '[4/5] RefineMesh -> mesh_refine.mvs'
        $BIN/RefineMesh \
            --input-file $MVS/mesh.mvs \
            --output-file $MVS/mesh_refine.mvs \
            --working-folder $MVS \
            --resolution-level $REFINE_RES_LEVEL \
            --max-face-area $MAX_FACE_AREA
    else
        echo '[4/5] RefineMesh skipped'
    fi

    echo '[5/5] TextureMesh -> model.obj'
    $BIN/TextureMesh \
        --input-file $MESH_FOR_TEXTURE \
        --output-file $OUT/model.obj \
        --working-folder $MVS \
        --export-type obj
"

banner "✅ OpenMVS DONE: workspace/output/model.obj"
