---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/world/**", "web/src/office/interior/**", "web/scripts/bake/**", "web/scripts/ao/**", "web/scripts/textures/**", "web/public/lightmaps/**"]
---

# 3D world: lighting, materials, reflections, bakes

How the world is graded, lit and shaded, and the bake pipelines. Look rules: `#3d-art-direction`. Cost rules: `#3d-performance`. Paths below are under `web/` unless they start with another folder.

## Colour grade (`src/office/world/grade.ts`)

- `CustomToneMapping`: Khronos PBR Neutral, then vibrance, contrast and black lift. R3F's default ACES was the main cause of the dull look.
- Values: `EXPOSURE` 1.05, `VIBRANCE` 0.26, `CONTRAST` 0.12, `BLACK_LIFT` 0.02.
- Vibrance lifts low-saturation colours more than vivid ones. At 0.32 lawns went neon.
- Contrast applies only above mid-grey. A full S-curve crushed shadows by ~15%.
- The grade is global. Tune interiors against it, not around it.

## Outdoor light and sky

- Sun 62 degrees elevation, intensity ~2.7. Hemisphere fill `#dde8f4` / `#8f9670` at 1.5 (a very blue fill tints dark colours navy). Set in `src/office/OfficeScene.tsx` and `world/atmosphere.ts`.
- **Sky and sea share one definition** in `world/atmosphere.ts`, so the horizon has no seam.
- **Sky** (`world/Sky.tsx`, `cloudNoise.ts`): volumetric raymarched cumulus at ~1.3 to 2.3 km, `STEPS` 40 (the perf knob), `LIGHT_STEPS` 5, a 64^3 `Data3DTexture` of Perlin-Worley shapes with Worley erosion.
- **Water** (`world/Water.tsx`): gradient-noise normals at 5 rotated scales, ripples fading with distance, reflects the real sky colours, sun glitter path.
- **Sky environment** (`world/skyEnv.ts`): 512 PMREM cube captured once from 80 m above the plaza (and on theme switch). Target pre-allocated at import so materials compile once. It is **not** `scene.environment`: only tower and glass materials read it; the interior has its own env map. Cost +13 MB.

## Tower glass

- One 256 HalfFloat cube probe per tower, parallax-corrected (`ENV_RADIUS` 280).
- Where the probe sees open sky (alpha mask), glass samples the sharper sky map.
- **Mirror glass samples PMREM level 0.** Higher levels are roughness-blurred.
- Reflected ground is darkened and desaturated (fixed "murky green" towers).
- Façade detail lives in the shader, not geometry: rounded mullions, per-pane tilt and reflectance variation, spandrels, louvres.
- Known limit: blocky reflections up close. Doubling probe resolution costs ~4x memory.

## Interior: bake, don't light live

The interior was one ambient plus one directional with live shadows: flat and costly. Now it is lightmaps plus emissive fixtures.

**Lightmaps: `pnpm bake`** (in `web/`, runs `scripts/bake/bake-lightmaps.mjs` -> `bake_lightmaps.py`, headless Blender 5.3 Cycles).

1. **Unwrap in Node.** Vite builds each shell type as the app does. `src/office/interior/bake/unwrap.ts` packs a deterministic atlas: one texel size per atlas, 2-texel pad, ring-shaped charts split, thin slats at lower density.
2. **Bake in Blender.** Each part is plain diffuse in its palette albedo (bounce carries the right tint). Fixtures become area and spot lights. DIFFUSE bake, direct + indirect, no colour. 512 samples, Cycles denoise off, `sample_clamp_indirect` 8, max bounces 6.
3. **Encode in Node.** Edge-preserving bilateral denoise inside each chart. 99.7th-percentile luminance maps to 0.92. Lossless WebP to `public/lightmaps/<type>-<theme>.webp`; `manifest.json` records `layoutKey`.

| Atlas | Size |
| --- | --- |
| Lobby, office, Meeting floor | 2048 x 1024 |
| Amenity, CEO | 1536 x 768 |

- One atlas per **shell type**, never per floor. ~4.1 to 4.4 cm a texel, ~8.6 MB for all 8. No mipmaps (mips bleed between charts).
- **Runtime** (`interior/bake/lightmaps.ts`): `lightMap` on uv1, intensity `PI x scale x EXPOSURE` (0.18). An `onBeforeCompile` patch keeps 12% of live lights and 8% of env diffuse so the room isn't lit twice. Env specular is darkened where the bake is dark, so corners don't shine.
- **Baked:** shell, Core, columns, ceiling, rafts, feature walls on fixed-layout floors (the Meeting floor's oak slat screens and white panels are feature walls too, `slats` and `plaster`).
- **Not baked:** furniture, glass partitions, the lift, per-floor-varying office walls and pendants. Department towers use the unbaked path (live lights, `FloorShade` daylight, AO stamps); baking them needs a new bake type.
- **Fixture light = emissive mesh + bake.** Linear lights, black ceiling channels with downlights, wall-washers on slats, cove slots, oval ring pendants. No new live lights.

**Furniture AO: `pnpm bake:ao`** (`scripts/ao/`, ~5 min for all).

- Per-model AO written into the GLB (`TEXCOORD_1` + `occlusionTexture`, WebP 256 to 512 px), shared by every instance.
- Floor contact stamps go into `src/office/interior/furnitureStamps.json`, drawn by `FloorShade` into the per-floor canvas (no extra draws). Stamp curve `1-(1-occ)^2.2`, because the piece hides its stamp's dark core.
- AO intensity halved on metals: three's aoMap also occludes env reflections.

**Interior textures: `pnpm textures`** (`scripts/textures/`, `ktx2-encoder` WASM).

| Map | Encoding | Size |
| --- | --- | --- |
| Colour | UASTC level 1 + Zstd, sRGB | 1024 |
| Normal | UASTC, linear | 512 |
| Roughness | ETC1S | 512 |

- Full mips. Each texture starts as a 1x1 mean-colour placeholder and is replaced in place, so programs never change.
- **Floor finishes:** Poly Haven CC0 scans in `scripts/textures/manifest.mjs`, fetched with `pnpm textures --fetch`. Graded to a target mean colour, keeping grain. Tiled at real-world size. Roughness for "a soft sheen, not a wet glare". When a floor albedo changes, update `FLOOR_ALBEDO` in `src/office/interior/bake/bakeScene.ts` and re-bake.

## Surfaces (`src/office/interior/surfaces.ts`)

Matte vs gloss contrast is a key "expensive" cue. Roughness multiplier / env intensity:

| Surface | Rough | Env | Surface | Rough | Env |
| --- | --- | --- | --- | --- | --- |
| plaster | 1 | 0.3 | stone | 0.45 | 1 |
| fabric | 1 | 0.3 | whiteTop | 0.26 | 1 |
| slats | 0.9 | 0.6 | lacquer | 0.18 | 1 |
| oak | 0.85 | 0.9 | metal | 0.32 | 1 |
| leather | 0.8 | 0.7 | brass | 0.25 | 1.2 |
| powder-coat | 0.5 | 0.8 | glass | 0.05 | 1.4 |

- Glass partitions: slim aluminium mullions, clear or frosted bands, standard material with env reflections, no transmission.

## Characters' look (`src/office/characters/materials.ts`)

- Shader-only key and rim light, skin wrap, alpha-to-coverage hair with tinted highlights, less room reflection on suits.
- Indoor and outdoor values blend by a uniform, so walking in or switching theme compiles nothing. Swapping env maps was rejected for that reason.
- Hair cards: alphaTest 0.4, double-sided, kept out of strong env reflection (flat cards streak).

## What we tried and what changed

| First plan | What happened | Now |
| --- | --- | --- |
| R3F default ACES | Everything dull | PBR Neutral + grade |
| S-curve contrast | Shadows crushed ~15% | Contrast above mid-grey only, black lift 0.02 |
| Vibrance 0.32 | Neon lawns | 0.26 |
| 2D noise cloud layer | "Party hat" cones and hatching | Volumetric raymarch |
| Sprite clouds | Looked painted | Volumetric raymarch |
| Axis-aligned sine water | Grid pattern | Rotated gradient noise |
| Glass sampling blurred PMREM levels | Soft mirrors | Level 0, sky map where open |
| Ambient + directional + live shadows indoors | Flat and costly | Lightmaps + emissive fixtures |
| Env map swap per area for characters | Recompiles on walk-in | Uniform blend |

## Bake gotchas

- **The first Cycles Metal bake looks hung.** It compiles kernels for 10 to 20 min with Blender at 0% CPU and `MTLCompilerService` busy. Don't kill it.
- **GPU only.** Adding the CPU device alongside the M5 GPU made bakes ~10x slower.
- **Decode lightmaps before upload** (`img.decode()`).
- **Stale bakes are caught.** A mismatched `layoutKey` is skipped by the app and fails `bake.lightmap.test.ts`. Re-bake after any change to shell, fixtures, `BAKE_LIGHTS` or palette.
- **One bake at a time.** Not while another is encoding; no test suites during a bake (property tests time out).
- **UV packing:** Blender `uv.smart_project` / `pack_islands` with `margin_method="FRACTION"` silently leaves dense meshes unpacked. Use the default margin method.
- **Inside-out models** (laptop, exec desk) bake black AO. Bake with faces flipped too and keep the brighter texel.
- **`pnpm assets` compacts `TEXCOORD_1` -> `TEXCOORD_0`** on untextured models; `prepareModel` moves it back.
- **GLTFLoader clones the AO texture per material**, breaking part merging. Key clones by image source.
- **Stage it.** Tune at 128 samples (1 to 3 min an atlas), final at 512 (~15 min for 4 types x 2 themes). Tune `EXPOSURE` live first; it trims brightness without a re-bake.
- **After parallel work, run one bake after all merges.** Don't commit bakes per branch.

## Do not

- Do not switch back to ACES or add a second grade pass.
- Do not set the sky env as `scene.environment`.
- Do not add live lights or live shadows indoors for fixtures.
- Do not bake per floor, or add mipmaps to lightmaps.
- Do not change a material's defines between themes or areas.
