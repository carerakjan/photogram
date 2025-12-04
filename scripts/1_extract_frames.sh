#!/bin/bash
set -e

# 1_extract_frames.sh
# Використання:
#   bash scripts/1_extract_frames.sh input/video/my_video.mp4
#
# Витягує кадри з вказаного відео у папку input/images/,
# автоматично підбираючи коефіцієнт прорідження кадрів (FACTOR)
# залежно від загальної кількості фреймів.

VIDEO="$1"

if [ -z "$VIDEO" ]; then
    echo "Usage: 1_extract_frames.sh <path/to/video>"
    exit 1
fi

if [ ! -f "$VIDEO" ]; then
    echo "[!] Video file not found: $VIDEO"
    exit 1
fi

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

OUTDIR="$PROJECT_ROOT/input/images"
mkdir -p "$OUTDIR"

echo "[*] Cleaning previous frames in: $OUTDIR"
rm -f "$OUTDIR"/*.jpg 2>/dev/null || true

echo "[*] Analysing video: $VIDEO"

# ---- Count total frames in video ----
FRAMES=$(ffprobe -v error -count_frames -select_streams v:0 \
         -show_entries stream=nb_read_frames -of csv=p=0 "$VIDEO")

if [ -z "$FRAMES" ]; then
    echo "[!] Could not read frame count from video. Falling back to FACTOR=1."
    FRAMES=0
fi

echo "[*] Total frames: $FRAMES"

# ---- Automatic selection of reduction factor ----
if [ "$FRAMES" -le 300 ] && [ "$FRAMES" -gt 0 ]; then
    FACTOR=1
elif [ "$FRAMES" -le 600 ]; then
    FACTOR=3
elif [ "$FRAMES" -le 1200 ]; then
    FACTOR=5
elif [ "$FRAMES" -le 2000 ]; then
    FACTOR=8
else
    FACTOR=10
fi

echo "[*] Selected reduction factor: every $FACTOR-th frame"
echo "[*] Extracting frames to: $OUTDIR"

# ---- Extract reduced frames ----
ffmpeg -i "$VIDEO" -vf "select='not(mod(n\\,$FACTOR))'" \
       -vsync vfr "$OUTDIR/frame_%05d.jpg" -hide_banner

# ---- Count extracted frames ----
RESULT=$(ls "$OUTDIR"/*.jpg 2>/dev/null | wc -l || echo 0)
echo "[✓] Extracted frames: $RESULT"
echo "[✓] Done. Images saved to $OUTDIR"
