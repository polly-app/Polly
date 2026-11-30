---
name: "blender-headless"
description: "Run Blender from scripts, headless and safely, for web 3D work: inspect any model file, clean and export a web-ready GLB (apply transforms, units, origin, decimate), and iterate with preview renders. Use when an agent or build script must open, fix or export models with Blender."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Blender, headless

## Overview

Every Blender run from an agent or a build goes through the same safe command:

```bash
blender -b --factory-startup --disable-autoexec --python <script.py> -- <args>
```

| Flag | Why |
| --- | --- |
| `-b` | No window |
| `--factory-startup` | Ignore the user's startup file and add-ons |
| `--disable-autoexec` | Never run Python embedded in a `.blend` (downloads can carry scripts) |
| `--` | Everything after it goes to your script, not Blender |

Scripts here print one line starting with `W3D_JSON ` so callers can parse the result:
`... | grep '^W3D_JSON ' | cut -c10-`.

## Scripts (tested with Blender 5.3)

| Script | Does |
| --- | --- |
| `scripts/blender_inspect.py` | Triangles, sizes, unapplied transforms, materials, modifiers, UV sets, warnings |
| `scripts/blender_clean_export.py` | Keep meshes, split shared meshes, apply transforms, scale, origin to bottom centre, decimate, export GLB |

```bash
blender -b --factory-startup --disable-autoexec --python scripts/blender_inspect.py -- download.fbx
blender -b --factory-startup --disable-autoexec --python scripts/blender_clean_export.py -- \
  download.fbx clean.glb --height 0.75 --decimate 0.4 --keep "Seat,Frame"
```

`.blend` files open with `use_scripts=False` as well.

## Preview loop

The fastest way to fit a pose, a crop or a placement: render a few views from the app's own
camera, tile them into one contact sheet, look, change, repeat. For a finished GLB use the
`gltf_thumbs` tool (4 views with a floor at y=0); inside the running app use
`page_contact_sheet`.

## Things learned the hard way

| Trap | Fix |
| --- | --- |
| Shared meshes cannot take applied transforms ("Cannot apply to a multi user") | `make_single_user(object=True, obdata=True)` first (the clean script does) |
| Unapplied rotation | Apply before export; a laptop screen came out flipped |
| Centimetre files | Scale from a known real dimension; stretch along length only if needed |
| glTF materials import as metallic 1 when the file sets no metallic | Check metallic before baking; metal bakes black |
| UV packing with `margin_method="FRACTION"` silently leaves dense meshes unpacked | Use the default margin method |
| Inside-out models bake black AO | Bake with faces flipped too, keep the brighter texel |
| The first Cycles bake on Metal sits at 0% CPU for 10 to 20 min | It is compiling kernels; don't kill it |
| GPU and CPU together | ~10x slower bakes; GPU alone |

## Don't

- Don't open downloads without `--disable-autoexec`.
- Don't run two heavy Blender jobs at once on a laptop; bakes and test suites fight for the GPU.
- Don't keep Blender-only effects (modifiers, procedural textures) you need in the app: apply or bake them.
