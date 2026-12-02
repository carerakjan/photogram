#!/bin/bash
set -euo pipefail

############################################################
#  OPENMVS: dense -> mesh -> cleanup -> refine -> texture (Docker)
#
#  Вхід:  workspace/dense/  (після scripts/2_run_colmap.sh:
#                            undistorted images/ + sparse/)
#  Вихід: workspace/output/model.obj
#         workspace/mvs/mesh.ply        - сирий mesh (для A/B)
#         workspace/mvs/mesh_clean.ply  - після очистки
#
#  Параметри (змінні оточення):
#    DENSE_RES_LEVEL=1     resolution-level для DensifyPointCloud (0 = повна)
#    REFINE_RES_LEVEL=2    resolution-level для RefineMesh
#    MAX_FACE_AREA=64      max-face-area для RefineMesh
#    SKIP_REFINE=0         1 = пропустити RefineMesh (швидше, менше RAM)
#    OPENMVS_FROM=scene    mesh = почати з ReconstructMesh на готовому scene_dense.mvs
#                          (без повторного Densify, напр. після падіння через RAM)
#    MESH_MIN_POINT_DIST=2.5  ReconstructMesh --min-point-distance (px); більше = менше точок
#                          і RAM на тетраедризацію (напр. 4-6 для 10+ млн точок)
#    MESH_FREE_SPACE=0     1 = ReconstructMesh --free-space-support: не дає слабко
#                          представленим поверхням (глянцевий дах) «провалюватися»; більше RAM
#    MESH_CLEANUP=1        0 = не прибирати «літаючі» фрагменти (базова лінія)
#    CLEAN_MIN_RATIO=1.0   лишати компоненти з >= ratio * граней найбільшої
#                          (1.0 = лише найбільша; 0.2 = ще й великі відірвані частини)
#    MASK_PATH=            тека (відносно кореня проєкту) з <кадр>.mask.png, 255 = об'єкт,
#                          напр. workspace/masks (scripts/masks/sam2_video_masks.py)
############################################################

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

DENSE_RES_LEVEL="${DENSE_RES_LEVEL:-1}"
REFINE_RES_LEVEL="${REFINE_RES_LEVEL:-2}"
MAX_FACE_AREA="${MAX_FACE_AREA:-64}"
SKIP_REFINE="${SKIP_REFINE:-0}"
MESH_CLEANUP="${MESH_CLEANUP:-1}"
OPENMVS_FROM="${OPENMVS_FROM:-scene}"
MESH_MIN_POINT_DIST="${MESH_MIN_POINT_DIST:-2.5}"
MESH_FREE_SPACE="${MESH_FREE_SPACE:-0}"
CLEAN_MIN_RATIO="${CLEAN_MIN_RATIO:-1.0}"
MASK_PATH="${MASK_PATH:-}"

BIN="/openmvs_build/bin"
MVS="/data/workspace/mvs"
OUT="/data/workspace/output"

banner "OPENMVS (Docker, $OPENMVS_IMAGE)"
warn_if_slow_mount

if [ ! -d "$PROJECT_ROOT/workspace/dense/sparse" ]; then
    echo "[!] workspace/dense/sparse not found. Run scripts/2_run_colmap.sh first."
    exit 1
fi

if [ "$OPENMVS_FROM" = "mesh" ]; then
    if [ ! -f "$PROJECT_ROOT/workspace/mvs/scene_dense.mvs" ]; then
        echo "[!] workspace/mvs/scene_dense.mvs not found. Run without OPENMVS_FROM=mesh."
        exit 1
    fi
    rm -rf "$PROJECT_ROOT/workspace/output"
else
    rm -rf "$PROJECT_ROOT/workspace/mvs" "$PROJECT_ROOT/workspace/output"
fi
mkdir -p "$PROJECT_ROOT/workspace/mvs" "$PROJECT_ROOT/workspace/output"

# Маски об'єкта (напр. SAM 2): пікселі 0 DensifyPointCloud ігнорує, тож фон (земля)
# не потрапляє в щільну хмару. Маски мають відповідати workspace/dense/images.
MASK_ARGS=""
if [ -n "$MASK_PATH" ]; then
    MASK_PATH="${MASK_PATH#/}"; MASK_PATH="${MASK_PATH%/}"
    if [ ! -d "$PROJECT_ROOT/$MASK_PATH" ]; then
        echo "[!] Mask folder not found: $PROJECT_ROOT/$MASK_PATH"
        exit 1
    fi
    echo "[i] Masks: $(ls "$PROJECT_ROOT/$MASK_PATH"/*.mask.png 2>/dev/null | wc -l) in $MASK_PATH for $(ls "$PROJECT_ROOT/workspace/dense/images" | wc -l) images"
    MASK_ARGS="--mask-path /data/$MASK_PATH --ignore-mask-label 0"
fi

# Mesh, який іде далі після ReconstructMesh: очищений або сирий.
MESH_PLY="$MVS/mesh.ply"
[ "$MESH_CLEANUP" = "1" ] && MESH_PLY="$MVS/mesh_clean.ply"

# Скрипти репозиторію монтуємо окремо: PROJECT_DIR може лежати поза репо.
docker_run "${DOCKER_GPU_ARGS[@]}" -v "$DOCKER_REPO_ROOT/scripts:/scripts:ro" "$OPENMVS_IMAGE" bash -c "set -e
  if [ '$OPENMVS_FROM' != 'mesh' ]; then
    echo '[1/6] InterfaceCOLMAP -> scene.mvs'
    $BIN/InterfaceCOLMAP \
        --input-file /data/workspace/dense \
        --image-folder /data/workspace/dense/images \
        --working-folder $MVS \
        --output-file $MVS/scene.mvs

    echo '[2/6] DensifyPointCloud -> scene_dense.mvs'
    $BIN/DensifyPointCloud \
        --input-file $MVS/scene.mvs \
        --output-file $MVS/scene_dense.mvs \
        --working-folder $MVS \
        --resolution-level $DENSE_RES_LEVEL \
        --min-resolution 800 \
        --max-resolution 4000 $MASK_ARGS
  else
    echo '[1-2/6] skipped: reusing scene_dense.mvs'
  fi

    echo '[3/6] ReconstructMesh -> mesh.mvs'
    $BIN/ReconstructMesh \
        --input-file $MVS/scene_dense.mvs \
        --output-file $MVS/mesh.mvs \
        --working-folder $MVS \
        --smooth 1 \
        --min-point-distance $MESH_MIN_POINT_DIST \
        --free-space-support $MESH_FREE_SPACE

    # До RefineMesh: він спрощує mesh (~10x), і після цього зв'язність фрагментів інша.
    if [ '$MESH_CLEANUP' = '1' ]; then
        echo '[4/6] Mesh cleanup (largest component) -> mesh_clean.ply'
        python3 /scripts/lib/mesh_keep_largest.py $MVS/mesh.ply $MVS/mesh_clean.ply $CLEAN_MIN_RATIO
    else
        echo '[4/6] Mesh cleanup skipped'
    fi

    if [ '$SKIP_REFINE' != '1' ]; then
        echo '[5/6] RefineMesh -> mesh_refine.mvs'
        $BIN/RefineMesh \
            --input-file $MVS/mesh.mvs \
            --mesh-file $MESH_PLY \
            --output-file $MVS/mesh_refine.mvs \
            --working-folder $MVS \
            --resolution-level $REFINE_RES_LEVEL \
            --max-face-area $MAX_FACE_AREA
        TEX_IN=$MVS/mesh_refine.mvs
        TEX_MESH=$MVS/mesh_refine.ply
    else
        echo '[5/6] RefineMesh skipped'
        TEX_IN=$MVS/mesh.mvs
        TEX_MESH=$MESH_PLY
    fi

    echo '[6/6] TextureMesh -> model.obj'
    $BIN/TextureMesh \
        --input-file \$TEX_IN \
        --mesh-file \$TEX_MESH \
        --output-file $OUT/model.obj \
        --working-folder $MVS \
        --export-type obj
"

save_openmvs_run
banner "✅ OpenMVS DONE: workspace/output/model.obj"
