#!/bin/bash
# 3D viewer / editor (viewer/): static files served by nginx in Docker.
#   bash scripts/run_viewer.sh          -> http://localhost:8080   (photogram.ps1 viewer on Windows)
# Models are opened from disk in the browser (Load: workspace/output/model.obj + .mtl + texture,
# or a saved .glb). The bundle is built first if it is missing or older than the sources (needs npm).
# Dev server with hot reload: cd viewer && npm install && npm start (:3000).
set -euo pipefail
source "$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )/lib/common.sh"

VIEWER_IMAGE="${VIEWER_IMAGE:-nginx:alpine}"
VIEWER_PORT="${VIEWER_PORT:-8080}"
APP="$REPO_ROOT/viewer"
BUNDLE="$APP/public/dist/bundle.js"

# Rebuild when a source is newer than the bundle.
stale=1
if [ -f "$BUNDLE" ] && [ -z "$(find "$APP/src" "$APP/package.json" "$APP/webpack.config.js" -newer "$BUNDLE" -type f -print -quit)" ]; then
    stale=0
fi
if [ "$stale" = 1 ]; then
    if command -v npm >/dev/null 2>&1; then
        echo "[*] Building viewer..."
        ( cd "$APP" && { [ -d node_modules ] || npm install; } && npm run build )
    elif [ -f "$BUNDLE" ]; then
        echo "[!] viewer/public/dist/bundle.js is out of date; install Node.js, then: cd viewer && npm install && npm run build"
    else
        echo "[!] viewer/public/dist/bundle.js not built and npm not found: install Node.js, then cd viewer && npm install && npm run build"
        exit 1
    fi
fi

echo "==============================================="
echo "  Viewer -> http://localhost:$VIEWER_PORT"
echo "==============================================="
echo "[i] Load: workspace/output/model.obj + model.mtl + texture (select together). Stop: Ctrl+C (or docker stop photogram-viewer)."
docker rm -f photogram-viewer >/dev/null 2>&1 || true
TTY=(); [ -t 0 ] && TTY=(-it)
docker run --rm --name photogram-viewer "${TTY[@]}" -p "$VIEWER_PORT":80 \
    -v "$DOCKER_REPO_ROOT/viewer/public":/usr/share/nginx/html:ro "$VIEWER_IMAGE"
