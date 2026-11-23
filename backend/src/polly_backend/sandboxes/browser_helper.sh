#!/bin/sh
# Polly's browser on an agent's computer. Uploaded to ~/.polly/bin/pb by the backend.
#
#   pb install           make sure agent-browser (pinned) is here
#   pb up                make sure Chromium runs on the desktop with its debugging port
#   pb <agent-browser args...>   run one agent-browser command against that Chromium
#
# Chromium keeps one profile folder (~/.polly-browser), so sign-ins stay between sessions. The
# debugging port listens on 127.0.0.1 inside this computer only. A value to type can come from a
# file (POLLY_FILL_FILE), which is read and deleted before the command runs.
set -u

AB_VERSION="0.43.0"
AB="$HOME/.polly/bin/agent-browser"
PORT=9222
PROFILE="$HOME/.polly-browser"

die() {
  echo "polly: $*" >&2
  exit 3
}

install_ab() {
  if [ -x "$AB" ] && "$AB" --version 2>/dev/null | grep -q "$AB_VERSION"; then
    return 0
  fi
  case "$(uname -m)" in
  x86_64 | amd64)
    pkg="cli-linux-x64-gnu"
    sum="WY8vy2Saa3oRt6XEmz4Sae1W5qS9TjYcbX6IE+dxb8s2APfL9XyQjMHC6jBZrhwqDBIvUeTMCT/P2cq3XLPSBw=="
    ;;
  aarch64 | arm64)
    pkg="cli-linux-arm64-gnu"
    sum="8DC234LGlXCn8A2YXGk6woy1uTjyexvtHd/TOQHLrV2sfUMZD647HTHEJyF+2z1J1oR34LaB5jqHJ9d0REC+Cw=="
    ;;
  *) die "this computer's processor is not supported by the browser tools" ;;
  esac
  tmp=$(mktemp -d) || die "could not make a temporary folder"
  url="https://registry.npmjs.org/@agent-browser/$pkg/-/$pkg-$AB_VERSION.tgz"
  curl -fsSL --max-time 90 "$url" -o "$tmp/ab.tgz" || {
    rm -rf "$tmp"
    die "could not download the browser tools"
  }
  got=$(openssl dgst -sha512 -binary "$tmp/ab.tgz" | base64 | tr -d '\n')
  if [ "$got" != "$sum" ]; then
    rm -rf "$tmp"
    die "the browser tools download did not match its checksum"
  fi
  tar -xzf "$tmp/ab.tgz" -C "$tmp" package/bin/agent-browser || {
    rm -rf "$tmp"
    die "could not unpack the browser tools"
  }
  mkdir -p "$(dirname "$AB")"
  mv "$tmp/package/bin/agent-browser" "$AB" && chmod 755 "$AB"
  rm -rf "$tmp"
}

cdp_up() {
  curl -s --max-time 1 "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1
}

up() {
  cdp_up && return 0
  bin=""
  for name in ${POLLY_BROWSER:-} chromium chromium-browser google-chrome google-chrome-stable; do
    if command -v "$name" >/dev/null 2>&1; then
      bin=$(command -v "$name")
      break
    fi
  done
  [ -n "$bin" ] || die "there is no Chromium on this computer"
  # A browser left from before (no debugging port) holds the profile: close it first. Its pages
  # come back with --restore-last-session.
  pkill -f -- "--user-data-dir=$PROFILE" 2>/dev/null && sleep 1
  d=$(ls /tmp/.X11-unix 2>/dev/null | head -n 1)
  export DISPLAY=":${d#X}"
  # --no-sandbox: Chromium's own sandbox cannot start in the container (the container is the
  # boundary); --test-type hides the warning bar that brings. --disable-quic: the firewall drops
  # QUIC. Chromium's own password manager stays off: Polly's Vault fills sign-ins.
  nohup "$bin" --no-first-run --no-default-browser-check --password-store=basic \
    --no-sandbox --test-type --disable-quic --start-maximized --restore-last-session \
    --disable-features=PasswordManagerOnboarding,AutofillServerCommunication \
    --remote-debugging-port=$PORT --remote-debugging-address=127.0.0.1 \
    --user-data-dir="$PROFILE" >/dev/null 2>&1 &
  i=0
  while [ $i -lt 60 ]; do
    cdp_up && return 0
    sleep 0.25
    i=$((i + 1))
  done
  die "the browser did not start"
}

case "${1:-}" in
install)
  install_ab
  exit 0
  ;;
up)
  install_ab
  up
  exit 0
  ;;
esac

[ -x "$AB" ] || install_ab
up
if [ -n "${POLLY_FILL_FILE:-}" ]; then
  value=$(cat "$POLLY_FILL_FILE" 2>/dev/null)
  rm -f "$POLLY_FILL_FILE"
  exec "$AB" --cdp "$PORT" "$@" -- "$value"
fi
exec "$AB" --cdp "$PORT" "$@"
