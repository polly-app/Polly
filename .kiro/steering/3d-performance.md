---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/world/**", "web/src/office/interior/**", "web/src/office/characters/**", "web/src/office/perf/**", "web/src/office/OfficeScene.tsx", "web/scripts/assets/**"]
---

# 3D world: performance

Budgets, the rules that came out of the perf work, traps we already hit, and open issues. Numbers as of 2026-11-18; re-measure before treating them as current. The fullest record is `.kiro/specs/office-performance-and-feel/design.md` ("Decisions recorded during implementation"). How to measure: `#3d-verification`.

## Budgets

| Item | Budget |
| --- | --- |
| Outdoors | <= 150 draw calls, <= 1.5M triangles a frame, **counted across all passes incl. shadows and probes** |
| Indoors | ~100 to 200 calls, up to ~2.8M triangles (office floor ~2.1 to 2.3M is fine; heavy floors < 3.5M) |
| Frame P95 | <= 8.3 ms at 120 Hz, <= 16.6 ms at 60 Hz |
| Long frames (> 50 ms) | Zero at walk-in, on rides, on theme switch |
| Shader programs after load | Zero. Reuse existing materials or pre-warm |
| Main-thread work after load | Sliced at <= 4 ms a frame |
| Loading screen growth | <= 1.5 s |
| Cull + LOD CPU | <= 1 ms a frame. Labels <= 0.5 ms for 20 |
| Shadow texel near player | <= 8 cm |
| Character texture memory | <= 325 MB |
| Kit triangles per type | Enforced by a test |
| Downloads (guidance, not enforced) | Tree < ~10k tris, desk/chair < 5k, small prop < 2k, textures <= 2K |

Final integrated benchmark (M5, 1440x813, scale 2): outdoor 133 -> 94 calls, 29.2M -> 0.98M triangles, worst frame 53 -> 26 ms. Walk-in 226 -> 135 calls, worst frame 418 -> 35 to 156 ms, programs 32 -> 1. Ride-1 311 -> 178 calls, 8.6M -> 2.8M triangles.

## Rules

1. **Count every pass.** `gl.info.autoReset = false`, reset once a frame. Shadow and probe passes are real cost.
2. **Cull per instance.** An InstancedMesh spanning the island has one bounding sphere and is never culled. Per-unit frustum culling runs in `scene.onBeforeRender` (`web/src/office/world/renderHooks.ts`), not `useFrame`, so it sees the final camera before three.js culls and draws shadows.
3. **LOD by distance** (`world/cull/`, `world/impostors/`). LOD0 inside 25 m. Trees: LOD1 25 to 150 m, octahedral impostors beyond. Bushes and rocks: LOD1 to 90 m, LOD2 beyond. 2 m Bayer-dither crossfade, 1 m hysteresis.
4. **Static things get static treatment.** Static shadow map re-rendered only on a scene change; sky env captured once (and on theme switch); canvas textures redrawn only on change.
5. **Shadows** (`world/shadows/`): fitted 2048 cascade over 80 m (3.9 cm texels, texel-snapped), static 4096 island map, blended over 2.5 m. Characters outside the cascade get blob shadows. Plants cast into the static map only.
6. **No `transmission` / physical glass in the world.** It adds a full scene pass (a wall clock cost one every visible frame). Use a standard material with env reflections. The tablet's small clearcoat layer is fine.
7. **No new live lights for fixtures.** Bake their light or use emissive meshes.
8. **Warm up before showing.** `compileAsync` then `initTexture`, in 4 ms slices (`characters/warmup.ts`, `interior/ModelPrewarm.tsx`). `compileAsync` does **not** cover an object's first draw (pipeline and vertex state): pre-mount hidden, then reveal a few materials a frame, each force-drawn once (`interior/reveal.ts`, `approach.ts`).
9. **Never create device resources on an interaction frame.** `AudioContext` at startup, big textures pre-uploaded, images `img.decode()`d before upload.
10. **Cache GLBs per URL** (`AssetGLTFLoader`). R3F `useLoader` caches per input array and once parsed one GLB twice, doubling its textures.
11. **Keep one warmed material set per avatar alive**, so disposing a floor's agents doesn't free their programs. Measure each rig once (`characters/rigTemplate.ts`).
12. **Theme switches swap textures and uniforms only.** Same defines in both themes, so nothing recompiles.
13. **Nothing runs per frame for a closed view.** Effects mount only while they play; distance-gate residents (70 m for department residents); 5 Hz timers for proximity prompts, not `useFrame`.
14. **Merge or instance repeated small things.** All 12 free-tower signs are 3 calls; solid plaza parts merge into the HQ mesh; wall screens share one texture; teleport dust is 14 instanced quads in one call.
15. **Reuse the tower kit** (`world/towerKit.ts`, `towerSolidMaterial()`) for outdoor dressing, so no new shader compiles. Department dressing cost 344 triangles in 4 calls.
16. **Floors stay mounted and hidden**, not unmounted. LRU with a 256 MB texture budget (~4 floors), lobby and current floor pinned, one Suspense boundary per floor.
17. **Slice heavy CPU work.** Collider BVH in 4 ms MessageChannel slices (`world/bvhBuild.ts`, `colliderQueue.ts`); WKWebView has no `requestIdleCallback`. Unbuilt colliders answer from their bounding box. A Worker takes meshes over 20k triangles.
18. **Characters by tier** (`characters/detailTier.ts`). Near: skeleton every frame. Far: 20 Hz and textures 1.5 mips lower. Off-screen: no updates, animation time still advances. One `LabelLayer` for all labels, hidden past 30 m (no per-label drei `<Html>`).
19. **Reflection probes skip** the interior and characters and render the farthest LOD (`world/probeSkip.ts`).
20. **Adaptive DPR** (`perf/dprController.ts`, `AdaptiveDpr.tsx`, `dprStore.ts`). Starts at min(2, devicePixelRatio), steps 0.25, floor 1.0. Lowers only on **dropped frames** against a budget from the refresh rate (snapped to 60 or 120 Hz). Waits 20 s after start, backs off after each lowering.
21. **Any new loop, effect or always-on object needs its cost measured** against the budgets above before it ships.

## Feel (movement and camera)

- Blockers come from real visual bounds with rotated footprints (`explore/visualBounds.ts`, `footprint.ts`), not nominal boxes plus margin (that made invisible walls).
- Round 0.3 m body with a bounded slide solver (`explore/slide.ts`).
- Camera occlusion springs in over ~0.15 s and out over ~0.6 s, ignoring furniture under 1.2 m tall or 0.3 m wide.
- Mouse filter `LOOK_TAU` 16 ms. Lift doors eased, not linear.

## What we tried and what changed

| First plan | What happened | Now |
| --- | --- | --- |
| Trees: 18 to 35k tris, ~450 instances, no LOD, one InstancedMesh | 29.2M triangles outdoors, all drawn and all in the shadow map | Per-instance cull, LOD1, impostors |
| One 4096 PCFSoft map over +-330 m, every frame | Costly and blurry (16 cm texels) | Cascade + static map |
| DPR `[1,2]` | ~7M pixels a frame on Retina | Adaptive DPR on dropped frames |
| DPR v1 on P95 > 16.6 ms | Vsynced 60 Hz has P95 16.7 to 16.9 ms, so DPR fell to 1.0 at a steady 60 fps | Trigger on dropped frames |
| Refresh rate from the fastest 10% of frames | Read 95 Hz on a 60 Hz screen | Snap to 60 or 120 Hz |
| Edge-collapse LOD on trees | Can't reduce disjoint leaf cards | Keep a seeded 30% of leaf clusters scaled by 1/sqrt(0.3); bark clustered on a 15 cm grid |
| Impostors v1 | Greener and brighter than LOD1 | Recalibrated from screenshots to within ~1/255 |
| three's CSM / SunLight addons | Re-render every frame, no static map | Own `world/shadows/` |
| Unmount floors on each ride | Re-clone characters, recompile: 1.25 s freeze | Floor cache, kept mounted |
| Tower probes drawing the full scene | 6 x 29M triangles each; 3.3 s hitch ~7 s after load | Probe skip |
| `AudioContext` on floor pick, rig measured per agent | ~94 ms and ~30 ms per agent on the first ride | Created at startup, rig template |
| Lightmap decode on first upload | 280 ms walk-in hitch | `img.decode()` first |
| Push-out-only movement | ~5 mm jitter a frame in corners | Slide solver |
| Wider camera look-ahead ring | More jumps, not fewer | Dropped |

## Open issues (2026-11-18)

- **Budget drift, not investigated.** 2026-11-17 benchmark: outdoors 182 calls / 1.71M tris, walk-in 211 calls, textures 1.75 to 1.93 GB. Maybe new content, maybe `models-opt/` not built in that checkout. Needs its own pass.
- **Doorway.** Within ~27 m of the HQ doors: ~193 calls, 1.56M tris (the revealed lobby adds draws).
- **Cascade re-renders every frame outdoors** (~33 calls, 0.33M tris): `markDynamicCasterMoved()` in `web/src/office/world/shadows/cascadeState.ts` has no caller.
- **Unmounted floors still hitch** 100 to 400 ms on first ride or teleport (React mount). Idea: pre-mount the likely next floor while idle in the lobby.
- **First department-tower entry** ~380 ms (~100 ms re-entry), hidden behind a fade.
- **No real-display numbers.** ProMotion 120 Hz and the real WKWebView were never measured; everything is headless Chrome.
- **Missing `toktx` falls back silently** to uncompressed source models with one warning.
- **Not built:** build-time per-asset budgets, quality tiers for weaker Macs.

## Do not

- Do not use `transmission`, add live lights for fixtures, or add a per-frame `useFrame` for something that is closed or far.
- Do not compile a shader after load, or create textures, audio or decodes on an interaction frame.
- Do not unmount floors to save memory; use the cache.
- Do not trust a perf number that excludes shadow and probe passes.
- Do not loosen a budget to make a change pass without the owner agreeing.
