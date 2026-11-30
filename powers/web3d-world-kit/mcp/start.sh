#!/bin/sh
# Starts the web3d-world-kit MCP server. Stdout is the MCP channel: setup output goes to stderr.
#
# The power's own folder may be read-only, so on first run (and after an update) the server and
# its dependencies are installed into a writable data folder:
#   $W3D_DATA, else $PLUGIN_DATA, else ~/.cache/web3d-world-kit
# A checkout that already has mcp/node_modules (development) runs in place.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)

if [ -d "$HERE/node_modules/@modelcontextprotocol" ]; then
  exec node "$HERE/src/server.mjs"
fi

DATA=${W3D_DATA:-${PLUGIN_DATA:-$HOME/.cache/web3d-world-kit}}
case "$DATA" in *'${'*) DATA="$HOME/.cache/web3d-world-kit" ;; esac
APP="$DATA/app"
export W3D_DATA="$DATA"

if ! command -v node >/dev/null 2>&1; then
  echo "web3d-world-kit: Node.js 22 or newer is needed (https://nodejs.org)." >&2
  exit 1
fi

STAMP=$(cat "$HERE/package-lock.json" "$HERE/package.json" | cksum | cut -d' ' -f1)
if [ ! -f "$APP/.stamp" ] || [ "$(cat "$APP/.stamp")" != "$STAMP" ] || [ ! -d "$APP/node_modules" ]; then
  echo "web3d-world-kit: installing the MCP server into $APP (first run, about a minute)..." >&2
  mkdir -p "$APP"
  chmod -R u+w "$APP" 2>/dev/null || true
  rm -rf "$APP/src" "$APP/viewer"
  cp -R "$HERE/src" "$HERE/viewer" "$HERE/package.json" "$HERE/package-lock.json" "$APP/"
  chmod -R u+w "$APP"
  (cd "$APP" && npm ci --omit=dev --no-audit --no-fund --loglevel=error 1>&2)
  echo "$STAMP" > "$APP/.stamp"
else
  # Same dependencies: refresh only the code. The power folder may be read-only: copies must not be.
  chmod -R u+w "$APP/src" "$APP/viewer" 2>/dev/null || true
  rm -rf "$APP/src" "$APP/viewer"
  cp -R "$HERE/src" "$HERE/viewer" "$APP/"
  chmod -R u+w "$APP/src" "$APP/viewer"
fi

exec node "$APP/src/server.mjs"
