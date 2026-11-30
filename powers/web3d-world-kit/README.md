# web3d-world-kit

A Kiro Power for building 3D worlds, games and apps on the web with three.js and React Three
Fiber. Lessons come from building [Polly](https://github.com/polly-app/Polly), a 3D island office that runs in a Mac app.

## Install

Kiro: **Powers** panel, **Add Custom Power**, then:

- **Import power from GitHub**: `https://github.com/polly-app/Polly/tree/main/powers/web3d-world-kit`, or
- **Import power from a folder**: a local clone's `powers/web3d-world-kit`.

The MCP server needs Node.js 22+. On first start it installs its dependencies (about 85 MB)
into the power's data folder. Optional: Google Chrome (thumbnails and page tools), Blender
(cleaning and baking), [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases)
`toktx` (KTX2 textures; without it, WebP). `toolchain_check` says what is found.

## Skills

| Skill | For |
| --- | --- |
| `world-quality-bar` | The bar, budgets per device, the working loop, when three.js is right |
| `finding-assets` | Poly Haven, ambientCG, Sketchfab, Rocketbox; licences; safe downloads |
| `model-to-web` | Download to web-ready GLB: clean, units, origin, decimate, meshopt, KTX2 |
| `blender-headless` | Blender from scripts with autoexec off; inspect and clean-export scripts |
| `light-baking` | Lightmaps and AO from Cycles into three.js; a bake script |
| `materials-and-grade` | PBR Neutral plus a grade, light values, surfaces, glass, sky |
| `r3f-performance` | 20 rules: passes, culling, LOD, shadows, warm-up, DPR |
| `look-and-perf-checks` | The hook and the page tools: screenshots, perf, diffs |

## MCP tools (`web3d`)

| Tool | Does |
| --- | --- |
| `gltf_inspect` | Triangles, draw calls, materials, textures and GPU memory, size, pivot, warnings vs budget |
| `gltf_optimize` | dedup, prune, weld, simplify, textures once to KTX2 (or WebP), meshopt |
| `gltf_thumbs` | Four views of a model on a floor, one PNG |
| `licence_add`, `licence_list`, `credits_write` | One licence record per asset; problems flagged; CREDITS.md |
| `toolchain_check` | toktx, Blender, Chrome |
| `page_open`, `page_info`, `page_close` | Your localhost (or `*.localhost`) page in headless Chrome on this GPU |
| `page_screenshot`, `page_contact_sheet` | Pictures from held cameras |
| `page_perf`, `perf_compare`, `page_perf_top` | Frame time, calls and triangles over every pass, who draws most |
| `page_find`, `baseline_save`, `screenshot_diff` | Find objects, visual regression |

The page tools need `hook/web3d-hook.js` (plain three.js) or `hook/Web3dHook.tsx` (R3F) in
your app's dev build.

## Tested (2026-12-01, macOS, Apple M5, Chrome 158, Blender 5.3, toktx 4.4.2)

| What | How |
| --- | --- |
| All MCP tools | `cd mcp && npm test`: 6 end-to-end tests through a real MCP client, on a generated model and `mcp/test/demo.html` |
| First-run install | `start.sh` from a read-only copy with no `node_modules`, twice |
| `blender_inspect.py`, `blender_clean_export.py` | On the generated model (cm units, floating origin, shared meshes) |
| `bake_lightmap.py` | Lightmap at 256 px, 32 samples; AO mode |

Not tested: Windows and Linux, the R3F wrapper inside a real R3F app (the plain hook was), the
three.js lightmap snippet in `light-baking`, and bakes of full rooms at 512 samples.

## License

MIT
