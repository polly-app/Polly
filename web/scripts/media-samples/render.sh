#!/bin/bash
# Renders art.html to the PNGs in web/public/media-samples/ with headless Chrome.
# Usage: web/scripts/media-samples/render.sh  (CHROME=/path/to/chrome to override)
set -euo pipefail
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
OUT="$(cd ../../public && pwd)/media-samples"
mkdir -p "$OUT"
render() {
  "$CHROME" --headless=new --allow-file-access-from-files --hide-scrollbars --force-device-scale-factor=1 \
    --virtual-time-budget=4000 --window-size="$2,$3" --screenshot="$OUT/$1.png" "file://$PWD/art.html?$4" >/dev/null 2>&1
}
render poster-portrait 1080 1350 "kind=portrait"
render poster-story 1080 1920 "kind=story"
render poster-square 1080 1080 "kind=square"
render video-1 1920 1080 "kind=video&scene=1"
render video-2 1920 1080 "kind=video&scene=2"
render video-3 1920 1080 "kind=video&scene=3"
ls -l "$OUT"
