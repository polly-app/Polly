---
inclusion: auto
name: 3d-verification
description: How to check 3D work in Polly before calling it done - screenshots and contact sheets, frame time and triangle counts, the test gates, and how to run several 3D tasks in parallel. Use when verifying, measuring or reviewing changes to the 3D world, interiors, characters, lighting or models.
---

# 3D world: verification and working process

How to check 3D work, the test gates, and how to run parallel 3D work. Budgets: `#3d-performance`.

## Look before and after

- Take a "before" screenshot first. Compare at the same viewpoints after.
- Check close-ups at eye level, not only World view. The owner sends close-ups of defects. Vases and booths were checked only from above and problems got through.
- Screenshot scripts need retries: wait until the scene is inside, keep the player avatar out of the shot.

## Perf overlay and benchmark

- Overlay: `?perf` on the dev server, or Ctrl+Opt+Cmd+P in the app. Shows fps, P95, draw calls and triangles across all passes, texture MB, programs, display rate, DPR, and an "In: HQ / department tower" choice.
- Benchmark: deterministic, seed 1, outdoor -> walk-in -> ride per floor. Run it twice. Give start-up ~40 s to settle.
- **Trust counts over fps on a busy machine.** Draw calls, triangles, programs compiled, first draws and texture bytes are deterministic. Frame times are not when the GPU is shared.

## Traps when measuring

| Trap | Effect | Do instead |
| --- | --- | --- |
| Hidden browser pane | rAF throttled to ~1 fps; R3F won't mount with no canvas size; fake 1 to 2 s "hitches" | `PerformanceObserver({type: 'longtask'})` to tell real stalls, or headless Chrome over CDP |
| Shared debug port | One driver talked to another's browser | Unique port per run; kill leftover browsers |
| Vite HMR | Stale and duplicate module instances | Restart Vite before measuring |
| Case-insensitive Vite import cache | `./Decor` vs `decor.ts` both resolve | Match file case exactly |
| Editing files mid-benchmark | Reloads skew numbers | Don't |
| Machine saturated (load 150 to 350) | Tests time out, frame times meaningless | Fewer parallel builds and dev servers |

Headless Chrome setup: real GPU (ANGLE Metal), `--disable-gpu-vsync --disable-frame-rate-limit`, DPR pinned at 2.

**Real-device checks are still owed.** The WKWebView app (`make run`) on a ProMotion display was never measured. Say so whenever a result is headless-only.

## Dev hooks

- `window.__explore`
- `__interior.photo()`, `__interior.renderStats()`, `__interior.dumpBounds()`
- Dev panel buttons: Walk in, Floor N, CEO, theme.

## Test gates

- fast-check property tests (>= 100 cases) for culling, LOD, cascade fit, DPR, BVH equivalence, collision and the floor cache.
- Stale-bake test (`bake.lightmap.test.ts`).
- Kit triangle budgets.
- Brand-hex gate.
- **HQ-pinned numbers must never be edited to make a change pass.** When the interior was generalised to towers, all 29 stayed unchanged.
- `cd web && pnpm test`, `pnpm typecheck`, and `make web-build` before calling it done.

## Parallel work

- **Split by file ownership.** Declare shared hotspots up front and give each one owner:
  - `Buildings.tsx`, `towerKit.ts`, the cull `registry.ts`
  - `furnitureKit.ts`, `FurnitureKit.tsx`, `palette.ts`
  - `FloorShade.tsx`, `furnitureStamps.json`, `specialLayout.ts`, spec `design.md` files
- **Map every requested item to one owner** and check coverage at merge. Cross-cutting items (plant pots across floors, finishes) fall between streams.
- **Measure combined cost after merging.** Streams measured alone hide the total (plaza + entrance at the HQ front was never measured together).
- **One bake after all merges.** Don't commit bakes per branch.
- Private Vite `cacheDir` per worktree, `--strictPort` with a free port.

## Finishing a round

- Merge to main, test, push.
- 2 to 3 meaningful commits per job, not one per task.
- Tick `.kiro` spec tasks in the same commit as the code, include the specs, and tick only what was verified.
- No tool attribution anywhere (docs, comments, commits).
- Report in plain language: what changed, before/after numbers, and what was **not** verified.
