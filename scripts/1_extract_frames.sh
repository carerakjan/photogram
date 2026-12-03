#!/bin/bash
set -euo pipefail

# 1_extract_frames.sh
# Використання:
#   bash scripts/1_extract_frames.sh input/video/my_video.mp4
#
# Витягує кадри з відео у input/images/, автоматично підбираючи
# коефіцієнт прорідження (FACTOR) за кількістю кадрів.
# FACTOR можна задати вручну:  FACTOR=4 bash scripts/1_extract_frames.sh ...
#
# Якщо ffmpeg немає на хості, використовується Docker-образ $FFMPEG_IMAGE
# (тоді відео має лежати всередині теки проєкту). Примусово: FFMPEG_DOCKER=1

source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

VIDEO="${1:-}"
if [ -z "$VIDEO" ]; then
    echo "Usage: 1_extract_frames.sh <path/to/video>"
    exit 1
fi
VIDEO="${VIDEO//\\//}"   # input\video\a.mp4 -> input/video/a.mp4
if [ ! -f "$VIDEO" ]; then
    echo "[!] Video file not found: $VIDEO"
    exit 1
fi

OUTDIR="$PROJECT_ROOT/input/images"
mkdir -p "$OUTDIR"
echo "[*] Cleaning previous frames in: $OUTDIR"
rm -f "$OUTDIR"/*.jpg

if [ "${FFMPEG_DOCKER:-0}" != "1" ] && command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1; then
    FFPROBE=(ffprobe)
    FFMPEG=(ffmpeg)
    VIDEO_ARG="$VIDEO"
    OUT_ARG="$OUTDIR"
else
    VIDEO_ABS="$(cd "$(dirname "$VIDEO")" && pwd)/$(basename "$VIDEO")"
    case "$VIDEO_ABS" in
        "$PROJECT_ROOT"/*) VIDEO_ARG="/data/${VIDEO_ABS#"$PROJECT_ROOT"/}" ;;
        *) echo "[!] ffmpeg is not installed and the video is outside the project."
           echo "    Put the video into input/video/ or install ffmpeg (sudo apt install ffmpeg)."
           exit 1 ;;
    esac
    echo "[*] ffmpeg not found on host, using Docker image $FFMPEG_IMAGE"
    FFPROBE=(docker_run --entrypoint ffprobe "$FFMPEG_IMAGE")
    FFMPEG=(docker_run --entrypoint ffmpeg "$FFMPEG_IMAGE")
    OUT_ARG="/data/input/images"
fi

echo "[*] Analysing video: $VIDEO"
FRAMES=$("${FFPROBE[@]}" -v error -select_streams v:0 -count_packets \
         -show_entries stream=nb_read_packets -of csv=p=0 "$VIDEO_ARG" | tr -dc '0-9' || true)
FRAMES="${FRAMES:-0}"
echo "[*] Total frames: $FRAMES"

if [ -z "${FACTOR:-}" ]; then
    if   [ "$FRAMES" -gt 0 ] && [ "$FRAMES" -le 300 ]; then FACTOR=1
    elif [ "$FRAMES" -le 600 ];  then FACTOR=3
    elif [ "$FRAMES" -le 1200 ]; then FACTOR=5
    elif [ "$FRAMES" -le 2000 ]; then FACTOR=8
    else FACTOR=10
    fi
fi

echo "[*] Taking every $FACTOR-th frame -> $OUTDIR"
"${FFMPEG[@]}" -hide_banner -loglevel error -i "$VIDEO_ARG" \
    -vf "select='not(mod(n\\,$FACTOR))'" -fps_mode vfr -q:v 2 \
    "$OUT_ARG/frame_%05d.jpg"

RESULT=$(find "$OUTDIR" -maxdepth 1 -name '*.jpg' | wc -l)
echo "[✓] Extracted frames: $RESULT"

# Параметри нарізки -> workspace/frames_params.txt; наступний прогін COLMAP копіює його у свою папку.
mkdir -p "$PROJECT_ROOT/workspace"
write_run_params "$PROJECT_ROOT/workspace" frames frames_params.txt \
    "frames:   video=$VIDEO total=$FRAMES factor=$FACTOR extracted=$RESULT"
