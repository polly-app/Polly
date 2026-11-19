#!/usr/bin/env bash
# Character asset pipeline: Microsoft Rocketbox (MIT) avatars and animations -> web-ready files in
# public/models/characters. Needs Blender, ffmpeg and curl (gh is used for listings when present).
#
#   scripts/characters/build.sh avatars Adults/Female_Adult_01 Professions/Business_Male_02 ...
#   scripts/characters/build.sh anims
#
# Downloads are cached outside the repo in $ROCKETBOX_CACHE (default ~/.cache/polly-rocketbox).
# After adding avatars, add an entry for each in src/office/characters/catalog.ts.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WEB="$(cd "$HERE/../.." && pwd)"
OUT="$WEB/public/models/characters"
CACHE="${ROCKETBOX_CACHE:-$HOME/.cache/polly-rocketbox}"
TEX_SIZE="${TEX_SIZE:-2048}" # texture size in the GLBs; WEBP_QUALITY (default 90) sets their compression
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
REPO="microsoft/Microsoft-Rocketbox"
RAW="https://raw.githubusercontent.com/$REPO/master"

list_dir() { # repo path -> file names
  if command -v gh >/dev/null; then gh api "repos/$REPO/contents/$1" --jq '.[].name'
  else curl -sf "https://api.github.com/repos/$REPO/contents/$1" | grep '"name"' | sed 's/.*"name": "\(.*\)".*/\1/'; fi
}

blender() { "$BLENDER" -b --factory-startup --python "$@" 2>&1 | grep -E "^(WROTE|ACTION|MESH)|Error" || true; }

avatar() {
  local path="$1" name raw tex
  name="$(basename "$path")"
  raw="$CACHE/raw/$name"; tex="$CACHE/tex/$name"
  mkdir -p "$raw" "$tex" "$OUT/thumbs"
  echo "== $name"

  # 1. Download the FBX, the textures we use, and the preview image.
  [ -f "$raw/$name.fbx" ] || curl -sfL "$RAW/Assets/Avatars/$path/Export/$name.fbx" -o "$raw/$name.fbx"
  [ -f "$raw/$name.png" ] || curl -sfL "$RAW/Assets/Avatars/$path/$name.png" -o "$raw/$name.png"
  list_dir "Assets/Avatars/$path/Textures" | grep -E '_(color|normal|specular)\.tga$' | grep -v wrinkle | while read -r f; do
    [ -f "$raw/$f" ] || curl -sfL "$RAW/Assets/Avatars/$path/Textures/$f" -o "$raw/$f"
  done

  # 2. Lossless textures at $TEX_SIZE (Rocketbox ships 2K): RGBA for alpha cards (hair, lashes,
  #    glasses), and roughness made from the specular map (shiny eyes, lips and skin; matte cloth)
  #    at half size, since it has little fine detail. The GLB export compresses each one once, to WebP.
  rm -f "$tex"/*
  for f in "$raw"/*.tga; do
    local b; b="$(basename "$f" .tga)"
    case "$b" in
      *opacity_color) ffmpeg -loglevel error -y -i "$f" -vf "scale=$TEX_SIZE:$TEX_SIZE" -pix_fmt rgba "$tex/$b.png" ;;
      *_specular) ffmpeg -loglevel error -y -i "$f" -vf "scale=$((TEX_SIZE / 2)):$((TEX_SIZE / 2)),format=gray,lut=y='clip(232-val*1.4,82,235)'" "$tex/${b%_specular}_rough.png" ;;
      *) ffmpeg -loglevel error -y -i "$f" -vf "scale=$TEX_SIZE:$TEX_SIZE" -pix_fmt rgb24 "$tex/$b.png" ;;
    esac
  done

  # 3. GLB with rebuilt materials (WebP textures embedded).
  blender "$HERE/convert_avatar.py" -- "$raw/$name.fbx" "$tex" "$OUT/$name.glb"

  # 4. Thumbnail for the character picker (head and shoulders from the preview render).
  ffmpeg -loglevel error -y -i "$raw/$name.png" -vf "crop=420:300:430:20,scale=168:120" -q:v 4 "$OUT/thumbs/$name.jpg"

  # 5. Sticker portrait for the flat UI (head and shoulders on a clear background).
  node "$HERE/portraits.mjs" "$name"
}

anims() {
  mkdir -p "$CACHE/anims" "$OUT/anims"
  # clip name -> Rocketbox file (in-place "static" set; walk only exists in the "xy" set).
  # walk (~1.0-1.2 m/s) is the agents' stroll; brisk (walk_fast, ~1.5 m/s) is the player's walk;
  # run (~2.8 m/s) and sprint (~5.5 m/s) are blended into the player's run (rigTemplate.ts).
  local clips="idle:static/%s_idle_neutral_01 talk:static/%s_gestic_talk_neutral_01 sit:static/%s_sit_chair_idle_neutral_01 wave:static/%s_wave_01 phone:static/%s_cell_phone_textmessage walk:xy/%s_walk_neutral_01 run:xy/%s_run_neutral_01 brisk:xy/%s_walk_fast_01 sprint:xy/%s_run_fast_01"
  for g in m f; do
    for entry in $clips; do
      local clip="${entry%%:*}" spec file
      spec="$(printf "${entry#*:}" "$g")"
      file="all_animations_max_motextr_${spec%%/*}/${spec#*/}.max.fbx"
      [ -f "$CACHE/anims/$(basename "$file")" ] || curl -sfL "$RAW/Assets/Animations/$file" -o "$CACHE/anims/$(basename "$file")"
      blender "$HERE/convert_anim.py" -- "$CACHE/anims/$(basename "$file")" "$clip" "$OUT/anims/${g}_${clip}.glb"
    done
  done
}

case "${1:-}" in
  avatars) shift; for p in "$@"; do avatar "$p"; done ;;
  anims) anims ;;
  *) sed -n '2,9p' "$0"; exit 1 ;;
esac
