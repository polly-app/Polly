---
name: "light-baking"
description: "Bake lightmaps and ambient occlusion in Blender Cycles and use them in three.js or React Three Fiber: second UV set, one atlas per room type, diffuse direct plus indirect, emissive fixtures, encode, apply as lightMap on uv1 without lighting twice, and catch stale bakes. Use when a room or static scene looks flat or costs too much with live lights and shadows."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Light baking

## Overview

Live lights and live shadows indoors look flat and cost a lot. Baked light looks expensive and
costs almost nothing at run time. Polly's interiors went from one ambient plus one shadowed
directional light to lightmaps plus emissive fixtures.

`scripts/bake_lightmap.py` is a tested starting point for one model or room. Polly's full
pipeline (atlas unwrap in Node, bake in Blender, denoise and encode in Node) is summarized
below for when you outgrow it.

## Bake one model or room

```bash
blender -b --factory-startup --disable-autoexec --python scripts/bake_lightmap.py -- \
  room.glb out/ --mode lightmap --size 1024 --samples 128 --gpu
```

Outputs `room-uv1.glb` (with `TEXCOORD_1`), `room-lightmap.png` (16-bit, linear) and
`room-lightmap.json` (settings). `--mode ao` bakes ambient occlusion for props instead.

It bakes each surface as plain diffuse in its own base colour (bounce carries the right tint),
keeps emissive materials as light sources, adds a soft sky and a sun (`--sun 62` degrees,
`--sun 0` for none), DIFFUSE direct + indirect with no colour pass, indirect clamp 8, 6 bounces.
It fails loudly if the bake comes out black.

## Use it in three.js

```ts
const tex = await new THREE.TextureLoader().loadAsync("/lightmaps/room-lightmap.png");
await (tex.image as HTMLImageElement).decode?.(); // decode before upload: avoids a 280 ms hitch
tex.channel = 1;            // uv1 = TEXCOORD_1
tex.flipY = false;          // glTF UV convention
tex.generateMipmaps = false; // mips bleed between atlas charts
tex.minFilter = THREE.LinearFilter;
gltf.scene.traverse((o) => {
  if ((o as THREE.Mesh).isMesh) {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    m.lightMap = tex;
    m.lightMapIntensity = Math.PI * 0.18; // tune live before re-baking
  }
});
```

Don't light the room twice: dim the live lights and env diffuse on baked materials (Polly kept
12% of live light and 8% of env diffuse with an `onBeforeCompile` patch), and darken env
specular where the bake is dark so corners don't shine.

## The full pipeline (Polly)

| Stage | Where | Settings |
| --- | --- | --- |
| Unwrap | Node, from the same geometry the app builds | One texel size per atlas, 2-texel pad, ring-shaped charts split, thin slats at lower density |
| Bake | Blender Cycles, headless | Diffuse albedo per part, fixtures as area and spot lights, 512 samples, no denoise, clamp 8, 6 bounces |
| Encode | Node | Edge-preserving bilateral denoise inside each chart, 99.7th percentile luminance to 0.92, lossless WebP |
| Check | Build test | A `layoutKey` per atlas; a mismatch is skipped by the app and fails a test |

| Atlas | Size | Texel |
| --- | --- | --- |
| Big room types | 2048 x 1024 | ~4 cm |
| Small rooms | 1536 x 768 | ~4 cm |

All 8 atlases came to ~8.6 MB. One atlas per room **type**, never per floor.

## What to bake and what not

| Bake | Leave live |
| --- | --- |
| Walls, floors, ceilings, columns, fixed feature walls | Furniture that moves between layouts |
| Fixture light (emissive mesh + bake: linear lights, downlights, coves, wall-washers) | Glass, characters, anything that moves |
| Per-model AO for furniture, shared by every copy | Per-floor-varying walls |

Furniture AO: write it into the GLB (`TEXCOORD_1` + `occlusionTexture`, 256 to 512 px WebP);
halve AO on metals (three's aoMap also occludes env reflections). Floor contact shadows as
stamps drawn into one floor texture cost no draw calls.

## Gotchas

- **Black bake:** glTF materials can import as metallic 1; metal has no diffuse. Bake diffuse (the script does).
- **First GPU bake looks hung** for 10 to 20 min (kernel compile). Don't kill it.
- **GPU alone.** GPU + CPU was ~10x slower.
- **Stale bakes:** re-bake after any change to the room's shell, fixtures, bake lights or palette. Record a layout key and test it.
- **One bake at a time;** no test suites during a bake.
- **Stage it:** tune at 64 to 128 samples (minutes), final at 512. Tune exposure live first; it trims brightness without a re-bake.
- **After parallel work, bake once** after all merges. Don't commit bakes per branch.

## Don't

- Don't add live lights or live shadows indoors for fixtures.
- Don't bake per floor or per instance.
- Don't add mipmaps to lightmaps.
