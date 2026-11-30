---
name: "r3f-performance"
description: "Make a three.js or React Three Fiber world fast without making it uglier: count every pass, per-instance culling, distance LOD and impostors, cascaded and static shadows, merging and instancing, shader warm-up, no work on interaction frames, adaptive pixel ratio, and slicing CPU work. Use when a 3D scene is over its draw-call, triangle or frame-time budget, stutters on load or on entering an area, or before adding anything always-on."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Performance in three.js and R3F

## Overview

Polly's island went from 29.2M to 0.98M triangles outdoors, 133 to 94 draw calls, worst frame
53 to 26 ms; walking into a building from a 418 ms worst frame to 35 to 156 ms, shader programs
compiled on the way from 32 to 1. These are the rules that did it. Measure first with
`page_perf` and `page_perf_top` (`look-and-perf-checks`).

## Rules

### Measure honestly
1. **Count every pass.** `renderer.info.autoReset = false` and reset once a frame (the hook does). Shadow and probe passes are real cost.
2. **Any new loop, effect or always-on object gets measured against the budget before it ships.**

### Draw less
3. **Cull per instance.** One InstancedMesh spanning the map has one bounding sphere and is never culled. Cull units yourself in `scene.onBeforeRender` (after the camera moved, before three.js culls and draws shadows), not in `useFrame`.
4. **LOD by distance.** Full detail near (Polly: 25 m). Trees: LOD1 25 to 150 m, impostors beyond. Small props: LOD1 to 90 m. Crossfade over ~2 m with a dither, 1 m hysteresis.
5. **Merge or instance repeated small things.** 12 signs became 3 calls; solid plaza parts merged into the building mesh; teleport dust is 14 instanced quads in one call.
6. **Reuse materials** so new dressing compiles no new shaders (dressing a building cost 344 triangles in 4 calls).
7. **Reflection probes skip** interiors and characters and draw the farthest LOD.

### Shadows
8. **Fitted cascade near the player plus a static map for the rest.** Polly: 2048 cascade over 80 m (3.9 cm texels, texel-snapped), static 4096 map re-rendered only on scene change, blended over 2.5 m. One 4096 PCF map over the whole island was blurry (16 cm texels) and costly.
9. **Blob shadows** for characters outside the cascade. Plants cast into the static map only.
10. **No new live lights for fixtures:** bake them or use emissive meshes (`light-baking`).

### No hitches
11. **Warm up before showing:** `renderer.compileAsync(scene, camera)` then `initTexture`, in ~4 ms slices. compileAsync does not cover an object's first draw: pre-mount hidden, then reveal a few materials a frame.
12. **Never create device resources on an interaction frame:** AudioContext at startup, big textures uploaded early, images `decode()`d before upload.
13. **Cache GLBs per URL.** R3F `useLoader` caches per input array; one GLB was parsed twice and doubled its textures.
14. **Keep areas mounted and hidden** with an LRU and a texture budget instead of unmounting (remount plus recompile cost a 1.25 s freeze).
15. **Slice heavy CPU work** (collider BVH) into ~4 ms pieces with MessageChannel; send meshes over 20k triangles to a Worker. WKWebView has no `requestIdleCallback`.

### Nothing for closed or far things
16. **Nothing runs per frame for a closed view.** Mount effects only while they play; 5 Hz timers for proximity prompts instead of `useFrame`; distance-gate far characters.
17. **Characters by tier:** near every frame, far at 20 Hz with lower texture mips, off-screen no updates (animation time still advances). One label layer for all name tags, hidden past 30 m (not one drei `<Html>` per label).
18. **Static things get static treatment:** static shadow map, sky env captured once, canvas textures redrawn only on change.

### Pixels
19. **Adaptive DPR on dropped frames,** not on P95. Start at min(2, devicePixelRatio), step 0.25, floor 1.0, wait 20 s after start, back off after each change. Snap the refresh rate to 60 or 120 Hz. A vsynced 60 Hz screen has P95 16.7 to 16.9 ms, so a P95 trigger dropped DPR to 1 at a steady 60 fps.
20. **No `transmission`:** a full extra scene pass.

## What we tried and what changed

| First plan | What happened | Now |
| --- | --- | --- |
| Trees: 18 to 35k tris, ~450 instances, one InstancedMesh, no LOD | 29.2M triangles, all in the shadow map | Per-instance cull, LOD1, impostors |
| Edge-collapse LOD on trees | Cannot reduce disjoint leaf cards | Keep a seeded 30% of leaf clusters, scaled by 1/sqrt(0.3) |
| Impostors v1 | Greener and brighter than the mesh | Calibrated from screenshots to ~1/255 |
| three's CSM addon | Re-renders every frame, no static map | Own cascade + static map |
| Probes drawing the full scene | 6 x 29M triangles; 3.3 s hitch | Probe skip list |
| Lightmap decoded on first upload | 280 ms hitch on walk-in | `img.decode()` first |
| Refresh rate from the fastest frames | Read 95 Hz on a 60 Hz screen | Snap to 60/120 |

## Find the cost

```text
page_perf      view=<fixed view> target=laptop name=before
page_perf_top  by=object          # who draws the most
page_perf_top  by=geometry        # many objects, one geometry: instance them
page_perf_top  by=material        # many draws, one material: merge them
```

Shadow share is listed per row: a big shadow share means the object should not cast, or cast
into a static map only.

## Don't

- Don't trust a number that leaves out shadow and probe passes.
- Don't compile a shader after load or create textures on an interaction frame.
- Don't add a `useFrame` for something closed or far away.
- Don't loosen a budget to make a change pass.
