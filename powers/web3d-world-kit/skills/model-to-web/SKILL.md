---
name: "model-to-web"
description: "Turn a downloaded 3D model (Sketchfab, Poly Haven, any GLB, FBX or .blend) into a web-ready GLB for three.js or React Three Fiber: inspect, clean in Blender, fix units and origin, decimate, merge materials, compress geometry with meshopt and textures with KTX2 once, then verify with thumbnails. Use when adding or optimizing any model for a web 3D scene."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Model to web

## Overview

The recipe that worked for real props, furniture and characters. Tools: `gltf_inspect`,
`gltf_optimize`, `gltf_thumbs` (MCP), and `blender_clean_export.py` (`blender-headless` skill).

## Prerequisites Checklist

- [ ] The web3d MCP server is running (`toolchain_check` shows what is installed)
- [ ] Blender 4.x or 5.x on PATH (only for cleaning)
- [ ] `toktx` from [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) for KTX2 (without it: WebP)
- [ ] A licence record for the asset (`finding-assets`)

## Step-by-Step Guide

### 1. Inspect

`gltf_inspect path=<file> kind=furniture` (kinds: prop, furniture, tree, character, building,
hero). Read the warnings: triangles, texture sizes, centimetres, floating origin, transmission,
see-through materials, material count.

### 2. Clean in Blender

```bash
blender -b --factory-startup --disable-autoexec --python blender_clean_export.py -- \
  in.glb clean.glb --height 0.75 --keep "Top,Leg" --decimate 0.4
```

It deletes non-meshes, splits shared meshes, applies rotation and scale (an unapplied
rotation once flipped a laptop screen), scales from a known real height, moves the origin to
the bottom centre so it stands on y=0, and decimates.

Do by hand in Blender when needed:
- Delete extra variants (open and closed) and backdrops.
- Merge materials into a few named ones (`screen`, `fabric`, `metal`) so the app can swap them by name. Drop logos.
- For detail that must survive decimation, use a two-pass decimate with an "unseen" vertex group.

### 3. Optimize once

`gltf_optimize input=clean.glb output=final.glb kind=furniture` (add `hero=true` for faces).

| Step | Setting | Why |
| --- | --- | --- |
| dedup, prune, weld | always | Free savings |
| textures | powers of two, <= 2048, KTX2 once | 4 B a texel becomes ~1 B (ETC1S colour, UASTC normals and data) |
| hero textures | UASTC colour and normal, no RDO | A face at 0.6 m stayed within 3 grey levels |
| hero geometry | 16-bit positions and normals | Default 14/10-bit shifted shading on noses and brows |
| geometry | meshopt, level medium | Small files, fast decode |
| instancing | never in the file | Baked instancing turned chairs into "stacked drums" |
| normal maps | no `--normal_mode` swizzle | three.js reads normal maps as RGB |

With the gltf-transform CLI instead:

```bash
gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress webp \
  --texture-size 1024 --simplify true --simplify-ratio 0.4 --simplify-error 0.001 \
  --palette false --instance false
```

### 4. Verify

`gltf_thumbs path=final.glb` renders front, side, 3/4 and back 3/4 with a floor at y=0.
Check: it faces +Z (the front), stands on the floor, materials look right, nothing see-through
that should be solid. Then place it in the scene and use `page_contact_sheet`.

### 5. Load it right in three.js

```ts
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const ktx2 = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(renderer);
const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
```

Copy `three/examples/jsm/libs/basis/` to your public folder for the transcoder. In R3F,
`useGLTF(url, true, true, (l) => l.setKTX2Loader(ktx2))` with one shared KTX2Loader.

## Characters

- Keep native 2K textures and compress once to KTX2 (UASTC for colour and normal, roughness at 1K).
- 16-bit geometry quantization on faces.
- Rocketbox clips play on their own skeleton; retargeting is not needed.

## Troubleshooting

### The model is huge or tiny
**Cause:** centimetres or millimetres. **Solution:** `--height <real metres>` or `--scale 0.01`.

### It floats or sinks
**Cause:** origin not at the base. **Solution:** `blender_clean_export.py` puts the bottom centre at the origin.

### Textures look soft
**Cause:** compressed twice (JPEG, then WebP, then KTX2). **Solution:** start from the best source, compress once.

### Black or flipped faces
**Cause:** negative scale or inside-out normals. **Solution:** apply transforms, recalculate normals outside in Blender.

## Don't

- Don't decimate million-triangle assets into the scene.
- Don't double-compress textures.
- Don't commit generated optimized folders if your build makes them; build them with a cache.
- Don't ship a missing optional model as a crash: wrap optional models in an error boundary.
