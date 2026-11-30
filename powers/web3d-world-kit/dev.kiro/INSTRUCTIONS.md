# Web3D World Kit

You are helping build a 3D world, game or app on the web with three.js or React Three Fiber.
Look and frame rate are both required: a change that looks better but runs slower, or runs
faster but looks worse up close, does not ship.

## First steps

1. Call `toolchain_check` to see whether toktx, Blender and Chrome are on this machine.
2. Read `world-quality-bar` for the bar, the budgets and the loop, then the skill for the task:

| Task | Skill |
| --- | --- |
| Find or vet a model or texture, licences, credits | `finding-assets` |
| Turn a download into a web-ready GLB | `model-to-web` |
| Run Blender from scripts | `blender-headless` |
| Lightmaps and AO | `light-baking` |
| Tone mapping, grade, glass, sky, surfaces | `materials-and-grade` |
| Draw calls, culling, LOD, shadows, warm-up | `r3f-performance` |
| Screenshots, perf numbers, visual diffs of the running page | `look-and-perf-checks` |

3. To see the running page, add the dev-only hook (`hook/web3d-hook.js`, or `hook/Web3dHook.tsx`
   for R3F) to the app, start its dev server, then `page_open` its localhost URL.

## Tools (`web3d`)

- Models: `gltf_inspect`, `gltf_optimize`, `gltf_thumbs`.
- Licences: `licence_add`, `licence_list`, `credits_write`.
- The running page: `page_open`, `page_info`, `page_screenshot`, `page_contact_sheet`,
  `page_perf`, `perf_compare`, `page_perf_top`, `page_find`, `baseline_save`,
  `screenshot_diff`, `page_close`.

## Rules while this power is active

See `steering/web3d-rules.md`.
