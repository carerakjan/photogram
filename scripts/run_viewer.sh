#!/bin/bash
set -e

# Запуск локального Python web-сервера для viewer/

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

VIEWER_DIR="$PROJECT_ROOT/viewer/public"

echo "==============================================="
echo "   WebGL Viewer — Python HTTP server"
echo "==============================================="
echo "[*] Serving directory: $VIEWER_DIR"
echo "[*] URL: http://localhost:8000"
echo "==============================================="

cd "$VIEWER_DIR"

# Python 3: запускає простий HTTP сервер
python3 -m http.server 8000
