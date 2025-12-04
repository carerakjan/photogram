#!/bin/bash
set -e

# !3_convert_bin_to_txt.sh
# Опціональний крок: конвертація COLMAP BIN → TXT
# та підготовка структури для сторонніх інструментів.
#
# Основний пайплайн OpenMVS працює з BIN без цієї стадії.

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

SPARSE_BIN="$PROJECT_ROOT/workspace/sparse/0"
SPARSE_TXT="$PROJECT_ROOT/workspace/sparse/0"

echo "[*] BIN → TXT (опційно)..."

colmap model_converter \
    --input_path "$SPARSE_BIN" \
    --output_path "$SPARSE_TXT" \
    --output_type TXT

echo "[✓] TXT-файли створено у: $SPARSE_TXT"

# Додаткова сумісність з деякими скриптами OpenMVS / сторонніми тулзами:
COMPAT_DIR="$PROJECT_ROOT/workspace/sparse/0/sparse"

echo "[*] Готуємо compatibility-папку: $COMPAT_DIR"
mkdir -p "$COMPAT_DIR"

cp "$SPARSE_TXT"/*.txt "$COMPAT_DIR"/ 2>/dev/null || true

echo "[✓] Compatibility папка оновлена."
