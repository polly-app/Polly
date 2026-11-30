# Implementation Plan: office-performance-and-feel

## Overview

The work ships in four phases. Each phase ends with a measured checkpoint. Inside a phase, tasks are grouped by the file areas of the design so groups can run in parallel:

- **Group A**: `web/src/office/perf/`
- **Group B**: `web/src/office/world/`
- **Group C**: `web/src/office/characters/` and `web/scripts/assets/`
- **Group D**: `web/src/office/interior/`, `web/src/office/explore/` and native Swift

`OfficeScene.tsx` is edited only by the one "Mount phase N components" task of each phase. Those edits are one-line mounts or removals, plus the removal of the old shadow block in phase 2. Cross-group calls go through exported functions only. `interior/ride.ts` and `explore/movement.ts` are edited by Group D only.

Language: TypeScript (vitest + fast-check) for `web/`, Swift for `apps/macos`. Every property test carries the tag comment `// Feature: office-performance-and-feel, Property N: <title>` and runs at least 100 cases.

## Tasks

### Phase 1: Measurement overlay and benchmark

- [x] 1. Test tooling and brand gate
  - [x] 1.1 Add vitest, fast-check and the test script
    - Add `vitest`, `fast-check` and `@vitest/coverage-v8` to `web/package.json` devDependencies, with the script `"test": "vitest --run"`
    - Add `web/vitest.config.ts` (Node environment, `src/**/__tests__/**/*.test.ts`)
    - _Requirements: 25.4_
  - [x] 1.2 Add the brand hex grep test
    - `web/src/__tests__/brandHex.test.ts` fails if any brand hex from `brand.ts` appears in `web/src` or `web/scripts` outside `brand.ts` and `base.css`
    - _Requirements: 25.3, 1.7, 13.4_

- [x] 2. Group A: frame and render statistics
  - [x] 2.1 Implement `perf/frameStats.ts`
    - `RingBuffer`, nearest-rank `p95`, `displayRate` (1000 / median), `frameBudget` (≥ 90 Hz gives 8.3, else 16.6)
    - No React or three.js import
    - _Requirements: 1.2, 1.8, 4.5_
  - [x]* 2.2 Write property test for frame statistics
    - File `perf/__tests__/frameStats.property.test.ts`
    - **Property 1: P95 and display rate over the window**
    - **Validates: Requirements 1.2, 1.8, 4.5**
  - [x] 2.3 Implement `perf/textureMemory.ts` and `perf/renderStats.ts`
    - Pure `textureBytes(width, height, format, mips)` with a 4/3 mip factor and the per-format bytes from the design
    - `readRenderStats` reads `renderer.info` with `autoReset = false` while stats are on and resets once per frame after all passes, so shadow passes count
    - Export `registerTexture` / `unregisterTexture` for the Texture_Memory_Estimate registry, used later by Group C loaders and warmup
    - _Requirements: 1.1, 5.3, 16.3_
  - [x]* 2.4 Write unit tests for `textureBytes`
    - File `perf/__tests__/textureMemory.test.ts`; BC7/ASTC, ETC2 RGB and RGBA8 cases, with and without mips
    - _Requirements: 1.1_
  - [x] 2.5 Implement `perf/enabled.ts`
    - `perfEnabled()` reads `?perf` and the `polly.perf` `localStorage` flag; default off
    - ⌃⌥⌘P toggles the stored flag and the overlay at once; session-only toggle when `localStorage` is unavailable
    - _Requirements: 1.3, 1.4, 1.5, 25.5_
  - [x]* 2.6 Write unit tests for `perfEnabled`
    - File `perf/__tests__/enabled.test.ts`; with and without `?perf`, stored flag, chord toggle, missing `localStorage`
    - _Requirements: 1.3, 1.4, 1.5_

- [x] 3. Group A: overlay, benchmark runner and mount
  - [x] 3.1 Implement `perf/PerfOverlay.tsx`
    - DOM overlay in a portal outside the canvas, refreshed every 250 ms with `setInterval`
    - Shows Render_Stats and Display_Rate; colors only through `var(--polly-*)`; readable in both Themes
    - Report table with a Start button, a JSON `<textarea>` and a "Copy JSON" button (`navigator.clipboard.writeText` when available)
    - _Requirements: 1.1, 1.7, 1.8, 2.4, 25.1, 25.2_
  - [x] 3.2 Implement `perf/benchmarkPath.ts`
    - `benchmarkSegments(activeFloors)`: 12 s outdoor loop, walk-in through the Entrance, one Ride per unvisited Active_Floor, returning through the Lobby
    - `samplePath(seed, t, segments)` driven by Benchmark_Path time (fixed 1/120 s per tick), not wall time
    - _Requirements: 2.1, 2.2_
  - [x]* 3.3 Write property test for benchmark path determinism
    - File `perf/__tests__/benchmarkPath.property.test.ts`
    - **Property 2: Benchmark path determinism**
    - **Validates: Requirements 2.1, 2.2**
  - [x] 3.4 Implement `perf/report.ts`
    - `BenchmarkReport` and `SegmentReport` types, `buildReport`, `serializeReport` (sorted keys), `parseReport`
    - Include `dprChanges` and an optional `spans` map of per-segment CPU spans (culling, labels) recorded through an exported `recordSpan(name, ms)`
    - _Requirements: 2.3, 2.4, 6.4, 10.4, 14.5_
  - [x]* 3.5 Write property test for report round trip
    - File `perf/__tests__/report.property.test.ts`
    - **Property 3: Benchmark report round trip**
    - **Validates: Requirements 2.3, 2.4**
  - [x] 3.6 Implement `perf/BenchmarkRunner.ts` (run logic in `perf/benchmarkRun.ts`)
    - Drives the player only through `playerControl` and the `interiorStore` ride action; collects per-segment stats with `readRenderStats`
    - Sets `playerControl.locked` and `exploreInput.suspended` during a run; if either flag does not exist yet, add it in `explore/` as part of this task (the only phase 1 edit there)
    - Capture-phase Escape listener stops the run, restores both flags and shows the partial report; no backend or bridge use
    - _Requirements: 2.2, 2.3, 2.5, 2.6, 2.7, 25.5_
  - [x]* 3.7 Write unit test for benchmark Escape handling
    - File `perf/__tests__/benchmarkRunner.test.ts`; fake input target, Escape restores both flags and yields a partial report
    - _Requirements: 2.6, 2.7_
  - [x] 3.8 Implement `perf/PerfRoot.tsx` and `perf/PerfProbe.tsx`
    - `PerfRoot` (DOM, next to the canvas) holds the ⌃⌥⌘P chord and mounts the overlay only when `perfEnabled()` or a run is active; `PerfProbe` (inside the canvas) mounts the stats `useFrame` and the benchmark tick only then, and leaves `autoReset` untouched otherwise
    - _Requirements: 1.3, 1.6, 2.4_
  - [x] 3.9 Mount phase 1 components in `OfficeScene.tsx`
    - One-line mounts of `<PerfRoot />` next to the canvas and `<PerfProbe />` inside it; no logic in `OfficeScene.tsx`
    - _Requirements: 1.1, 1.6, 2.5_

- [x] 4. Group D: 120 Hz investigation
  - [x] 4.1 Add the public-API display rate method in `apps/macos/Polly/Web/WebSurface.swift`
    - While the office surface is visible on a screen with `NSScreen.maximumFramesPerSecond == 120`, run `NSView.displayLink(target:selector:)` with `preferredFrameRateRange` (min 80, max 120, preferred 120); stop it when hidden
    - Do not add private WebKit preferences; record any private method only in the design's "Decisions recorded during implementation"
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [ ] 5. Checkpoint: phase 1 baseline
  - Run `pnpm typecheck`, `pnpm test` and `make web-build`; all exit 0 (25.4)
  - Run the Benchmark_Runner in the Release_App and on the Dev_Server at full window size on the Reference_Mac; fill the "not measured" rows of the requirements Measurements table, including the Release_App baseline (3.1)
  - Measure Display_Rate with each method of the 120 Hz investigation (default config, display link) and record the cap and results in the Measurements table and the design decisions section (4.1, 4.2, 4.3)
  - Capture the 5 fixed viewpoints as "before" screenshots (3.3); smoke-run the overlay and benchmark in a Plain_Browser (25.2)
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 3.1, 3.3, 4.1, 4.2, 4.3, 25.2, 25.4_

### Phase 2: World culling, LOD, shadows and adaptive DPR

- [x] 6. Group B: culling, LOD and impostors
  - [x] 6.1 Implement `world/cull/lodSelect.ts`
    - `sphereInFrustum`, `selectLod` with 1 m hysteresis and a 2 m crossfade band outside 25 m, allocation-free `selectAll` over typed arrays
    - `selectShadowCasters(cascadePlanes, units, out)` that keeps every unit intersecting the cascade volume
    - No React or three.js import
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 7.1, 7.2, 7.3, 7.4_
  - [x]* 6.2 Write property test for frustum culling
    - File `world/cull/__tests__/visible.property.test.ts`
    - **Property 4: Culling never removes a visible unit**
    - **Validates: Requirements 6.1, 6.2, 6.5, 6.6**
  - [x]* 6.3 Write property test for LOD hysteresis
    - File `world/cull/__tests__/lod.property.test.ts`; distances clustered around boundaries
    - **Property 6: LOD by distance with hysteresis**
    - **Validates: Requirements 7.1, 7.2, 7.4, 8.3**
  - [x]* 6.4 Write property test for crossfade weights
    - File `world/cull/__tests__/crossfade.property.test.ts`
    - **Property 7: Crossfade weights**
    - **Validates: Requirements 7.3**
  - [x]* 6.5 Write property test for shadow caster selection
    - File `world/cull/__tests__/shadowCasters.property.test.ts`
    - **Property 5: Shadow casters outside the view are kept**
    - **Validates: Requirements 6.3, 11.4**
  - [x] 6.6 Implement `world/cull/chunks.ts`
    - Partition small instances into 16 m grid chunks with bounding spheres; trees and city detail stay one unit per instance
    - _Requirements: 6.1_
  - [x]* 6.7 Write unit tests for chunking
    - File `world/cull/__tests__/chunks.test.ts`; every instance lies inside its chunk sphere
    - _Requirements: 6.1_
  - [x] 6.8 Implement `world/cull/ditherMaterial.ts`
    - `onBeforeCompile` patch with a 4×4 Bayer screen-door dither driven by a per-instance fade attribute; one program per material
    - _Requirements: 7.3_
  - [x] 6.9 Implement `world/cull/registry.ts` and `world/cull/CullSystem.tsx`
    - Exported registry for Cull_Units (used by world components and later by `Character.tsx`)
    - One render hook in `scene.onBeforeRender` (`world/renderHooks.ts`), not a `useFrame`: `detailCull` gate first while Interior_Active, then `selectAll`; compact visible instances per LOD into the InstancedMesh buffers and set `count`; `frustumCulled = false`
    - Shadow-only LOD1 instanced mesh on layer `SHADOW_DYNAMIC` for units in the cascade but outside the camera frustum
    - Record culling CPU time with `recordSpan("cull", ms)` while a benchmark runs
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 8.2, 8.3_
  - [x] 6.10 Implement `world/impostors/bakeImpostor.ts` and `world/impostors/ImpostorMesh.ts`
    - 8-view octahedral atlas (256² per view) baked with the live sun direction and current Theme materials during the Loading_State
    - (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Subscribe to the Theme store; rebake one model per frame after a Theme_Switch and swap the atlas in one frame when done
    - On bake failure keep LOD1
    - _Requirements: 7.5, 7.6, 25.1_
  - [x] 6.11 Register Vegetation and city detail as Cull_Units
    - `world/Trees.tsx`, `world/Vegetation.tsx`, `world/Buildings.tsx` register with the cull registry instead of drawing one whole InstancedMesh
    - LOD1 reads the model's `MSFT_lod` mesh when present; until phase 3 provides it, LOD1 uses the LOD0 geometry (record this in the phase 2 measurements); LOD2 uses `ImpostorMesh`
    - Apply `ditherMaterial` to every LOD material
    - _Requirements: 6.1, 6.2, 7.1, 7.2, 7.3, 8.4_

- [x] 7. Group B: shadow system
  - [x] 7.1 Implement `world/shadows/cascadeFit.ts`
    - `fitCascade` (25 m Near_Zone around the camera-player midpoint, `texel <= 0.08`, player-centred fallback), `snapToTexel`, `cascadeBlend` (2.5 m band), `cascadeNeedsRender`
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 11.6, 11.7_
  - [x]* 7.2 Write property test for cascade fit and snapping
    - File `world/shadows/__tests__/cascadeFit.property.test.ts`
    - **Property 8: Cascade fit, texel size and snapping**
    - **Validates: Requirements 11.1, 11.2, 11.3**
  - [x]* 7.3 Write property test for cascade skip and blend
    - File `world/shadows/__tests__/cascadeBlend.property.test.ts`
    - **Property 9: Cascade skip and blend**
    - **Validates: Requirements 11.5, 11.6, 11.7, 13.2**
  - [x] 7.4 Implement `world/shadows/sceneChange.ts`
    - Dirty-flag scheduler as a pure state step: set by `interiorStore` exit, sun change and static geometry registration; render within 2 frames; held while Interior_Active
    - _Requirements: 8.5, 12.1, 12.2, 12.3_
  - [x]* 7.5 Write property test for static shadow scheduling
    - File `world/shadows/__tests__/sceneChange.property.test.ts`
    - **Property 10: Static shadow renders only on Scene_Change**
    - **Validates: Requirements 8.5, 12.1, 12.2, 12.3**
  - [x] 7.6 Implement `world/shadows/ShadowSystem.tsx`
    - Sun light; Shadow_Cascade 2048² rendering only layer `SHADOW_DYNAMIC`, skipped by `cascadeNeedsRender`; Static_Shadow_Map 4096² over the existing ±330 m camera on layer `SHADOW_STATIC`; both `autoUpdate = false`
    - Shared dynamic-caster dirty counter exported for characters
    - Patched `lights_fragment_begin` chunk (`world/shadows/shadowChunks.ts`) that blends cascade and static map by `cascadeBlend`; the cascade and the static map are two directional lights
    - Export cascade bounds and `cascadeBlend` lookup for Group C blob shadows; document the CSM fallback path (11.8)
    - _Requirements: 11.4, 11.5, 11.6, 11.7, 11.8, 12.1, 12.4, 25.1_

- [ ] 8. Group C: blob shadows
  - [x] 8.1 Implement `world/shadows/BlobShadows.tsx` and register characters
    - One InstancedMesh of soft discs, neutral black at 0.35 alpha (no brand hex); opacity `1 - cascadeBlend`, eased over 0.4 s
    - (Not built) Real shadow faded inversely over 0.4 s
    - Height from `surfaceHeight(x, z)` outdoors or the character's feet indoors, plus 0.01 m
    - In `characters/Character.tsx`, register position with the blob shadow registry (radius 0.45 m)
    - (Not built) Bump the dynamic-caster dirty counter on move
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 11.5, 25.1_

- [x] 9. Group A: adaptive DPR
  - [x] 9.1 Implement `perf/dprController.ts`
    - `initDpr`, `stepDpr` with 2-window lower, 3-window raise, 0.25 steps, `[1, Max_DPR]` and a 2 s hold
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.6_
  - [x]* 9.2 Write property test for Adaptive_DPR
    - File `perf/__tests__/dprController.property.test.ts`
    - **Property 11: Adaptive_DPR bounds and hysteresis**
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.6**
  - [x] 9.3 Implement `perf/AdaptiveDpr.tsx` and mount it from `PerfProbe.tsx`
    - Always-on 1 s Frame_Time ring buffer, budget from `frameBudget(displayRate)`; the ratio lives in `perf/dprStore.ts` and the Canvas reads it as `dpr={useAdaptiveDpr()}`; append `{ pathTime, from, to }` to the report while a run is active
    - Mount unconditionally inside `PerfProbe` so no `OfficeScene.tsx` edit is needed
    - _Requirements: 4.5, 14.1, 14.5_

- [x] 10. Mount phase 2 components
  - [x] 10.1 Mount phase 2 components in `OfficeScene.tsx`
    - Add `<CullSystem />` and `<BlobShadows />` (from `world/shadows/`); replace the inline `directionalLight` shadow block with `<ShadowSystem />`
    - _Requirements: 6.2, 11.1, 12.1, 13.1_

- [ ] 11. Checkpoint: phase 2 measured
  - Run `pnpm typecheck`, `pnpm test` and `make web-build`; all exit 0
  - Run the Benchmark_Runner in the Release_App on the Reference_Mac; record outdoor triangles and draw calls, Frame_P95, shadow rows and DPR changes in the "after" column; record any regression and its cause
  - Capture the 5 fixed viewpoints after the phase (LOD0 parity near the camera, impostors, shadow next to the player, window composition indoors)
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 3.2, 3.3, 3.4, 5.1, 5.2, 5.3, 6.4, 7.1, 7.5, 8.4, 11.2, 11.8, 25.1, 25.4_

### Phase 3: Asset pipeline, character detail, warmup, floor caching and BVH off the hot path

- [x] 12. Group C: asset pipeline
  - [x] 12.1 Add pipeline dependencies and the `toktx` check
    - Add `@gltf-transform/core`, `@gltf-transform/functions`, `@gltf-transform/extensions` and `meshoptimizer` to `web/package.json` devDependencies, and the script `"assets": "node scripts/assets/optimize.mjs"`
    - `web/scripts/assets/toktx.mjs`: require KTX-Software ≥ 4.3.0; otherwise print `toktx >= 4.3.0 required. Install: brew install ktx-software` and exit 1
    - _Requirements: 15.1, 15.2, 15.3_
  - [x] 12.2 Write `web/scripts/assets/manifest.json`
    - One entry per Source_Asset under `web/public/models/` with `kind`, `hero` and texture sizes per role; 2048² only for Hero_Assets
    - _Requirements: 15.5_
  - [x] 12.3 Implement `web/scripts/assets/optimize.mjs`
    - `NodeIO` with no network IO; `dedup`, `prune`, `weld`; resize by manifest; `toktx` per role with the design's ETC1S/UASTC flags and `--threads 1`
    - LOD1 via `simplify` + `MeshoptSimplifier` (ratio 0.25, error 0.01) stored with `MSFT_lod`, skipped for skinned meshes; impostor quad and atlas metadata for vegetation and city
    - `EXT_meshopt_compression` level medium; constant `asset.generator`; sorted keys; temp-file-then-rename writes into `web/public/models-opt/`; never write sources or `web/scripts/characters/`
    - Print per-asset file size and Texture_Memory_Estimate before and after
    - _Requirements: 15.4, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11, 15.12_
  - [x]* 12.4 Write unit tests for the asset pipeline
    - File `web/scripts/assets/__tests__/optimize.test.ts`; two runs on a two-asset fixture give equal SHA-256; fake old `toktx` on `PATH` exits 1; source hashes unchanged
    - _Requirements: 15.3, 15.9, 15.10_
  - [x] 12.5 Generate the Optimized_Assets
    - Run `pnpm assets` and add the output in `web/public/models-opt/`
    - Decided with the user: generated by `pnpm build` (incremental, skipped with a warning without toktx) and git-ignored, not committed
    - _Requirements: 15.4, 15.7, 15.8_

- [x] 13. Group C: loaders, warmup and preload
  - [x] 13.1 Implement `characters/loaders.ts` and bundle decoders
    - Copy the BasisU transcoder from `three/examples/jsm/libs` into `web/public/basis/`; the meshopt decoder is the three.js ES module, bundled by Vite
    - Idempotent `configureLoaders(gl)` with `KTX2Loader.setTranscoderPath("./basis/").detectSupport(gl)` and `MeshoptDecoder`; `extendGltf` for `useGLTF`; RGBA32 fallback; on decoder failure load the Source_Asset URL and log once
    - Point `avatarUrl` and catalog URLs at `models-opt/` when the optimized file exists; register loaded textures with the perf texture registry
    - _Requirements: 16.1, 16.2, 16.3, 16.5_
  - [x] 13.2 Implement `characters/warmup.ts`
    - `warmup(gl, scene, camera, roots, { sliceMs })`: `compileAsync` (fallback to sliced `gl.compile`), then `initTexture` per texture in slices of at most 4 ms per frame after the Loading_State
    - _Requirements: 17.1, 17.4_
  - [x] 13.3 Implement `characters/preload.tsx` and the Theme_Switch warmup hook
    - During the Loading_State, `useGLTF.preload` every Benchmark_Path model in the current Theme, mount them hidden and run `warmup`
    - (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Register a `beforeThemeSwitch` hook (from task 16.4) that builds and warms the new Theme's materials before the store commits
    - _Requirements: 17.1, 17.2, 17.3, 17.5_

- [x] 14. Group C: character detail tiers and labels
  - [x] 14.1 Implement `characters/detailTier.ts`
    - `tierFor(inFrustum, distance, 25)` and `shouldUpdateSkeleton(tier, sinceLastUpdate, 20)`
    - _Requirements: 9.1, 9.2, 9.3_
  - [x]* 14.2 Write property test for detail tiers
    - File `characters/__tests__/detailTier.property.test.ts`
    - **Property 12: Character tier and skeleton cadence**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4**
  - [x] 14.3 Implement `characters/labelVisibility.ts`
    - `wantLabel(distance, inFrustum, 30)` and `stepLabel(state, wantShown, dt, 0.2)`
    - _Requirements: 10.1, 10.2, 10.3_
  - [x]* 14.4 Write property test for label visibility
    - File `characters/__tests__/labelVisibility.property.test.ts`
    - **Property 13: Label visibility and fade**
    - **Validates: Requirements 10.1, 10.2, 10.3**
  - [x] 14.5 Implement `characters/LabelLayer.tsx`
    - One container over the canvas, one `div` per label via portal, `registerLabel(id, node, anchor)`; one `useFrame` writing `transform` and `opacity` only on change above 0.5 px or 0.01 alpha; `display: none` once at alpha 0
    - Record label CPU time with `recordSpan("labels", ms)` while a benchmark runs
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_
  - [x] 14.6 Wire tiers and labels into `characters/Character.tsx`
    - Gate `mixer.update` by tier with accumulated animation time; `mixer.setTime(t)` on leaving `offscreen` in the same frame
    - Far tier uses a shared +1.5 mip-bias material variant compiled during Warmup
    - Bounding sphere from bind-pose bounds + 0.3 m; group `visible` from tier; replace drei `<Html>` with `registerLabel`, keeping text, font and Brand_Token colors
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 10.1, 10.5_

- [x] 15. Group B: collider builds off the hot path
  - [x] 15.1 Extract `world/bvhBuild.ts`
    - Move the existing median-split `build` (leaf size 6) into a module with no three.js import, reused unchanged by `colliders.ts`
    - _Requirements: 19.4_
  - [x] 15.2 Implement `world/colliderQueue.ts` and its Worker
    - `enqueue(c, priority)`, `drainSync()`, `startBackground()` with `MessageChannel` tasks of at most 4 ms (`requestIdleCallback` when present), `isBuilt(mesh)`
    - Meshes over 20,000 triangles go to a Worker running `bvhBuild.ts` on a transferred `Float32Array`; main-thread sliced fallback when Workers are unavailable
    - Export a per-floor "colliders built" query for Group D
    - _Requirements: 19.1, 19.2_
  - [x] 15.3 Update `world/colliders.ts`
    - `addCollider` enqueues; `ensureBuilt` no longer builds after the Loading_State; unbuilt colliders answer from the world box (ray-AABB, box-circle) and move to the queue front
    - _Requirements: 19.2, 19.3_
  - [x]* 15.4 Write property test for BVH equivalence
    - File `world/__tests__/bvh.property.test.ts`
    - **Property 14: BVH equivalence**
    - **Validates: Requirements 19.3, 19.4**

- [x] 16. Group D: floor cache and destination readiness
  - [x] 16.1 Implement `interior/floorCache.ts`
    - Pure LRU `touch` and `evict` with 256 MB budget; Current_Floor and Lobby pinned
    - _Requirements: 18.1, 18.6_
  - [x]* 16.2 Write property test for the floor cache
    - File `interior/__tests__/floorCache.property.test.ts`
    - **Property 23: Floor cache LRU with pins**
    - **Validates: Requirements 18.1, 18.6**
  - [x] 16.3 Implement `interior/destinationReady.ts`
    - `isDestinationReady({ mounted, compiled, texturesUploaded, collidersBuilt })`
    - _Requirements: 18.5_
  - [ ] 16.4 (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Add a `beforeThemeSwitch` hook to `interior/themeStore.ts`
    - The setter awaits registered hooks, then commits; Theme values and rules unchanged
    - _Requirements: 17.3_
  - [x] 16.5 Render cached floors in `interior/Interior.tsx`
    - Render every cached key as `FloorInterior` with `shown={k === current}`; interior floors register no BVH colliders, so `collidersBuiltFor` (`interior/floorWarmup.ts`) is always true
    - Set `pending` in `interiorStore` on Floor_Entry selection and mount the destination hidden in the same call; run `warmupFloor` (the shared `warmup()`)
    - Call `markReady(level)` only when `rideReady` is true; keep the 5 s fallback; outdoors the cache holds only the lobby (and a pending floor)
    - _Requirements: 8.1, 18.1, 18.2, 18.3, 18.4, 18.5_
  - [x]* 16.6 Write unit test for cached floor arrival
    - File `interior/__tests__/floorCacheArrival.test.ts`; arriving at a cached floor constructs zero `Material` instances (spy)
    - _Requirements: 18.2_

- [ ] 17. Mount phase 3 components
  - [x] 17.1 Mount phase 3 components in `OfficeScene.tsx`
    - Call `configureLoaders(gl)` in the Canvas `onCreated`; mount `<LabelLayer />` and `<CharacterPreload />`
    - (Not built) `drainSync()` / `startBackground()` hooks; the collider queue drains in background tasks from the start
    - _Requirements: 16.1, 17.1, 19.1, 10.2_

- [ ] 18. Checkpoint: phase 3 measured
  - Run `pnpm typecheck`, `pnpm test` and `make web-build`; all exit 0
  - Run the Benchmark_Runner in the Release_App on the Reference_Mac; record character Texture_Memory_Estimate, programs compiled after the Loading_State, Long_Frames in walk-in and Rides, label CPU time and Loading_State duration in the "after" column; record any regression and its cause
  - Capture the 5 fixed viewpoints after the phase, including Hero_Asset parity in the Near_Zone and an Office_Floor
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 3.2, 3.3, 3.4, 5.4, 10.4, 16.3, 16.4, 17.2, 17.5, 18.4, 25.1, 25.4_

### Phase 4: Collision, camera, mouse input and lift

- [x] 19. Group D: collision footprints
  - [x] 19.1 Implement `interior/footprint.ts`
    - `footprintFromBounds` (rotated rectangle from Visual_Bounds after `modelKit.ts` scale and turn), signed `distanceToBox`, `pushOut`
    - _Requirements: 20.1, 20.2, 20.8_
  - [x]* 19.2 Write property test for footprints
    - File `interior/__tests__/footprint.property.test.ts`
    - **Property 15: Rotated footprint matches visual bounds**
    - **Validates: Requirements 20.1, 20.2, 20.8**
  - [x] 19.3 Register footprints from `FurnitureKit`
    - Compute footprints once per layout and register them with the movement collision set; Floor_Layout placements untouched
    - Done as layout data: `furnitureBlockers` turns each placement's Visual_Bounds (`interior/visualBounds.ts`, measured from the `modelKit.ts` fit) into `walkable.blockers` (with `angle` for free turns), so the explore controller's existing read of `layoutFor(level, seed).walkable.blockers` is the collision set; `FurnitureKit` checks the table against each loaded model in development
    - _Requirements: 20.1, 20.3, 20.6_
  - [x]* 19.4 Write property test for reachability
    - File `interior/__tests__/reachability.property.test.ts`; 0.1 m raster, obstacles inflated by Body_Radius, flood fill from the Lift door; compare placements with `layoutFor(level, seed)`
    - **Property 17: Seats and Lift_Lobby stay reachable**
    - **Validates: Requirements 20.6, 20.7**

- [x] 20. Group D: slide movement
  - [x] 20.1 Implement `explore/slide.ts`
    - `slideStep` over boxes, segments and circles; substeps of at most 0.15 m; up to 3 iterations; concave corners cancel the remainder
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5_
  - [x]* 20.2 Write property test for sliding
    - File `explore/__tests__/slide.property.test.ts`; wall angles 5° to 85°, convex and concave corners, both obstacle sets
    - **Property 18: Slide along walls and corners**
    - **Validates: Requirements 21.1, 21.2, 21.3, 21.4, 21.6**
  - [x] 20.3 Use `slideStep` in `explore/movement.ts`
    - `stepPlayer` calls `slideStep` with the interior obstacle set while Interior_Active and the outdoor set (collider walls as segments, tower footprints) otherwise
    - _Requirements: 20.3, 20.4, 20.5, 21.5, 21.6_
  - [x]* 20.4 Write property test for no penetration and no hidden margin
    - File `explore/__tests__/penetration.property.test.ts`; up to 10,000 steps of up to 0.1 s per run
    - **Property 16: No penetration and no hidden margin**
    - **Validates: Requirements 20.3, 20.4, 20.5, 21.5**

- [x] 21. Group D: camera occlusion
  - [x] 21.1 Implement `explore/occlusionEase.ts`
    - `stepOcclusion` (0.15 s critically damped ease in, non-increasing while obstructed, near-plane margin snap, 0.25 s clear hold, 0.6 s smootherstep ease out) and `isCameraOccluder`
    - _Requirements: 22.2, 22.3, 22.4, 22.5, 22.6, 22.7_
  - [x]* 21.2 Write property test for occlusion easing
    - File `explore/__tests__/occlusionEase.property.test.ts`
    - **Property 19: Occlusion easing is smooth and monotone**
    - **Validates: Requirements 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7**
  - [x] 21.3 Use occlusion easing in `explore/Explorer.tsx`, with `clearSpan` from `explore/followCamera.ts`
    - Ray test against BVH geometry of real height, filter with `isCameraOccluder`, apply `stepOcclusion`
    - _Requirements: 22.1, 22.2, 22.3_

- [x] 22. Group D: mouse look
  - [x] 22.1 Implement `explore/mouseFilter.ts`
    - `filterDelta` subtracts outstanding warp offsets and never drops an event; `smooth` exponential filter with `tau = 16.7` ms
    - _Requirements: 23.1, 23.2, 23.3_
  - [x]* 22.2 Write property test for the mouse filter
    - File `explore/__tests__/mouseFilter.property.test.ts`; event streams with random warp insertion
    - **Property 20: Mouse filter conserves user motion**
    - **Validates: Requirements 23.1, 23.2, 23.3**
  - [x] 22.3 Remove warp suppression in `apps/macos/Polly/Features/Office/MouseRecenter.swift`
    - Use `CGEventSource(stateID: .combinedSessionState)` with `localEventsSuppressionInterval = 0` before `CGWarpMouseCursorPosition`; report the warp offset `{dx, dy}` as a field on the existing recentre message (no new message type)
    - _Requirements: 23.1, 23.4, 25.5_
  - [x] 22.4 Feed `mouseFilter` from `explore/input.ts`
    - Pass native warp offsets into `filterDelta` and apply `smooth` per frame; identity under pointer lock in a Plain_Browser
    - _Requirements: 23.1, 23.2, 23.3, 23.4_

- [x] 23. Group D: smooth lift
  - [x] 23.1 Implement `interior/doorEase.ts`
    - `doorOffset` and `doorSpeed` with smootherstep `6u^5 - 15u^4 + 10u^3`
    - _Requirements: 24.1_
  - [x] 23.2 Implement `interior/rideGate.ts`
    - `rideReady(parts, floorCached)` returning `isDestinationReady(parts)`
    - _Requirements: 18.5, 24.4_
  - [x] 23.3 Use `doorEase` in `interior/Lift.tsx`
    - Door motion from `easedDoor` (smootherstep of the door's linear progress) with durations and phase times from `RIDE` unchanged
    - _Requirements: 24.1, 24.6_
  - [x] 23.4 Smooth the Ride_Camera and gate readiness in `interior/ride.ts`
    - Ride_Camera blend weight `smootherstep(clamp((rideTime - phaseStart) / phaseLength))` from Ride time; reduced motion keeps `rideSample` behavior; `RIDE` and Ride_Duration unchanged
    - `interiorStore.isReady(level)` is set only when `rideReady` is true, so the existing 2.5 s hold in `rideAdvance` covers Destination_Ready
    - _Requirements: 24.2, 24.3, 24.4, 24.5, 24.6, 18.5_
  - [x]* 23.5 Write property test for door easing and ride camera blend
    - File `interior/__tests__/doorEase.property.test.ts`
    - **Property 21: Door easing**
    - **Validates: Requirements 24.1, 24.2, 24.3**
  - [x]* 23.6 Write property test for the ride gate
    - File `interior/__tests__/rideGate.property.test.ts`
    - **Property 22: Ride gate**
    - **Validates: Requirements 18.5, 24.4, 24.6**

- [ ] 24. Checkpoint: phase 4 measured
  - Phase 4 mounts nothing new, so its designated `OfficeScene.tsx` task is empty; if wiring turns out to be needed, it goes into one task added here and no other
  - Run `pnpm typecheck`, `pnpm test` and `make web-build`; all exit 0
  - Run the Benchmark_Runner in the Release_App on the Reference_Mac; record the plant blocked area, Ride Long_Frames and Frame_P95 in the "after" column; record a Frame_Time trace comparison of native recentre versus Plain_Browser pointer lock (23.4); record any regression and its cause
  - Capture the 5 fixed viewpoints after the phase
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 3.2, 3.3, 3.4, 5.1, 5.2, 5.4, 20.4, 23.4, 25.1, 25.2, 25.4_

- [x] 25. Group D: HQ approach (lobby seen through the entrance, no walk-in hitch)
  - [x] 25.1 Implement `interior/approach.ts`
    - `nearLobby` with hysteresis (camera within 50 m of the lobby centre shows it, beyond 58 m hides it), `approachStep` ordering (lobby revealed before the glass opens, glass shut before the lobby hides), `approachStore` and the `lobbyGlass` uniform; driven per frame by `InteriorRuntime`
    - _Requirements: 17.4, 18.2_
  - [x] 25.2 Implement `interior/reveal.ts` and use it in `interior/Interior.tsx`
    - Seen from outside, the lobby shows once its warm-up has compiled it, a few materials per frame with frustum culling off for that frame, so every part is first-drawn on the plaza and the door crossing first-draws nothing; it casts no sun shadow while seen from outside
    - _Requirements: 17.4, 18.2_
  - [x] 25.3 See-through lobby glazing in `world/glass.ts`
    - The HQ's curtain-wall material is blended (one, one minus source alpha); the lobby band and porch drop the painted rooms and let the lobby through as `lobbyGlass` opens; other towers unchanged
  - [x] 25.4 Implement `world/probeSkip.ts`
    - Reflection-probe renders skip the interior and skinned characters (a cube target needs its own untone-mapped programs)
  - [x]* 25.5 Write unit tests for the approach, the reveal and the probe skip
    - Files `interior/__tests__/approach.test.ts`, `interior/__tests__/reveal.test.ts`, `world/__tests__/probeSkip.test.ts`

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. They are still listed in the dependency graph.
- Each phase is shippable on its own. Phase 2 LOD1 falls back to LOD0 geometry until phase 3 adds `MSFT_lod` meshes.
- `OfficeScene.tsx` is touched only by tasks 3.9, 10.1 and 17.1. `Character.tsx` is touched by 8.1 (phase 2) and 14.6 (phase 3). `PerfRoot.tsx` and `PerfProbe.tsx` are created in 3.8; `PerfProbe.tsx` is extended in 9.3.
- Test files are named per property, so test tasks in the same wave never share a file.
- Checkpoint measurements go into the Measurements table of `requirements.md` and into "Decisions recorded during implementation" in `design.md`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.5", "3.2", "3.4", "4.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "2.3", "2.6", "3.3", "3.5"] },
    { "id": 2, "tasks": ["2.4", "3.1", "3.6"] },
    { "id": 3, "tasks": ["3.7", "3.8"] },
    { "id": 4, "tasks": ["3.9"] },
    { "id": 5, "tasks": ["6.1", "6.6", "6.8", "7.1", "7.4", "9.1"] },
    { "id": 6, "tasks": ["6.2", "6.3", "6.7", "6.10", "7.2", "7.5", "7.6", "9.2", "9.3"] },
    { "id": 7, "tasks": ["6.4", "6.5", "6.9", "7.3", "8.1"] },
    { "id": 8, "tasks": ["6.11", "10.1"] },
    { "id": 9, "tasks": ["12.1", "12.2", "13.2", "14.1", "14.3", "15.1", "16.1", "16.3", "16.4"] },
    { "id": 10, "tasks": ["12.3", "13.1", "14.2", "14.4", "14.5", "15.2", "16.2"] },
    { "id": 11, "tasks": ["12.4", "12.5", "13.3", "14.6", "15.3", "16.5"] },
    { "id": 12, "tasks": ["15.4", "16.6", "17.1"] },
    { "id": 13, "tasks": ["19.1", "20.1", "21.1", "22.1", "22.3", "23.1", "23.2"] },
    { "id": 14, "tasks": ["19.2", "19.3", "20.2", "21.2", "21.3", "22.2", "22.4", "23.3"] },
    { "id": 15, "tasks": ["19.4", "20.3", "23.4"] },
    { "id": 16, "tasks": ["20.4", "23.5", "23.6"] }
  ]
}
```
