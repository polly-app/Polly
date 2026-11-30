---
name: "finding-assets"
description: "Find 3D models, textures and characters for a web world (Poly Haven, ambientCG, Sketchfab, Microsoft Rocketbox), check licences before shipping, keep one licence record per asset, and open downloads safely. Use when sourcing or vetting a model or texture, or writing credits."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Finding assets

## Overview

Good sources, how to judge a download before you spend time on it, and how to keep the
licence trail clean. The MCP tools `licence_add`, `licence_list` and `credits_write` keep one
record per asset in your project and write `CREDITS.md`.

## Sources that worked

| Source | What | Licence | Notes |
| --- | --- | --- | --- |
| [Poly Haven](https://polyhaven.com) | Models, PBR textures, HDRIs | CC0 | Scriptable: `https://api.polyhaven.com` |
| [ambientCG](https://ambientcg.com) | PBR textures (wood floors, carpet, terrazzo, marble, fabric) | CC0 | 1K to 8K; take 2K and tile at real size |
| [Sketchfab](https://sketchfab.com) | Huge model library | Per model: CC-BY, CC0, or store licences | Filter by downloadable + licence; credit CC-BY authors |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | 115 rigged human characters, 400+ animation clips on their own skeleton | MIT | No Mixamo needed; looks dated in full-screen face close-ups |
| [Kenney](https://kenney.nl) | Stylised kits | CC0 | Good for prototypes and toy styles |
| [Quaternius](https://quaternius.com) | Low-poly packs | CC0 | Same |

## Judge a download first

| Check | Keep | Reject |
| --- | --- | --- |
| Triangles (`gltf_inspect`) | Near the budget for its kind | Hundreds of thousands to millions for a prop (a 1.7M tree, a 1M sofa) |
| Download size | A few MB | 150 to 340 MB "archviz" packs: style reference only |
| Format | GLB/glTF, then `.blend`, then FBX | `.max` (V-Ray/Corona) on a Mac; FBX 6.1 ASCII (Blender cannot read it) |
| Licence | CC0, CC-BY, MIT | "No AI", "no redistribution", editorial-only, unknown |
| Look | Reads as the thing from your play camera | Needs a full re-model to fit your style |

Reject rather than decimate: decimating a million-triangle hero asset by 99% ruins it.

## Formats

| Format | Use |
| --- | --- |
| GLB / glTF | First choice |
| `.blend` | Good (open with scripts off) |
| FBX | Through Blender |
| OBJ | Loses materials and rigs |
| `.3ds` | Needs a Blender add-on |
| `.max` | Not usable on a Mac |

## Open downloads safely

1. Copy or extract into a fresh empty folder.
2. Inspect headless with scripts off: `blender -b --factory-startup --disable-autoexec --python blender_inspect.py -- file` (`blender-headless` skill).
3. Never run scripts that ship inside a download. Never open `.blend` files with auto-run on.

## Licence record (every asset, before it ships)

```text
licence_add  file=<project>/assets/licences.json  asset=models/sofa.glb
             source="Sketchfab"  url=...  author="Jane Doe"  licence=CC-BY-4.0
             changes="decimated to 4k, merged materials"
licence_list file=<project>/assets/licences.json      # flags no-redistribution, NC, missing author
credits_write file=... out=<project>/CREDITS.md
```

Known licence ids: `CC0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `CC-BY-NC-4.0`, `MIT`, `Apache-2.0`,
`Sketchfab-Standard`, `Royalty-free-no-redistribution`. Anything else is flagged "check by hand".

## Textures

- Take PBR sets (colour, normal, roughness) at 2K; tile at real-world size (a 2 m floor scan covers 2 m).
- Grade a scanned floor toward a target mean colour, keeping its grain, instead of hue-shifting it.
- Roughness for "a soft sheen, not a wet glare" on floors.
- Compress once to KTX2 from the best source. 1K -> JPEG -> WebP -> KTX2 made characters soft.

## Don't

- Don't ship an asset without a licence record and a compatible licence.
- Don't keep assets "for later" without their licence: you will forget where they came from.
- Don't use a model only because it is free; it must fit the style and the budget.
