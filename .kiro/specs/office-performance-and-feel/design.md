# Design Document: office-performance-and-feel

## Overview

This design makes the 3D office render faster and feel smoother. It does that by choosing what is drawn, how often it is redrawn and at what detail. Quality near the camera stays the same. The work is split into four phases (see requirements Introduction). Each phase ships on its own and is measured with the Benchmark_Runner from phase 1.

The design rests on one rule: **every decision that varies with input is a pure TypeScript function**. React components and native code only feed those functions inputs and apply their outputs. That makes the decisions testable with vitest and fast-check without a renderer, and keeps per-frame cost easy to measure.

### Findings from the code (values the requirements asked design to confirm)

| Question | Finding | Consequence |
| --- | --- | --- |
| BVH library in `world/colliders.ts` | No library. A hand-written median-split BVH (`build`, leaf size 6) over world-space triangles. `addCollider` registers a mesh with a world box and `bvh: null`. `ensureBuilt` builds synchronously on first query, and queries within 40 m (`BUILD_NOW_RADIUS2`) build on the spot. | That on-demand build is the hot-path stall. Requirement 19 replaces it with a build queue and a box fallback. The `build` function is kept and reused, so results stay identical (Property 14). |
| `<Html>` labels in `characters/Character.tsx` | `Character` takes `label?: ReactNode` and renders it through drei `<Html>`, one DOM node per character, positioned by drei every frame. Meshes set `frustumCulled = false`, and each character owns an `AnimationMixer`. | Labels move to one shared `LabelLayer` (Requirement 10). Characters get a detail tier that gates the mixer update (Requirement 9). |
| Floor mount in `interior/Interior.tsx` | `Interior` mounts one `FloorInterior key={floorKey(level, seed, theme)}` at a time. A ride changes `level`, so React unmounts the old floor and mounts the new one, which rebuilds materials, clones characters and compiles programs. `ReadyProbe` calls `interiorStore.markReady(level)` after the Suspense content mounts. A 5 s fallback marks the floor ready anyway. | The Floor_Cache keeps several `FloorInterior` subtrees mounted and hides the inactive ones (Requirement 18). "Ready" is widened inside `markReady`'s caller, so `rideAdvance` keeps its single 2.5 s hold. |
| Theme store and the outdoor world | (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) `Interior` reads `useTheme()`. Not confirmed whether outdoor `world/*` components subscribe. | Impostor rebake and Static_Shadow_Map re-render subscribe to the Theme store directly, so they are correct whether or not the outdoor world restyles. |
| Shadow setup in `OfficeScene.tsx` | One `directionalLight` with `castShadow`, `shadow-mapSize` 4096², an orthographic camera of ±330 m (`SHADOW_EXTENT`), re-rendered every frame. | Replaced by `ShadowSystem` in `world/shadows/` (Requirements 11 to 13). |
| Perf_Overlay opt-in in the Release_App | `PollySchemeHandler` and `WebSurfaces` load `polly://app/office.html` without a query string. A URL parameter would need native changes. | Release opt-in is a key chord stored in `localStorage` (below). No native change and no bridge message. |

### Release_App opt-in for the Perf_Overlay (Requirement 1.5)

- The web page listens for **⌃⌥⌘P** (Control-Option-Command-P). The chord toggles the key `polly.perf` in `localStorage` and toggles the overlay at once.
- The flag persists across launches of the same WKWebView data store, so a developer turns it on once.
- `?perf` (Dev_Server, Plain_Browser) and the stored flag are both read by `perfEnabled()`. Default is off in every build (Requirement 1.3).
- The chord is chosen because no menu in the app uses it. The native side needs no change, and Requirement 25.5 holds.

## Architecture

```mermaid
flowchart TD
  subgraph Native["apps/macos (Swift)"]
    WS[WebSurface / WKWebView config<br/>120 Hz investigation]
    MR[MouseRecenter.swift<br/>warp without suppression]
  end
  subgraph Web["web/src/office"]
    OS[OfficeScene.tsx<br/>one-line mounts only]
    subgraph Perf["perf/"]
      PO[PerfOverlay] --> RS[renderStats]
      BR[BenchmarkRunner] --> BP[benchmarkPath pure]
      AD[AdaptiveDpr] --> DC[dprController pure]
      FB[frameBudget]
    end
    subgraph World["world/"]
      CU[cull/ CullSystem] --> LS[lodSelect pure]
      IM[impostors/]
      SH[shadows/ ShadowSystem] --> CF[cascadeFit pure]
      COL[colliders.ts + colliderQueue]
    end
    subgraph Chars["characters/"]
      CT[detailTier pure] --> CH[Character.tsx]
      LL[LabelLayer] --> LV[labelVisibility pure]
      BS[BlobShadows]
      LD[loaders.ts KTX2 + Meshopt]
      WU[warmup.ts]
    end
    subgraph Int["interior/ + explore/"]
      FC[floorCache pure LRU] --> INT[Interior.tsx]
      FP[footprint pure]
      SL[slide pure in movement.ts]
      OE[occlusionEase pure]
      MD[mouseFilter pure]
      DE[doorEase pure]
      RG[rideGate pure]
    end
  end
  subgraph Scripts["web/scripts/assets/"]
    AP[optimize.mjs<br/>glTF-Transform + toktx + meshoptimizer]
  end
  AP -->|Optimized_Assets + manifest| LD
  OS --> PO & BR & AD & CU & SH & LL & BS & INT
  FB --> DC
  BR -->|drives| Int
  MR -->|mousemove events| MD
```

### Data flow per frame

1. A `frameStats` `RingBuffer` records the rAF timestamp (only when the overlay, the benchmark or the Adaptive_DPR need it; the Adaptive_DPR always runs and keeps its own 1 s window of Frame_Times in a fixed ring buffer).
2. Explore input → `mouseFilter` → `stepPlayer` with `slide` → `occlusionEase` → camera.
3. `CullSystem` runs `lodSelect` for all Cull_Units and writes instance visibility and LOD bucket indices.
4. Characters compute their `detailTier`; the mixer updates only when the tier says so.
5. `ShadowSystem` fits the cascade with `cascadeFit`, decides whether the cascade render can be skipped, and renders the static map only when its dirty flag is set.
6. `LabelLayer` writes DOM transforms for shown labels only.
7. Render. `renderStats` reads `renderer.info` only while the overlay or benchmark is on.

## Module layout by file area

Four groups. Each group owns its files. No two groups edit the same file except `OfficeScene.tsx`, which is governed by the rule in the next section.

### Group A: `web/src/office/perf/` (phase 1)

| File | Contents |
| --- | --- |
| `perf/enabled.ts` | `perfEnabled()`, `?perf` and `localStorage` flag, ⌃⌥⌘P chord. |
| `perf/frameStats.ts` | Pure: `RingBuffer`, `p95(window)`, `displayRate(window)`, `frameBudget(rate)`. |
| `perf/renderStats.ts` | Reads `renderer.info` (calls, triangles, textures, programs) and computes Texture_Memory_Estimate from a registry of uploaded textures. |
| `perf/textureMemory.ts` | Pure: `textureBytes(width, height, format, mips)`. |
| `perf/PerfOverlay.tsx` | DOM overlay (React, outside the canvas via a portal), refreshes at 4 Hz, Brand_Token colors via `var(--polly-*)`. |
| `perf/benchmarkPath.ts` | Pure: `samplePath(seed, t)` → player pose and camera pose; segment table. |
| `perf/BenchmarkRunner.ts`, `perf/benchmarkRun.ts` | Drives `playerControl` and the interior store; collects per-segment stats; Escape stops. The run logic is in `benchmarkRun.ts`, with no React or three.js. |
| `perf/report.ts` | Pure: `buildReport(segments)` → `BenchmarkReport`, JSON serialiser. |
| `perf/dprController.ts` | Pure Adaptive_DPR decision. |
| `perf/AdaptiveDpr.tsx` | Applies the decision with `setDpr` from R3F. |
| `perf/PerfRoot.tsx`, `perf/PerfProbe.tsx` | Two mounts in `OfficeScene.tsx`. `PerfRoot` (DOM, next to the canvas): the ⌃⌥⌘P chord and the overlay when enabled. `PerfProbe` (inside the canvas): stats sampling and the benchmark tick when enabled, and `AdaptiveDpr` always (added in phase 2). |
| `perf/__tests__/` | vitest + fast-check. |

### Group B: `web/src/office/world/` (phase 2; collider files in phase 3)

| File | Contents |
| --- | --- |
| `world/cull/lodSelect.ts` | Pure culling + LOD selection with hysteresis. |
| `world/cull/chunks.ts` | Pure: partitions instances into spatial chunks (16 m grid cells) with bounding spheres. |
| `world/cull/registry.ts` | Exported Cull_Unit registry used by world components and `Character.tsx`. |
| `world/cull/CullSystem.tsx` | One `useFrame` that runs `lodSelect` and writes per-LOD `InstancedMesh.count` and instance order. |
| `world/cull/ditherMaterial.ts` | `onBeforeCompile` patch adding a screen-door dither by per-instance fade attribute. One program per material, shared by every instance. |
| `world/impostors/bakeImpostor.ts` | Renders a model into an octahedral 8-view atlas (256² per view) with the sun direction. |
| `world/impostors/ImpostorMesh.ts` | Instanced camera-facing quads sampling the atlas. |
| `world/shadows/cascadeFit.ts` | Pure: fit and texel-snap the cascade; border blend weight. |
| `world/shadows/ShadowSystem.tsx` | Sun light, Shadow_Cascade (2048², `autoUpdate = false`), Static_Shadow_Map (4096², `autoUpdate = false`), shader chunk that blends the two. |
| `world/shadows/sceneChange.ts` | Dirty flag: set by `interiorStore` exit, sun change, static geometry registration. |
| `world/colliders.ts` | Existing file. `ensureBuilt` no longer builds on demand after the Loading_State; queries fall back to the box. |
| `world/bvhBuild.ts` | The existing median-split `build` (leaf size 6), moved into a module with no three.js import so the Worker and main thread share it. |
| `world/colliderQueue.ts` | Build queue: drains during Loading_State, then in time slices outside rAF (`MessageChannel` tasks with a 4 ms budget, `requestIdleCallback` when present). |
| `world/Trees.tsx`, `world/Vegetation.tsx`, `world/Buildings.tsx` | Register their instances as Cull_Units with `CullSystem` instead of drawing one whole InstancedMesh. |

### Group C: `web/src/office/characters/` + `web/scripts/assets/` (phase 3)

| File | Contents |
| --- | --- |
| `web/scripts/assets/optimize.mjs` | Asset_Pipeline entry, `pnpm assets` in `web/package.json`. |
| `web/scripts/assets/manifest.json` | Asset_Manifest: per asset, texture sizes per role, `hero` flag, `kind` (`character`, `vegetation`, `city`, `prop`). |
| `web/scripts/assets/toktx.mjs` | Version check and `toktx` invocation. |
| `characters/loaders.ts` | Shared `GLTFLoader` extension for drei `useGLTF`: `KTX2Loader` with transcoder path `./basis/`, `MeshoptDecoder`. Fallback transcode target. |
| `characters/warmup.ts` | `warmup(objects)`: `renderer.compileAsync`, then `renderer.initTexture` per texture, sliced across frames. |
| `characters/detailTier.ts` | Pure: `near`, `far`, `offscreen` tier and update cadence. |
| `characters/Character.tsx` | Existing file. Uses tier to gate `mixer.update`; registers its label with `LabelLayer` instead of `<Html>`; sets per-mesh bounds for culling. |
| `characters/labelVisibility.ts` | Pure: shown/hidden and fade alpha. |
| `characters/LabelLayer.tsx` | One DOM container, one `div` per label, one `useFrame` writer. |
| `world/shadows/BlobShadows.tsx` | One InstancedMesh of soft discs. Characters register through `registerBlob`. |
| `characters/preload.tsx` | `<CharacterPreload />`: Loading_State preloading of every Benchmark_Path model. |
| `web/public/basis/` | Bundled BasisU transcoder (copied from `three/examples/jsm/libs`). The meshopt decoder is the three.js ES module, bundled by Vite. |

### Group D: `web/src/office/interior/` + `explore/` + native Swift (phase 4, plus floor caching from phase 3)

| File | Contents |
| --- | --- |
| `interior/floorCache.ts` | Pure LRU with pinned Current_Floor and Lobby, limit from Texture_Memory_Estimate. |
| `interior/Interior.tsx` | Existing file. Renders all cached floors; inactive ones `visible={false}`. |
| `interior/themeStore.ts` | (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Existing file. Gains a `beforeThemeSwitch` hook that the setter awaits; Theme values and rules unchanged. |
| `interior/destinationReady.ts` | Pure: combines mounted, warmed, textures uploaded, colliders built. |
| `interior/footprint.ts` | Pure: rotated Collision_Footprint from Visual_Bounds. |
| `interior/doorEase.ts` | Pure: door offset over time. |
| `interior/rideGate.ts` | Pure: wraps the readiness input to `rideAdvance`. |
| `interior/Lift.tsx` | Existing file. Uses `doorEase`. |
| `interior/ride.ts` | Existing file. `RIDE` and Ride_Duration unchanged. Ride_Camera blend uses a smootherstep of Ride time. |
| `explore/slide.ts` | Pure: slide against circles, segments and rotated boxes. |
| `explore/movement.ts` | Existing file. `stepPlayer` calls `slide` with substeps. |
| `explore/occlusionEase.ts` | Pure: camera distance easing. |
| `explore/followCamera.ts` | Existing file. `clearSpan` returns the ease target and the near-plane limit. `explore/Explorer.tsx` applies `stepOcclusion`. |
| `explore/mouseFilter.ts` | Pure: warp-aware delta filter and smoothing. |
| `explore/input.ts` | Existing file. Feeds `mouseFilter`. |
| `apps/macos/Polly/Features/Office/MouseRecenter.swift` | Warp without the local event suppression interval. |
| `apps/macos/Polly/Web/WebSurface.swift` | 120 Hz investigation; only public API is adopted without approval. |

## Shared files and conflict avoidance

`OfficeScene.tsx` is the only file that more than one group needs. The rule:

1. **Each group mounts its own component.** Group A adds `<PerfRoot />` (overlay, benchmark, Adaptive_DPR). Group B adds `<CullSystem />` and replaces the inline `directionalLight` with `<ShadowSystem />`. Group C adds `<LabelLayer />` and `<CharacterPreload />`, and calls `configureLoaders(gl)` from `characters/loaders.ts` in the Canvas `onCreated`. `<BlobShadows />` comes from `world/shadows/`.
2. **OfficeScene edits are one-line mounts or one-line removals**, plus the removal of the old shadow block, which Group B owns. No logic goes into `OfficeScene.tsx`.
3. **One designated task per phase** ("Mount phase N components in OfficeScene") does the edit, after the group's components exist. No other task touches the file.
4. Cross-group calls go through a module's exported functions, never by editing the other group's files. Example: `Character.tsx` (Group C) registers with `CullSystem` through `world/cull/registry.ts`, which Group B exports. `BenchmarkRunner` (Group A) drives the player only through the existing `playerControl` and `interiorStore` APIs.
5. `interior/ride.ts` and `explore/movement.ts` belong to Group D only.

## Components and Interfaces

### Perf_Overlay and render stats (Requirement 1)

```typescript
// perf/frameStats.ts
export class RingBuffer {
  constructor(capacity: number);           // 120 for overlay, sized to 1 s for Adaptive_DPR
  push(v: number): void;
  values(): Float64Array;                  // oldest first, length = min(count, capacity)
}
export function p95(samples: ArrayLike<number>): number;     // nearest-rank 95th percentile
export function displayRate(frameTimes: ArrayLike<number>): number; // 1000 / median
export function frameBudget(rateHz: number): 8.3 | 16.6;     // >= 90 Hz -> 8.3, else 16.6

// perf/renderStats.ts
export type RenderStats = {
  fps: number; frameP95: number; displayRate: number;
  drawCalls: number; triangles: number; textures: number;
  textureMemoryBytes: number; programs: number;
};
export function readRenderStats(gl: WebGLRenderer, frames: RingBuffer): RenderStats;
```

- `renderer.info.autoReset` is set to `false` while stats are on, and reset once per frame after all passes, so draw calls and triangles count shadow passes too (Requirement 5.3).
- While the overlay and the benchmark are off, `PerfRoot` mounts no `useFrame` for stats and leaves `autoReset` as before (Requirement 1.6).
- The overlay is a React DOM component in a portal outside the canvas. It refreshes every 250 ms with `setInterval` (Requirement 1.1).
- Texture_Memory_Estimate wraps `WebGLTextures` upload through a `texture.onUpdate` hook registered by `warmup.ts` and the loaders, and sums `textureBytes` for the GPU format (BasisU transcoded formats: BC7/ASTC 1 byte per texel, ETC2 RGB 0.5, RGBA8 4) with a 4/3 mip factor.

### Benchmark_Runner (Requirement 2)

```typescript
// perf/benchmarkPath.ts
export type Pose = { x: number; y: number; z: number; yaw: number };
export type Segment = { id: string; kind: "outdoor" | "walk-in" | "ride"; start: number; end: number; level?: number };
export function benchmarkSegments(activeFloors: readonly number[]): Segment[];
export function samplePath(seed: number, t: number, segments: Segment[]): { player: Pose; camera: Pose; action: "walk" | "ride" | "idle" };
```

- Time is the **Benchmark_Path time**, advanced by a fixed 1/120 s per rAF tick, not wall time. The same seed gives the same poses at the same path times regardless of frame rate (Requirement 2.2).
- Segments: 12 s outdoor loop around the plaza, walk-in through the Entrance to the Lobby, then a Ride from the Lobby to each Active_Floor not yet visited, returning through the Lobby between rides (Requirement 2.1).
- The runner sets `playerControl.locked = true` and `exploreInput.suspended = true`, so keyboard and mouse movement are ignored (Requirement 2.6). A capture-phase `keydown` listener for Escape stops the run and restores both flags (Requirement 2.7).
- Rides are triggered through the same `interiorStore` action a Floor_Entry uses.
- No backend, no bridge message (Requirement 2.5). The overlay shows a Start button and the report table with a "Copy JSON" button that writes to a `<textarea>` and calls `navigator.clipboard.writeText` when available (Requirement 2.4).

### Adaptive_DPR (Requirement 14)

```typescript
// perf/dprController.ts
export type DprState = {
  dpr: number; maxDpr: number;
  highStreak: number; lowStreak: number;
  sinceChangeMs: number;
};
export type DprInput = { windowP95: number; budget: number; windowMs: number };
export function initDpr(maxDpr: number): DprState;               // dpr = maxDpr
export function stepDpr(s: DprState, i: DprInput): DprState;     // called once per 1 s window
```

Rules in `stepDpr`:
- `highStreak` counts consecutive windows with `windowP95 > budget`; `lowStreak` counts windows with `windowP95 < 0.75 * budget`. A window in between resets both.
- If `sinceChangeMs < 2000`, no change (Requirement 14.4).
- `highStreak >= 2` → `dpr = max(1, dpr - 0.25)`, streaks reset, `sinceChangeMs = 0`.
- `lowStreak >= 3` → `dpr = min(maxDpr, dpr + 0.25)`, same resets.
- `maxDpr = min(2, window.devicePixelRatio)`.

`AdaptiveDpr.tsx` calls R3F `setDpr` and, while the benchmark runs, appends `{ pathTime, from, to }` to the report (Requirement 14.5).

### Culling and LOD (Requirements 6, 7, 8)

```typescript
// world/cull/lodSelect.ts
export type Sphere = { x: number; y: number; z: number; r: number };
export type Plane = { nx: number; ny: number; nz: number; d: number };  // inside when n·p + d >= 0
export type LodBands = { near: number; far: number; band: number; hysteresis: number };
// near = 25 (Near_Zone), far = LOD1/LOD2 boundary per model kind, band = 2 (crossfade), hysteresis = 1
export type LodPick = { visible: boolean; lod: 0 | 1 | 2; fade: number; nextLod: 0 | 1 | 2 };
export function sphereInFrustum(s: Sphere, planes: readonly Plane[]): boolean;
export function selectLod(distance: number, prev: 0 | 1 | 2, bands: LodBands): { lod: 0 | 1 | 2; fade: number; nextLod: 0 | 1 | 2 };
export function selectAll(
  camera: { x: number; y: number; z: number; planes: readonly Plane[] },
  units: readonly Sphere[], prev: Uint8Array, bands: LodBands,
  out: { lod: Uint8Array; visible: Uint8Array; fade: Float32Array },
): void;
```

- `selectAll` is allocation-free and iterates typed arrays, so 20,000 units fit in well under 1 ms (Requirement 6.4).
- Boundaries: LOD0 inside 25 m. LOD1 from 25 m to `far` (default 80 m for trees, 120 m for city detail). LOD2 beyond.
- **Hysteresis (Requirement 7.4):** at boundary `B`, a unit at `prev = k` moves to `k+1` only when `distance > B + 1`, and moves back only when `distance < B - 1`. Inside `[B-1, B+1]` the previous level holds.
- **Crossfade (Requirement 7.3):** the transition band starts at the switch point and spans 2 m outward. Inside the band both levels draw; `fade` in `[0, 1]` goes into a per-instance attribute. `ditherMaterial` discards fragments by a 4×4 Bayer threshold, using `fade` for the outgoing level and `1 - fade` for the incoming one. LOD0 always draws at full detail inside the Near_Zone, because the band lies outside 25 m (Requirement 7.1).
- `CullSystem` compacts visible instances per LOD into the InstancedMesh's instance buffer and sets `count`. The InstancedMesh keeps `frustumCulled = false` because culling is done per unit (Requirement 6.1, 6.2).
- **Shadow casters (Requirement 6.3):** `CullSystem` runs a second `sphereInFrustum` test against the Shadow_Cascade's light-space box (as six planes). Units in the cascade but outside the camera frustum go into a separate "shadow-only" instanced mesh at LOD1 on a layer that only the cascade camera renders.
- **Chunking:** small instances (bushes, grass clumps) are grouped into 16 m chunks, each one Cull_Unit with the chunk's bounding sphere. Trees and city detail are one unit per instance.
- **Impostors (Requirement 7.5, 7.6):** `bakeImpostor` renders each Vegetation and city model into an 8-view octahedral atlas with the live sun direction and the model's materials. Bakes run during the Loading_State. (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Bakes ran again, sliced one model per frame, after a Theme_Switch. The old atlas stayed in use until the new one was ready, then swapped in one frame.
- **Indoors (Requirement 8):** while Interior_Active, the existing `detailCull` distance gate runs first, then `selectAll`. Outdoor objects beyond 25 m are LOD1 or LOD2 by the same rules (8.2, 8.3). The Floor_Cache hides every floor other than the Current_Floor with `visible = false`, so only the Current_Floor and the Lift cabin issue draw calls (8.1). Composition through windows is unchanged because the selection rules are the same as outdoors (8.4).

### Shadow_System (Requirements 11, 12, 13)

```typescript
// world/shadows/cascadeFit.ts
export type Vec3 = { x: number; y: number; z: number };
export type CascadeFit = { centerLs: Vec3; halfExtent: number; texel: number };
export function fitCascade(
  camera: Vec3, player: Vec3, lightDir: Vec3,
  opts: { nearZone: number; mapSize: number; maxTexel: number },
): CascadeFit;
export function snapToTexel(centerLs: Vec3, texel: number): Vec3;
export function cascadeBlend(distToEdge: number, band: number): number; // 1 inside, 0 outside, smooth in band
export function cascadeNeedsRender(prev: CascadeFit | null, next: CascadeFit, dynamicMoved: boolean): boolean;
```

- **Fit (11.1, 11.2):** the cascade is a light-space square covering a circle of `nearZone` (25 m) around the midpoint of camera and player, plus their separation. With a 2048² map and a 160 m square the texel is 7.8 cm; `halfExtent` is clamped so `texel <= 0.08`. If the camera-player distance would need more, the cascade centres on the player (the follow camera stays within a few metres in Explore_Mode).
- **Texel snapping (11.3):** the centre is expressed in light space and rounded to whole texels before building the shadow camera matrix.
- **Skip rule (11.5):** `cascadeNeedsRender` is false when the snapped centre and extent are unchanged and no Dynamic_Caster moved or animated. Dynamic casters report movement through a shared `dirty` counter (characters set it whenever their mixer updated or their position changed).
- **Casters (11.4):** the cascade camera renders only layer `SHADOW_DYNAMIC` (characters, props within the cascade, shadow-only Vegetation units).
- **Static map (12):** a 4096² map with the existing ±330 m orthographic camera renders terrain, buildings and Vegetation at LOD1 on layer `SHADOW_STATIC`. `shadow.autoUpdate = false`; the map renders once when the Loading_State ends and within 2 frames of a Scene_Change (`sceneChange.ts` sets `needsUpdate` and the next frame renders it). While Interior_Active is true the flag is held and no render happens (8.5); `interiorStore` exit is itself a Scene_Change.
- **Blend (11.6, 11.7):** a patched `lights_fragment` chunk samples the cascade where `cascadeBlend > 0` and the static map elsewhere, blending over a 2.5 m border band.
- **Fallback (11.8):** if the measured cascade render cost breaks the Frame_Budget at 0.08 m texels, the design switches to three cascades (three.js `CSM` addon). The reason is then recorded in this document under "Decisions recorded during implementation".
- **Blob shadows (13):** `BlobShadows` draws one InstancedMesh of quads with a radial alpha falloff. Color is `brand`-free neutral black at 0.35 alpha (13.4). Each character's blob opacity is `1 - cascadeBlend`, eased over 0.4 s (13.2). (Not built) Its real `castShadow` contribution is faded by the inverse over 0.4 s. Height comes from `surfaceHeight(x, z)` (outdoors) or the character's feet (indoors) plus 0.01 m (13.3).

### Character detail tiers (Requirement 9)

```typescript
// characters/detailTier.ts
export type Tier = "near" | "far" | "offscreen";
export function tierFor(inFrustum: boolean, distance: number, nearZone: number): Tier;
export function shouldUpdateSkeleton(tier: Tier, sinceLastUpdate: number, farHz: number /* 20 */): boolean;
```

- Each character keeps an accumulated animation time `t`. `mixer.update(dt)` runs every frame for `near`, at 20 Hz with the accumulated delta for `far`, and not at all for `offscreen`, where `t` still advances (9.1–9.3).
- On a transition from `offscreen` to a visible tier, the character calls `mixer.setTime(t)` before render in the same frame (9.4).
- Far characters' materials switch to a `minLevel`-biased sampler: a shared material variant with `map.minFilter` unchanged but a `textureLodBias`-style shader patch (`+1.5` mip bias) compiled once during Warmup (9.5).
- Characters provide a bounding sphere from the skinned mesh's bind-pose bounds plus 0.3 m, used for the frustum test; `frustumCulled` stays false on meshes, and the group's `visible` is set from the tier.

### Character labels (Requirement 10)

```typescript
// characters/labelVisibility.ts
export type LabelState = { shown: boolean; alpha: number };
export function stepLabel(s: LabelState, wantShown: boolean, dt: number, fadeS: number /* 0.2 */): LabelState;
export function wantLabel(distance: number, inFrustum: boolean, labelDistance: number /* 30 */): boolean;
```

- `LabelLayer` owns one absolutely positioned container over the canvas. Characters call `registerLabel(id, node, anchor)`; the label content (current `ReactNode`, font and Brand_Token colors) is rendered through a portal into its `div` once (10.5).
- One `useFrame` projects anchors, and for each label with `alpha > 0` writes `transform: translate3d(...)` and `opacity` only when the value changed by more than 0.5 px or 0.01 alpha. Labels at `alpha == 0` get `display: none` once and then zero writes (10.1, 10.2).
- The fade lasts 0.2 s (10.3). Projection uses a preallocated `Vector3`; 20 labels cost a few microseconds plus the style writes (10.4).

### Asset_Pipeline (Requirement 15)

`pnpm assets` runs `node scripts/assets/optimize.mjs`.

1. Check `toktx --version`. Required: **KTX-Software 4.3.0 or newer**. If missing or older, print `toktx >= 4.3.0 required. Install: brew install ktx-software (or set TOKTX, see scripts/assets/README.md)` and exit 1 (15.3). `$TOKTX` overrides the binary on `PATH`.
2. For each entry in `manifest.json`, read the Source_Asset from `web/public/models/` with `@gltf-transform/core` `NodeIO` (no network IO is registered, 15.12).
3. `dedup`, `prune`, `weld`, then textures: resize by role per manifest (2048² only when `hero: true`, 15.5), then `toktx` per texture:
   - Color (base color, emissive): `--encode etc1s --clevel 4 --qlevel 192 --genmipmap --assign_oetf srgb`. Hero color: `--encode uastc --uastc_quality 2 --zcmp 19 --genmipmap`.
   - Normal and data (normal, metallic-roughness, occlusion): `--encode uastc --uastc_quality 2 --uastc_rdo_l 1 --zcmp 19 --genmipmap --assign_oetf linear`. Hero normal: the same without RDO. No `--normal_mode` (15.4, 15.6). The per-role settings live in `web/scripts/assets/encoders.mjs`.
4. LOD1: `@gltf-transform/functions` `simplify` with `meshoptimizer`'s `MeshoptSimplifier`, ratio 0.25, error 0.01, stored as a second mesh with the `MSFT_lod` extension (15.8). Skinned character meshes keep LOD0 only; their LOD is the texture mip bias above.
5. LOD2 Impostor for `kind: vegetation | city`: the pipeline writes the impostor's mesh (one quad) and atlas metadata only. The atlas is baked at runtime (see Impostors) because it depends on the sun direction (7.5).
6. `meshopt` compression with `EXT_meshopt_compression`, level `medium` (15.7).
7. Write to `web/public/models-opt/` with the same relative paths. Source files are never opened for writing (15.10).
8. Determinism (15.9): fixed texture order, no timestamps in output (`asset.generator` set to a constant), `toktx` called with `--threads 1`, and sorted JSON keys.
9. Print a table per asset: file size and Texture_Memory_Estimate before and after (15.11).

### Asset_Loader (Requirement 16)

```typescript
// characters/loaders.ts
export function configureLoaders(gl: WebGLRenderer): void; // idempotent
export function extendGltf(loader: GLTFLoader): void;      // passed to useGLTF(url, false, false, extendGltf)
```

- `KTX2Loader.setTranscoderPath("./basis/").detectSupport(gl)` and `loader.setMeshoptDecoder(MeshoptDecoder)`. Paths are relative, so they resolve to `polly://app/basis/` in the Release_App and to `/basis/` on the Dev_Server (16.2).
- If `detectSupport` finds no ASTC, BC7, ETC2 or S3TC, the KTX2Loader transcodes to RGBA32 and the scene renders (16.5). A transcoder load error falls back to the Source_Asset URL for that model and logs once.
- `avatarUrl` and other catalog URLs point to `models-opt/` when the optimized file exists in the build manifest.

### Preload, Warmup and Theme_Switch (Requirement 17)

```typescript
// characters/warmup.ts
export async function warmup(gl: WebGLRenderer, scene: Scene, camera: Camera, roots: Object3D[], opts: { sliceMs: number }): Promise<void>;
```

- During the Loading_State, `preload.tsx` loads every Benchmark_Path model through `AssetGLTFLoader`, then mounts them hidden under one group and runs `warmup` (`gl.compileAsync(root, camera, scene)` with `KHR_parallel_shader_compile`, then `gl.initTexture(tex)` for each texture) (17.1).
- After the Loading_State, `warmup` processes textures in slices of at most `sliceMs = 4` ms per frame (17.4).
- (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Theme_Switch: the Theme store's setter awaits a `beforeThemeSwitch` hook. Group C registers a hook that builds the new Theme's materials off-screen and warms them; the store then commits, so the first frame of the new Theme has its programs (17.3).
- The Loading_State gains at most the warmup time; the target of 1.5 s extra is checked by the benchmark (17.5).

### Floor_Cache and destination warm-up (Requirement 18)

```typescript
// interior/floorCache.ts
export type FloorKey = string;           // floorKey(level, seed)
export type CacheState = { order: FloorKey[]; bytes: Record<FloorKey, number> };
export function touch(s: CacheState, key: FloorKey, bytes: number): CacheState;
export function evict(s: CacheState, budgetBytes: number, pinned: ReadonlySet<FloorKey>): { state: CacheState; released: FloorKey[] };

// interior/destinationReady.ts
export type ReadyParts = { mounted: boolean; compiled: boolean; texturesUploaded: boolean; collidersBuilt: boolean };
export function isDestinationReady(p: ReadyParts): boolean;  // all four
```

- `Interior` renders every key in the cache as a `FloorInterior` with `shown={k === current}`. Leaving a floor keeps its subtree, so geometry, materials and agents stay (18.1, 18.2). Interior floors register no BVH colliders; their collision is layout data. Outdoors the cache holds only the lobby (and a pending floor).
- Budget: 256 MB of floor Texture_Memory_Estimate, which is about 4 office floors. The Current_Floor, the Lobby and the Ride's destination are pinned (18.6).
- When a Floor_Entry is selected, `interiorStore` sets `pending` in the same call; `Interior` mounts the destination key at once (hidden), and the floor runs `warmupFloor` (`interior/floorWarmup.ts`, the shared `warmup()`) on itself (18.3).
- `ReadyProbe` reports `mounted`; `warmup` resolution reports `compiled` and `texturesUploaded`; `colliderQueue` reports `collidersBuilt` for the floor's colliders. `interiorStore.markReady(level)` is called only when `isDestinationReady` is true. The existing 5 s fallback stays, so a ride never hangs (18.5).

### Collider builds off the hot path (Requirement 19)

```typescript
// world/colliderQueue.ts
export function enqueue(c: Collider, priority: "high" | "normal"): void;
export function drainSync(): void;                 // Loading_State only
export function startBackground(): void;           // after Loading_State
export function isBuilt(mesh: Mesh): boolean;
```

- `addCollider` enqueues instead of leaving the build to the first query. Background draining is on from the start: the queue builds in `MessageChannel` tasks with a 4 ms budget per task, which run outside rAF callbacks (19.1, 19.2). Large meshes (over 20,000 triangles) are sent to a Worker running the same `build` function on a transferred `Float32Array`.
- `ensureBuilt` no longer builds after the Loading_State. A query that meets an unbuilt collider tests the collider's world box (ray-AABB for rays, box-circle for body collision) (19.3).
- The Worker and the main thread import the same `build` function from a module with no three.js dependency (`world/bvhBuild.ts`), so results are identical (19.4).

### Collision footprint (Requirement 20)

```typescript
// interior/footprint.ts
export type Box2 = { cx: number; cz: number; hx: number; hz: number; yaw: number }; // oriented rectangle
export function footprintFromBounds(
  local: { minX: number; maxX: number; minZ: number; maxZ: number },
  scale: number, modelTurn: number, placement: { x: number; z: number; yaw: number },
): Box2;
export function distanceToBox(b: Box2, x: number, z: number): number;   // signed, negative inside
export function pushOut(b: Box2, x: number, z: number, radius: number): { x: number; z: number } | null;
```

- Visual_Bounds come from the model's local AABB after `modelKit.ts` scale and turn. The footprint is that rectangle rotated by the placement yaw (20.1, 20.2), not an axis-aligned square around it. A plant that rendered 0.76 m wide had a 1.36 m blocked square; it now blocks its 0.76 m rectangle, and the body keeps 0.3 m away (20.3).
- `FurnitureKit` computes footprints once per layout and registers them with the movement collision set. The Floor_Layout itself is untouched (20.6).
- Reachability check (20.7): a test helper rasterises each layout at 0.1 m with obstacles inflated by Body_Radius and flood-fills from the Lift door.

### Slide movement (Requirement 21)

```typescript
// explore/slide.ts
export type Obstacle =
  | { kind: "box"; box: Box2 }
  | { kind: "segment"; ax: number; az: number; bx: number; bz: number }
  | { kind: "circle"; x: number; z: number; r: number };
export function slideStep(
  pos: { x: number; z: number }, move: { x: number; z: number },
  radius: number, obstacles: readonly Obstacle[],
): { x: number; z: number };
```

- Substeps: the move is split so no substep exceeds `radius / 2` (0.15 m). That rules out tunnelling for steps up to 0.1 s at run speed (21.5).
- Per substep, up to 3 iterations: find the deepest contact, remove the motion component along its normal (keeping the tangential part), push out to `radius`. Two contacts with opposing normals (a concave corner) cancel the remainder, so the body holds still (21.4). At a convex corner the contact normal is the direction from the corner point to the body, which rotates smoothly and moves the body around it (21.3).
- `stepPlayer` uses `slideStep` with the interior obstacle set when Interior_Active and with the outdoor set (walls from colliders projected to segments, tower footprints) otherwise (21.6).

### Camera occlusion easing (Requirement 22)

```typescript
// explore/occlusionEase.ts
export type OcclusionState = { distance: number; clearFor: number; obstructed: boolean; velocity: number };
export function stepOcclusion(
  s: OcclusionState,
  hit: { distance: number } | null,     // nearest blocking hit along the pivot→camera ray, minus near-plane margin
  dt: number,
  cfg: { defaultDistance: number; inTime: 0.15; outTime: number /* 0.6 */; clearHold: 0.25 },
): OcclusionState;
export function isCameraOccluder(o: { top: number; extentX: number; extentZ: number; interior: boolean }): boolean;
```

- `isCameraOccluder` excludes interior objects with `top < 1.2` or `max(extentX, extentZ) < 0.3` (22.2). Rays test the BVH of real geometry, so the real height counts (22.1).
- While a hit exists, the target is `hit.distance - nearMargin` where `nearMargin = camera.near * 1.5 + 0.05` (22.6). Distance moves toward the target with a critically damped spring whose time constant gives 95% in 0.15 s, and never increases while `obstructed` (22.3, 22.4). If the target is shorter than the spring's current position by more than it can cover in the remaining ease time, the distance snaps to keep the near plane in front of the surface.
- The event ends after `clearFor >= 0.25` s. The distance then eases out with a smootherstep over `outTime = 0.6` s (22.5).

### Mouse look (Requirement 23)

```typescript
// explore/mouseFilter.ts
export type MouseEvent2 = { dx: number; dy: number; warp?: { dx: number; dy: number } };
export type MouseState = { pendingWarpX: number; pendingWarpY: number; smoothX: number; smoothY: number };
export function filterDelta(s: MouseState, e: MouseEvent2): { state: MouseState; userDx: number; userDy: number };
export function smooth(s: MouseState, userDx: number, userDy: number, dt: number, tau: number /* 0.0167 */): { state: MouseState; outDx: number; outDy: number };
```

- **Native side.** `MouseRecenter.swift` warps with `CGWarpMouseCursorPosition`. That call starts a 0.25 s local-event suppression interval by default, which drops user motion and causes the stutter. The fix: create a `CGEventSource(stateID: .combinedSessionState)` and set `localEventsSuppressionInterval = 0` before warping. When the recentre path reports each warp to the page, it carries the warp offset `{dx, dy}`; that payload already exists on the existing recentre message type, or is added as a field on it (no new message type).
- **Web side.** `filterDelta` subtracts the outstanding warp offset from the next event's delta and passes the remainder through. It never drops an event (23.1, 23.2). Under pointer lock in a Plain_Browser no warps happen and the filter is the identity.
- `smooth` is an exponential filter with `tau = 16.7` ms: 95% of a step is reached after `3 * tau = 50` ms (23.3). It conserves total motion: the sum of outputs converges to the sum of inputs.

### Lift doors and ride readiness (Requirement 24)

```typescript
// interior/doorEase.ts
export function doorOffset(t: number, duration: number, openWidth: number): number; // smootherstep, 0 at t<=0, openWidth at t>=duration
export function doorSpeed(t: number, duration: number, openWidth: number): number;  // analytic derivative

// interior/rideGate.ts
export function rideReady(p: ReadyParts, floorCached: boolean): boolean;
```

- Doors use smootherstep `6u^5 - 15u^4 + 10u^3`: zero speed at both ends (24.1). Duration and phase times come from `RIDE` unchanged (24.6).
- Ride_Camera blend weight is `smootherstep(clamp((rideTime - phaseStart) / phaseLength))`, sampled from the Ride time in `ride.ts`, so position and speed are continuous (24.2, 24.3). Reduced motion keeps `rideSample`'s existing behavior (24.5).
- `rideReady` returns `isDestinationReady(p)` (a cached floor already has all four parts true). `rideAdvance`'s existing hold at 2.5 s reads `interiorStore.isReady(level)`, which is now set only when `rideReady` is true, so doors never open before Destination_Ready (24.4, 18.5).

### 120 Hz investigation (Requirement 4)

Measured in the Release_App with the Perf_Overlay Display_Rate. Methods tried in order, each recorded with its result:

1. Baseline: default `WKWebViewConfiguration`.
2. Public: ensure the window is on a ProMotion screen with `NSScreen.maximumFramesPerSecond == 120`, and run the native app's own `CADisplayLink` (macOS 14+ `NSView.displayLink(target:selector:)`) with `preferredFrameRateRange = .init(minimum: 80, maximum: 120, preferred: 120)` while the office is visible, in case WebKit follows the window's display link rate.
3. Private (record only, adopt only with user approval, 4.3): `WKPreferences` internal feature toggles for page rendering updates near 60 FPS, set through `_setEnabled:forFeature:`.

`frameBudget(displayRate)` picks 8.3 ms or 16.6 ms from the measured rate (4.5). If only method 3 works, the 16.6 ms budget applies until the user approves.

## Data Models

```typescript
// perf/report.ts
export type SegmentReport = {
  id: string; kind: "outdoor" | "walk-in" | "ride";
  avgFps: number; frameP95: number; longestFrame: number; longFrames: number;
  peakDrawCalls: number; peakTriangles: number;
  textures: number; textureMemoryBytes: number;
  programsAtStart: number; programsAtEnd: number;
};
export type BenchmarkReport = {
  version: 1; seed: number; // theme field removed with the Theme store
  window: { width: number; height: number; dpr: number };
  displayRate: number; frameBudget: number; surface: "release" | "dev" | "browser";
  segments: SegmentReport[];
  dprChanges: { pathTime: number; from: number; to: number }[];
};
export function serializeReport(r: BenchmarkReport): string;  // JSON, sorted keys
export function parseReport(s: string): BenchmarkReport;
```

```jsonc
// web/scripts/assets/manifest.json (shape)
{
  "assets": [
    { "src": "rocketbox/Male_Adult_01.glb", "kind": "character", "hero": true,
      "textures": { "color": 2048, "normal": 2048, "data": 1024 } },
    { "src": "trees/oak.glb", "kind": "vegetation", "hero": false,
      "textures": { "color": 512, "normal": 512, "data": 256 } }
  ]
}
```

Cull_Unit storage (struct of arrays, owned by `CullSystem`): `centers: Float32Array(3n)`, `radii: Float32Array(n)`, `lod: Uint8Array(n)`, `visible: Uint8Array(n)`, `fade: Float32Array(n)`, `modelIndex: Uint16Array(n)`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: P95 and display rate over the window

For any sequence of Frame_Times pushed into a 120-slot ring buffer, `p95` equals the nearest-rank 95th percentile of the last `min(n, 120)` values, and `displayRate` equals 1000 divided by their median.

**Validates: Requirements 1.2, 1.8, 4.5**

### Property 2: Benchmark path determinism

For any seed, set of Active_Floors and Benchmark_Path time `t`, two calls of `samplePath(seed, t, benchmarkSegments(floors))` return equal player and camera poses, and the segment list contains an outdoor segment of at least 10 s, then one walk-in, then exactly one ride per Active_Floor other than the Lobby, in that order.

**Validates: Requirements 2.1, 2.2**

### Property 3: Benchmark report round trip

For any `BenchmarkReport`, `parseReport(serializeReport(r))` is deep-equal to `r`, and every segment in a report built by `buildReport` has `longFrames` equal to the count of its Frame_Times above 50 ms and `longestFrame` equal to their maximum.

**Validates: Requirements 2.3, 2.4**

### Property 4: Culling never removes a visible unit

For any camera frustum and any set of Cull_Unit bounding spheres, every unit whose sphere intersects the frustum is marked visible by `selectAll`, and every unit whose sphere lies entirely outside all six planes is marked not visible.

**Validates: Requirements 6.1, 6.2, 6.5, 6.6**

### Property 5: Shadow casters outside the view are kept

For any camera frustum, cascade volume and unit set, every unit whose sphere intersects the cascade volume is selected as a shadow caster, whether or not it is in the camera frustum.

**Validates: Requirements 6.3, 11.4**

### Property 6: LOD by distance with hysteresis

For any sequence of camera distances and initial LOD, `selectLod` returns LOD0 for every distance below 25 m (Near_Zone), never returns LOD0 beyond 25 m plus the crossfade band, and while consecutive distances stay within 1 m of a boundary the returned level equals the level held on entering that band. For any distance oscillating with amplitude below 1 m around a boundary, the level changes at most once.

**Validates: Requirements 7.1, 7.2, 7.4, 8.3**

### Property 7: Crossfade weights

For any distance inside a transition band, the outgoing level's `fade` and the incoming level's weight sum to 1, the band spans at least 2 m, and `fade` is monotonic in distance across the band.

**Validates: Requirements 7.3**

### Property 8: Cascade fit, texel size and snapping

For any camera and player positions within Explore_Mode range and any sun direction, `fitCascade` covers the 25 m Near_Zone circle around the camera and contains the player, has `texel <= 0.08` m, and for any two positions the snapped centres differ by a whole number of texels on both light-space axes.

**Validates: Requirements 11.1, 11.2, 11.3**

### Property 9: Cascade skip and blend

For any pair of consecutive fits with equal snapped centre and extent and no dynamic movement, `cascadeNeedsRender` is false; if either differs it is true. For any distance to the cascade edge, `cascadeBlend` is 1 inside the band's inner edge, 0 outside its outer edge, continuous and monotonic within a band of at least 2 m.

**Validates: Requirements 11.5, 11.6, 11.7, 13.2**

### Property 10: Static shadow renders only on Scene_Change

For any sequence of frames with Scene_Change events and Interior_Active flags, the static map render count equals one for the Loading_State end plus one per Scene_Change that occurs while Interior_Active is false (coalescing changes within 2 frames), each within 2 frames of the change, and zero renders occur on frames where Interior_Active is true.

**Validates: Requirements 8.5, 12.1, 12.2, 12.3**

### Property 11: Adaptive_DPR bounds and hysteresis

For any sequence of window P95 values, budget and Max_DPR, the DPR starts at Max_DPR, stays within `[1, Max_DPR]`, changes only in steps of 0.25, never changes twice within 2 s, lowers only after 2 consecutive windows above budget, and raises only after 3 consecutive windows below 75% of budget. For any steady P95 value, the DPR changes direction at most once in each direction.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.6**

### Property 12: Character tier and skeleton cadence

For any frustum flag, distance and frame-time sequence, `tierFor` returns `near` inside the frustum within 25 m, `far` inside the frustum beyond 25 m, and `offscreen` outside it; `shouldUpdateSkeleton` yields an update every frame for `near`, an average rate between 10 Hz and 30 Hz for `far`, and none for `offscreen`, while the accumulated animation time equals the sum of frame deltas in every tier.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4**

### Property 13: Label visibility and fade

For any distance, frustum flag and frame sequence, `wantLabel` is false beyond 30 m or offscreen, `stepLabel` moves alpha monotonically toward the target and reaches it in a time between 0.15 s and 0.3 s, and a label whose alpha is 0 and whose target is hidden produces no change in state (so the layer performs no DOM write).

**Validates: Requirements 10.1, 10.2, 10.3**

### Property 14: BVH equivalence

For any triangle set and any ray, the ray hit distance from a BVH built in a background task or Worker equals the hit distance from a BVH built synchronously, and for any collider whose BVH is not built, the box fallback never reports a hit farther than the true hit (it is conservative).

**Validates: Requirements 19.3, 19.4**

### Property 15: Rotated footprint matches visual bounds

For any local bounds, scale, model turn and placement yaw, every corner of the rotated Visual_Bounds lies on the boundary of `footprintFromBounds`, the footprint's area equals the Visual_Bounds area, and `distanceToBox` from any outside point equals the Euclidean distance to the rotated rectangle.

**Validates: Requirements 20.1, 20.2, 20.8**

### Property 16: No penetration and no hidden margin

For any furniture placement, approach direction and movement sequence of up to 10,000 steps of up to 0.1 s, the body centre stays at least Body_Radius minus 0.01 m from every footprint, wall and Core block; and for any placement and approach direction, walking straight toward the footprint ends at a position whose body surface lies within 0.1 m of the Visual_Bounds.

**Validates: Requirements 20.3, 20.4, 20.5, 21.5**

### Property 17: Seats and Lift_Lobby stay reachable

For any seed and Active_Floor, every seat and the Lift_Lobby are reachable from the Lift through cells free of footprints inflated by Body_Radius, and the layout's placements equal the layout produced before this feature.

**Validates: Requirements 20.6, 20.7**

### Property 18: Slide along walls and corners

For any straight wall and request angle θ between 5° and 85° from the wall normal, `slideStep` moves the body along the wall at the requested speed times sin θ within 5%. For any convex corner, a push past it keeps moving with no step of zero length. For any concave corner, a push into it changes position by at most 0.005 m per frame. The same rules hold for the outdoor and the interior obstacle sets.

**Validates: Requirements 21.1, 21.2, 21.3, 21.4, 21.6**

### Property 19: Occlusion easing is smooth and monotone

For any sequence of ray results and frame times, during each Obstruction_Event the distance is non-increasing, reaches the clear distance within 0.15 s of the event start, stays at or in front of the hit minus the near-plane margin once reached, and after the event ends returns to the default distance in 0.4 s to 0.8 s; each Obstruction_Event produces at most one reversal of the direction of distance change. `isCameraOccluder` is false for every interior object with top below 1.2 m or largest horizontal extent below 0.3 m.

**Validates: Requirements 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7**

### Property 20: Mouse filter conserves user motion

For any sequence of mouse events with interleaved Cursor_Warps, the sum of `userDx`/`userDy` from `filterDelta` equals the sum of user motion within 1 pixel, no event yields an output of exactly the warp offset that was subtracted unless the user motion was zero, and for any step input `smooth` reaches 95% of the step within 50 ms while the sum of its outputs converges to the sum of its inputs.

**Validates: Requirements 23.1, 23.2, 23.3**

### Property 21: Door easing

For any duration and open width, `doorOffset` is 0 at t ≤ 0, equals the open width at t ≥ duration, is monotonic in between, and `doorSpeed` is 0 at t = 0 and t = duration; the Ride_Camera blend weight is continuous and has continuous first derivative over Ride time.

**Validates: Requirements 24.1, 24.2, 24.3**

### Property 22: Ride gate

For any combination of ready parts and any Ride time sequence, the doors-open phase is never entered while `rideReady` is false, the hold begins at 2.5 s exactly as before, and the Ride phase times of `RIDE` are unchanged when `rideReady` is true from the start.

**Validates: Requirements 18.5, 24.4, 24.6**

### Property 23: Floor cache LRU with pins

For any sequence of floor visits, sizes and budget, after `evict` the total bytes are within budget unless only pinned floors remain, the Current_Floor and the Lobby are never released, and each released floor is the least recently visited unpinned one at the time of release.

**Validates: Requirements 18.1, 18.6**

## Error Handling

| Situation | Handling |
| --- | --- |
| `toktx` missing or older than 4.3.0 | Asset_Pipeline prints the required version and `brew install ktx-software`, exits 1. |
| Asset_Pipeline fails on one asset | Stops with exit 1 and the asset path; no partial file is written (writes go to a temp file, then rename). |
| BasisU transcoder or meshopt decoder fails to load | The loader logs once and loads the Source_Asset URL for that model. |
| No compressed GPU format | KTX2Loader transcodes to RGBA32; scene renders. |
| `compileAsync` unavailable or rejects | Fall back to `gl.compile`, sliced per object; log in development. |
| Worker unavailable (Plain_Browser restrictions) | `colliderQueue` builds on the main thread in sliced `MessageChannel` tasks. |
| Query reaches unbuilt collider | Box fallback (Requirement 19.3) and the collider is moved to the front of the queue. |
| Floor never reports ready | Existing 5 s `READY_FALLBACK_MS` marks it ready; the Ride proceeds. |
| Impostor bake fails | That model keeps LOD1 beyond the LOD1 boundary; logged in development. |
| Cascade cannot reach 0.08 m within budget | Switch to `CSM` and record the reason (Requirement 11.8). |
| `localStorage` unavailable | `perfEnabled()` uses only `?perf`; the chord toggles for the session. |
| `navigator.clipboard` unavailable | JSON stays selectable in the overlay `<textarea>`. |
| Benchmark interrupted (Escape, mode change, interior error) | Runner stops, restores `playerControl.locked` and input, and shows the partial report. |
| Interior throws while cached floors are mounted | Existing `InteriorBoundary` leaves the building; the Floor_Cache is cleared. |
| Private WebKit API is the only path to 120 Hz | Not adopted until the user approves; 16.6 ms budget applies. |

## Testing Strategy

### Tooling

- Add `vitest`, `fast-check` and `@vitest/coverage-v8` as `web/` devDependencies; `pnpm test` runs `vitest --run`. Tests live in `__tests__/` folders next to the code (`perf/__tests__/`, `world/cull/__tests__/`, `world/shadows/__tests__/`, `characters/__tests__/`, `interior/__tests__/`, `explore/__tests__/`), following the existing style of `interior/__tests__/`.
- Every pure module above has no React or renderer import, so tests run in the default Node environment.

### Property tests

- One fast-check property test per Correctness Property, at least 100 runs each (`fc.assert(prop, { numRuns: 100 })`; 10,000-step movement uses `numRuns: 100` with step sequences generated per run).
- Each test carries the tag comment `// Feature: office-performance-and-feel, Property N: <title>`.
- Generators: frusta from random camera pose, FOV 30° to 90° and aspect 1 to 2.5; spheres in a 700 m box; distances clustered around LOD boundaries (to exercise hysteresis); furniture placements from the real `layoutFor(level, seed)` for random seeds plus random boxes; wall angles 5° to 85°; mouse event streams with random warp insertion.

### Example and unit tests

- `perfEnabled()` with and without `?perf`, stored flag and chord.
- Asset_Pipeline: run twice on a two-asset fixture and compare SHA-256 of outputs (Requirement 15.9); fake `toktx` on `PATH` printing an old version gives exit 1 (15.3); source files' hashes unchanged (15.10).
- Benchmark Escape handling with a fake input target.
- Floor_Cache: arriving at a cached floor creates zero materials (count `Material` constructions with a spy).

### Benchmark runs (measurement, not CI)

- After each phase, run the Benchmark_Runner in the Release_App on the Reference_Mac in both Themes, copy the JSON into the Measurements table "after" column, and capture the 5 fixed viewpoints (Requirement 3).
- Checks read from the report: outdoor triangles ≤ 1.5M and draw calls ≤ 150 (5.3), Frame_P95 ≤ Frame_Budget (5.1, 5.2), zero Long_Frames in walk-in, ride and Theme_Switch segments (5.4, 18.4), `programsAtEnd == programsAtStart` for every segment (17.2), character Texture_Memory_Estimate ≤ 325 MB (16.3), culling CPU time ≤ 1 ms and label CPU time ≤ 0.5 ms from `performance.now()` spans recorded in the report (6.4, 10.4).
- Display_Rate is read from the report header for Requirement 4.

### Visual checks

- Side-by-side screenshots for LOD0 parity near the camera (7.1), Hero_Asset parity (16.4), window composition indoors (8.4), impostor match per Theme (7.5, 7.6), and both Themes for every new visual (25.1).
- Plain_Browser smoke run of the scene, overlay and benchmark with the console open (25.2).

### Gates per phase

`pnpm typecheck`, `pnpm test` and `make web-build` all exit 0 (25.4). A grep check in the test suite fails if a brand hex appears outside `brand.ts`, `base.css` and `Brand.swift` (25.3).

## Decisions recorded during implementation

Filled during implementation: the 120 Hz investigation result, whether cascaded shadow maps were needed and why, and any regression with its cause.

### Group B: world culling, LOD, shadows and colliders (phase 2, task 15 of phase 3)

**Measured before and after (2026-11-15).** Vite dev server, Chrome 157 headless on an Apple M5 (ANGLE Metal), canvas 2048×1536 at dpr 2, `renderer.info` summed over every pass of one frame (shadow maps included), steady state after the camera settled. "Before" is commit `3b2ad27`; the same viewpoints in the desktop app's browser pane gave the same numbers.

| Viewpoint | Before: calls / triangles | After: calls / triangles |
| --- | --- | --- |
| Tree line: player at (215, 40), yaw −1.28 | 161 / 29.23M | 142 / 0.99M |
| Woods: player at (135, 95), yaw 0.785 | 92 / 29.18M | 68 / 1.42M |
| Next to a tree: player at (70, 60), yaw 3.64 | 145 / 29.22M | 130 / 1.29M |
| World-view overview: camera (270, 170, 270) → (0, 4, 0) | 202 / 29.25M | 132 / 0.56M |
| Inside the HQ, floor 2 at (8, 8), yaw 0.9, looking out | 102 / 5.10M | 103 / 2.80M |

Outdoors every viewpoint is within Requirement 5.3 (≤ 1.5M triangles, ≤ 150 calls). Inside the HQ the outdoor share fell from about 2.4M to 0.16M triangles; the remaining 2.6M is the interior floor itself (Group C/D). Culling and LOD selection cost 0.2 ms median, 0.3 ms p95 per frame while walking through the woods (6.4). The cascade re-renders every frame for now (see the skip rule below): 33 calls and about 0.33M triangles of the totals above.

**Screenshots** at the five viewpoints, before and after, in both Themes (the outdoor world does not change with the Theme): canopy, bushes and window composition match; tree region means differ by about one level of 255 between LOD1 and impostors; shadows next to the player are visibly sharper; the dappled shadows under trees within 40 m show more leaf detail than before.

**LOD1 is generated at runtime, without meshoptimizer.** Adding `meshoptimizer` as a dependency was refused by this session's permission policy, and an edge-collapse simplifier cannot reduce foliage anyway: the leaves are thousands of disconnected two-triangle cards or 24-triangle clusters. `world/cull/simplify.ts` therefore does stochastic pruning for leaves (keep a seeded 30 % of the clusters, scale each by 1/√0.3 about its centre, so the canopy keeps its coverage) and vertex clustering on a 15 cm grid for bark and other solid parts. Result, LOD0 → LOD1: gleditsia leaves 34.5k → 10.5k and bark 5.0k → 1.1k–2.6k; leafy 17.9k → 5.3k and 10.0k → 1.4k; pine 5.0k → 1.5k and 19.9k → 1.8k; palm fronds 11.0k → 3.2k and trunk/crown 2.5k → 0.6k–0.9k. It costs about 77 ms once, when the tree models arrive. When phase 3's `MSFT_lod` meshes exist, Trees.tsx passes them as `levels[1]` instead.

**LOD bands.** Trees: LOD0 below 25 m, LOD1 to 150 m, impostors beyond. Bushes and rocks: LOD0 below 25 m, LOD1 to 90 m, LOD2 beyond, in 16 m chunks. Their LOD1 and LOD2 are the same procedural shapes at lower icosahedron subdivision (a quarter and a sixteenth of the triangles), not impostors: cheaper than a billboard and they follow the material automatically. Distances are to the nearest point of the unit's bounding sphere, so any tree that reaches into the Near_Zone is LOD0.

**Crossfade and hysteresis.** The drawn blend depends on distance only: inside the band [start, start + 2 m] both levels draw with complementary 4×4 Bayer dither codes (`ditherCode`), so nothing pops even when the held level flips. The held level, with 1 m hysteresis around the band's centre, drives the discrete choices: which mesh casts into the cascade (LOD0 or LOD1, no dither in shadow maps). The LOD0 band starts at 25 m, so everything nearer is pure LOD0 (7.1).

**Impostors.** Hemi-octahedral, 8×8 views per model. Atlases: albedo 1024² sRGB, and a 512² atlas packing an octahedral normal, a visibility term and coverage. Lighting happens in the shader with the live sun and sky, so instances of any yaw are lit from the right side. Visibility is a shadow test against a depth map of the model seen from straight above; it does not depend on yaw and gives the canopy the dark interior the real model gets from its own shadows. The sun and sky factors (0.85 and 1.0) were calibrated against LOD1 at the same distance. The alpha test is stochastic, so sparse canopies stay see-through after mip averaging. Nine tree models use about 60 MB with mipmaps. Bakes run one row of views per frame. The first bake happens when the trees load. (Removed: the Theme_Switch rebake; there is no Theme store.) After a Theme_Switch every model rebaked over about 150 frames with no frame above 28 ms in headless Chrome. Until a model's atlas exists it draws LOD1 at any distance.

**Where culling runs.** `CullSystem` runs in `scene.onBeforeRender` (`world/renderHooks.ts`), not in `useFrame`: it sees this frame's camera after every camera mover ran, and before three.js culls objects and draws shadow maps. A tree entering the view at a turn is never a frame late. Renders by other cameras get every instance at its farthest level (`setFullView`). The towers' reflection probes are such renders: they used to draw 6 × 29M triangles in each probe frame at startup; they now draw impostors.

**Single cascade, no CSM (11.8).** One 2048² cascade, 80 m square, gives 3.9 cm texels (before: 16 cm), within the 8 cm limit with room to spare, so three.js's CSM addon is not used. Three r187 also ships a `SunLight` addon with two view-split cascades. It re-renders both every frame and has no static map, so it does not meet Requirement 12. The ShadowSystem uses two directional lights instead, plus a patch of `lights_fragment_begin` (`shadows/shadowChunks.ts`):
- light 0 carries the sun and its map is the cascade;
- light 1 has intensity 0 and its map is the static island map;
- the patch blends the two maps over the cascade's 2.5 m border, measured in the cascade's own shadow UV.

The patch applies only when exactly two directional lights cast shadows. Any other count falls back to stock three.js. When the camera is more than 140 m from its focus (the world-view orbit), the cascade parks after one empty render, and the static map shades everything.

**Cascade skip rule (11.5) depends on characters.** The cascade skips a render when its texel-snapped fit is unchanged and no Dynamic_Caster reported movement through `markDynamicCasterMoved()`. Until the first such call it re-renders every frame. Characters do not call it. The helicopter (`heli/Helicopter.tsx`) calls it while it is not parked.

**Static map (12).** It renders once at start, then on each Scene_Change: cull model registered or removed, ShadowSystem mount (sun direction), and leaving the HQ. Several changes in one frame coalesce into one render, and nothing renders inside the HQ. Casters opt in with layer `SHADOW_STATIC`: the towers, plus every Vegetation instance at LOD1. Same ±330 m area as before (12.4).

**Buildings.** Each lot's glass, solid and lights meshes were already culled per mesh by three.js, so each mesh is its own Cull_Unit (6.1). They get no LOD: towers are under 1 % of the triangles. They now cast into both maps.

**Blob shadows (13)** live in `world/shadows/BlobShadows.tsx` with a registry (`registerBlob`, `unregisterBlob`, `blobWeight`), not in `characters/`, so Group B did not edit `Character.tsx`; the main session wires characters to it. Ground height outdoors comes from the explore walkable surface (`surfaceHeight`), because `groundHeight` alone misses the plaza, roads and forecourts. Indoors the blob sits at the character's feet.

**Colliders (19).** `colliderQueue.ts` drains in MessageChannel tasks of 4 ms. `requestIdleCallback` is not used because WKWebView does not have it. Queries never build: an unbuilt collider answers with its box entry distance and jumps the queue. The Worker path (meshes over 20,000 triangles) is in place, but no current mesh is that large; the largest tower mesh is about 7k triangles.

**Regressions.** None measured. The impostor colour difference stays within about one level of 255 in tree regions.

**Benchmark_Runner on this branch** (after merging `perf-overhaul`; headless Chrome 157 on the M5, Dev_Server, seed 1, 60 Hz, Adaptive_DPR lowered to 1.25 under the headless GPU). Group A's baseline from the table below is in brackets. The `cull` span averaged 0.17 ms, max 0.4 ms, in every segment.

| Segment | Peak draw calls | Peak triangles | Longest frame (ms) |
| --- | --- | --- | --- |
| outdoor | 87 [122] | 1.16M [29.2M] | 22 |
| walk-in | 192 [194] | 1.55M [29.2M] | 697 [2503] |
| ride-1 | 149 [148] | 2.46M [4.6M] | 733 [3083] |
| ride-26 | 103 [102] | 1.29M [3.5M] | 39 |
| ride-27 | 103 [102] | 0.91M [3.0M] | 36 |

The walk-in peak of 192 calls is at the doorway, where the outdoor scene and the Lobby both draw. The long frames in walk-in and ride-1 are floor builds and program compiles (66 → 102 programs), which are phase 3's work.

### Group A (perf/), 2026-11-15

- **Two mounts instead of one `PerfRoot`.** R3F's reconciler can't render DOM elements, and a portal from inside `<Canvas>` doesn't reach the DOM. So `PerfRoot` (DOM: overlay + ⌃⌥⌘P chord) mounts next to the canvas, and `PerfProbe` (in-canvas: Adaptive_DPR, frame/render sampling, the benchmark tick) mounts inside it. Both are one-line mounts in `OfficeScene.tsx`.
- **Adaptive_DPR owns the Canvas `dpr` prop.** R3F re-applies its `dpr` prop on every Canvas render (`configure`), so a ratio set with `setDpr` alone gets reset. `perf/dprStore.ts` holds the ratio, the Canvas takes `dpr={useAdaptiveDpr()}`, and `AdaptiveDpr` is the only writer. A fixed ratio stops R3F following display changes, so `AdaptiveDpr` watches `(resolution: Ndppx)` itself and starts again at the new Max_DPR.
- **Frame_Budget comes from the refresh rate, not the frame rate.** Under GPU load the rAF rate drops while the screen still refreshes at 120 Hz. `refreshEstimate` snaps each stall-free window's median rate to 60 or 120 Hz, and the session keeps the highest seen. Taking the fastest 10% of frames instead read 95 Hz on a 60 Hz pane (timing jitter), so it was dropped. Frames over 250 ms (loading stalls, a hidden window) are left out of the DPR windows: resolution can't fix them.
- **Benchmark runner.** The run logic is `perf/benchmarkRun.ts` (no React or three.js, dependencies injected, so the Escape test runs in Node). `perf/BenchmarkRunner.ts` wires it to `playerControl`, `exploreInput.suspended` (added in `explore/input.ts`), `interiorStore` and `hqFrame`. Outdoors the player glides between path samples 0.25 path-seconds apart, with glide durations scaled by the measured wall-time per path-time, so positions follow path time at any frame rate. A ride segment rides up, waits, rides back to the lobby, and holds the path clock at its end until the lift is back (20 s cap). The runner must start outdoors.
- **`readRenderStats(frames, last, programs)`.** It takes the program count instead of the renderer, so the overlay can read stats without holding the renderer. Texture_Memory_Estimate = textures of visible materials (incl. shader uniforms and `scene.environment`) found by a 1 Hz scan, plus the `registerTexture` registry.
- **Brand gate.** `src/__tests__/brandHex.test.ts` reads sources through `import.meta.glob(..., { query: "?raw" })`, so no `@types/node` is needed. White is excluded: it is a brand token but also plain neutral white (material defaults, text). `interior/screens.ts` now takes its accent colors from `brand`.
- **Dev_Server benchmark, seed 1 (2026-11-15, built-in browser pane 894×922, 60 Hz).** The GPU was shared with four other dev sessions, so fps/p95 are pessimistic; counts are exact. The ~1 s long frames outdoors are pane throttling, not the app.

  | Segment | fps | p95 ms | longest ms | draw calls | triangles | texture MB | programs |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | outdoor | 32 | 35.0 | 1035* | 122 | 29.2M | 141 | 62→62 |
  | walk-in | 36 | 33.4 | 2503 | 194 | 29.2M | 494 | 62→98 |
  | ride-1 | 44 | 18.0 | 3083 | 148 | 4.6M | 1303 | 98→103 |
  | ride-26 | 52 | 17.7 | 1033* | 102 | 3.5M | 494 | 103→103 |
  | ride-27 | 52 | 17.9 | 1017* | 102 | 3.0M | 494 | 103→103 |
### 120 Hz investigation (Requirement 4, task 4.1), 2026-11-15

- **Reference Mac display.** The Mac this was built and measured on (Mac17,4, built-in Liquid Retina) reports `NSScreen.maximumFramesPerSecond == 60`: it is not a ProMotion display. A 120 Hz rate could not be measured on it, before or after.
- **Measured.** A temporary probe (not committed) in the Release_App (`polly://app/office.html`, no backend) reported `screenMax=60`, high-rate request `false`. Its `requestAnimationFrame` count came back 0 with `document.visibilityState == "hidden"`: the window had opened behind other windows on another Space, and WebKit pauses rAF for hidden pages. A count in a visible window would have meant taking over the screen, and on this 60 Hz display it can be at most 60 Hz. Frame_Budget on this Mac is therefore the 60 Hz fallback, 16.6 ms (Requirement 4.5).
- **Methods.** (1) Baseline default `WKWebViewConfiguration`: unchanged. (2) Public API, adopted: `SurfaceWebView` (`apps/macos/Polly/Web/WebSurface.swift`) runs `NSView.displayLink(target:selector:)` with `preferredFrameRateRange = (min 80, max 120, preferred 120)` while `wantsHighFrameRate` is set (`OfficeModel.sendVisible`), the window is visible (`occlusionState`) and its screen reports `maximumFramesPerSecond >= 120`. It stops when any of those turns false (screen and occlusion changes are observed). It is inert on this Mac. Whether WebKit's rAF follows the window's display link rate is **not yet verified**: it needs a ProMotion Mac, measuring with the Perf_Overlay's Display_Rate, with `wantsHighFrameRate` on and then off. (3) Private `WKPreferences` feature toggle (the "prefer page rendering updates near 60 fps" internal feature through `_setEnabled:forFeature:`): **not tried and not adopted**; it needs the user's approval (Requirement 4.3).

### Collision, sliding and camera (Requirements 20 to 23, tasks 20 to 22), 2026-11-15

- **One adapter for interior collision**, `explore/interiorObstacles.ts`. It reads `layoutFor(level, seed).walkable.blockers` and treats each blocker as an oriented box at its own rect, with no margin grow. A future `angle` field (radians, three.js `rotation.y` about the rect's centre, `rect` being the unturned extent) is honoured. Walls are the outline of (wall octagon ∪ walkable extensions) as segments, so the lobby doorway and corridor are exact. Body_Radius is 0.3 m (`explore/constants.ts` `BODY_RADIUS`), replacing the old 0.4 m `BODY_MARGIN` grow for the player only. `interior/dimensions.ts` keeps `BODY_MARGIN` as a deprecated alias equal to `BODY_RADIUS` (0.3 m).
- **Outdoor obstacles**, `explore/outdoorObstacles.ts`. Tower ground-floor outlines come from the lot data: boxes, circles for round towers, and the chamfered octagon for `hq` and `chamfer` towers. Before this, their square footprints blocked the cut corners invisibly. Everything else (walls, columns, pilasters, planters, benches) is found by a 32-ray fan at knee and chest height against the collider BVH. Runs of hits on one flat surface merge into a single segment, so a flat wall has no vertices along it. `realWorld.isWalkable` is now water only (`onLand`); towers are slide obstacles instead of a 0.4 m-grown walkability test.
- **`slideStep` solver.** Substeps of at most `radius / 2`. In each substep, touching contacts (and any contact the move would end inside) become linear bounds `m · n >= -gap`, solved exactly for one or two active bounds: one bound slides, two meet at the concave corner point. A push-out pass then catches the second-order part of curved contacts, and a substep that does not settle is cancelled. All obstacles are convex, so the bounds never let the body end inside one. The first version (push-out only) hopped between two near-corner spots at about 5 mm per frame, and bounding contacts that were still ahead made flat probed walls 5% slow at chain vertices. Both are fixed and covered by Property 18.
- **Movement feedback.** `PlayerState.moved` (the distance actually covered per second) drives the walk/run clip, the playback rate and the camera recentre. `speed` keeps the speed asked for while sliding, so a slide along a wall runs at speed × sin θ. Before, the speed was clamped to the blocked speed whenever under 60% got through, which made oblique pushes nearly stop. Head-on pushes (under 10% gets through) still bring the legs to rest.
- **Camera.** `clearSpan` returns the ease target (second-nearest bundle hit − 0.3 m, as before) and a hard limit (the same hit + 0.2 m, inside the 0.3 m near plane: Requirement 22.6). `stepOcclusion` uses a critically damped spring that settles within 0.15 s (ω = 6.64 / 0.15), a 0.25 s clear hold and a 0.6 s smootherstep ease out. When the near-plane limit clamps the distance, the spring's velocity is reset, which removed a second follow-up pop after each clamp. On a simulated 360° orbit at each walkable 2.5 m grid point of Floor 1 (131 spots), frame-to-frame jumps over 0.3 m: old snap rule 62 (45°/s) and 84 (90°/s); new easing 52 and 52. The jumps that remain are tall walls, the core and partitions crossing the centre ray, where the near-plane rule forces the move. Widening the look-ahead ring (0.5 m and 0.8 m) made it worse (191 and 228 jumps, more time pulled in), so it was not adopted. Leaving out low and small blockers (top under 1.2 m or largest extent under 0.3 m) changed nothing on that orbit, because rays from the 1.55 m pivot climb over them. It matters when the camera looks down over furniture.
- **Mouse look.** `LOOK_TAU` is 16 ms rather than 16.7 ms: 3τ = 16.7 ms is 50.1 ms, just past Requirement 23.3's 50 ms. Native answers every `office.recenterMouse` request with an `office.recenterMouse` message carrying `warp: {dx, dy}` in CSS pixels, sent **before** the warp so it reaches the page ahead of the jumped pointer event. The page keeps one request in flight (250 ms timeout). The filter matches a notice to the event that moved at least half the offset along it, in either order, within 0.25 s. If WebKit's `movementX` does not include warps at all, nothing ever matches and every event passes unchanged. Not yet checked in the app with a real mouse (needs a hands-on session): whether WebKit's `movementX` carries the warp, and the side-by-side smoothness comparison with pointer lock (Requirement 23.4).
- **Not verified by hand.** The built-in browser pane was hidden during this work, so the page's rAF was throttled and walking could not be watched live. Verification used the live dev page's own modules (real collider BVH and real layouts), stepped headlessly. The HQ facade slide ran at 1.03 m/s for a 45° push (expected 1.45 × sin 45° = 1.03). The player stops in the concave corners at the 0.5 m stone pilasters of the HQ and the round towers: visible geometry, so correct. Of 207 straight approaches to Floor 1 furniture, 170 ended within 0.1 m, 32 stopped against another piece in between, and 5 started outside the walls (harness artifact).


### Integration, 2026-11-15

- **Adaptive_DPR reads dropped frames, not frame time under budget.** On a vsynced display, rAF intervals are whole refresh intervals. At a perfect 60 Hz the P95 is ~16.7-16.9 ms, just above the 16.6 ms budget, so Requirement 14.2 as written lowered a scene that made every frame (measured: DPR fell to 1.0 at a steady 60 fps). 14.3's "below 75% of budget" can never happen at vsync, so the ratio never came back up. `stepDpr` now treats P95 > 1.2 × budget as over (more than 5% of frames missed vsync) and P95 ≤ 1.1 × budget as on time, keeping the 2-window lower / 3-window raise / 0.25 step / 2 s hold. After a lowering, the ratio that dropped frames is a ceiling for a back-off of 30 s that doubles up to 5 min, so it never oscillates. Windows containing a frame over 100 ms (loading, compiling) are discarded. Property 11's test follows the new thresholds and adds two example tests (a vsynced 60 Hz keeps DPR 2; the back-off).
- **Ride camera.** `Explorer` drives distance and pitch from `interiorSession.rideBlend` while a ride runs: from the rig at ride start toward RIDE_CAM as the doors close, held during travel, back to INTERIOR_CAM as they open. The place blend is kept settled, so nothing moves again when the ride ends.
- **Floor warm-up** keeps its own `compileAsync` + `initTexture` until the character branch's `warmup()` lands. `collidersBuiltFor` stays `true`: interior collision is pure layout data, with no BVH to build.

### Group C: characters and asset pipeline (2026-11-15)

- **toktx.** `brew install ktx-software` finds no formula here. With the user's approval, the official Khronos release (KTX-Software 4.4.2, Darwin arm64 `.pkg`, SHA-256 checked against the GitHub asset digest, signed by The Khronos Group and notarized) is unpacked into a scratch folder and passed with `TOKTX`; nothing is installed. `web/scripts/assets/README.md` has the steps. Output is byte-identical across runs.
- **Hero texture settings, from a close-up comparison** (face at 0.6 m, two avatars, per-pixel difference from the Source_Asset, grey levels): UASTC 2048 colour and normal without RDO: p99 3, 0.15% of pixels over 8. With RDO on normals: p99 4–5. Colour at 1024: p99 7–10, and the tie pattern and lip line visibly lose detail. Colour and normal at 1024: p99 12–13. Chosen: colour and normal UASTC 2048 without RDO, roughness 1024 UASTC with light RDO.
- **Hero geometry at 16 bits.** At meshopt's default 14/10/12-bit positions, normals and UVs, the same close-up showed shading differences along the nose and brows (p99 5, 0.48% of pixels over 8). At 16 bits: p99 1, 0.09% over 8, for about 5% larger files.
- **Character texture memory (measured, the 10 avatars of the Benchmark_Path, perf `estimateTextureBytes`):** 1152 MB → 288 MB (25%), all ASTC 4×4 on Apple M5. Every avatar is 117 or 96 MB → 29 or 24 MB.
- **Disk size.** `models-opt/` is 693 MB against 177 MB of sources: UASTC without RDO is about 8 bits per texel before zstd, against WebP. Each avatar is 10.5–16 MB. The user chose to generate it at build time instead of committing it. `models-opt/` is git-ignored. `pnpm build` runs the pipeline with `--if-available`, which is incremental (`.cache.json`) and warns and continues with the source models when toktx is missing. At run time the loader reads `models-opt/index.json` once and chooses per file, so an unlisted file costs no failed request. The source models stay in the bundle as the fallback.
- **No `--normal_mode`.** It stores X in RGB and Y in alpha, which three.js's normal-map chunk does not read. Normal maps are plain linear UASTC.
- **Vegetation keeps float positions.** `world/Trees.tsx` bakes `matrixWorld` into a clone of the raw geometry, and a normalized int16 position cannot hold metres. Normals and UVs are still quantized. Characters and props use meshopt `medium` (14-bit positions, 10-bit normals). At 0.9 m, side-by-side avatars showed no visible difference.
- **MSFT_lod.** gltf-transform has no MSFT_lod support and three.js ignores it, so the pipeline writes it with a small extension. The Asset_Loader puts the levels on `userData.lods` (`[lod1]`, or `[lod1, impostor]` with `userData.impostor`).
- **Meshopt decoder** is the three.js ES module (WebAssembly inlined) bundled by Vite, not a copy in `public/meshopt/`. The BasisU transcoder is in `public/basis/` (576 KB).
- **One parse per URL.** R3F's `useLoader` caches by the whole input array. A preload of many URLs and a Character's single URL therefore parsed the same GLB twice, with two copies of its textures on the GPU. `AssetGLTFLoader` caches per URL.
- **Warm materials are kept.** three.js frees a program when its last material is disposed, and floors dispose their agents on every Ride. The preload keeps one warmed material set per avatar, so character programs survive. After the Loading_State, walk-in and Rides compile **zero character programs**. The remaining compiles are interior model materials (35 at walk-in, 8 on the first Ride), which belong to the interior prewarm and Floor_Cache.
- **Tier visibility on an inner group.** The tier hides an inner group, because `Explorer` already toggles the player's outer group during camera flights. The player is always `near`.
- **Labels.** `LabelLayer` renders through one React root on a detached host. React clears a root's own container on first commit, which removed the label elements.
- **`?perf` benchmark, seed 1, two runs each** (headless Chrome 157, ANGLE Metal on Apple M5, 1280×713 at dpr 1, Dev_Server, other sessions sharing the machine). Before = perf-overhaul 19bb333, after = this branch with KTX2 characters:

  | Segment | Longest frame (ms) | Long_Frames | Programs | Texture MB |
  | --- | --- | --- | --- | --- |
  | walk-in | 2461, 2015 → 1015, 1296 | 14, 27 → 3, 4 | +35 → +36 (all interior models) | 494 → 547 |
  | ride-1 | 3527, 4322 → 144, 274 | 46, 57 → 2, 7 | +10 → +8 (interior props) | 1303 → 556 |
  | ride-26 / ride-27 | 93–256 → 23–122 | 3–7 → 0–3 | 0 → 0 | 494 → 547 |

  Labels: 0.01–0.03 ms per frame on average, at most 0.3 ms. The outdoor segment varied between runs in both builds (133 or 524 draw calls), so it is left out. Texture MB after is flat because the preload registers all 10 avatars at load.
- **Earlier measurement (headless Chrome 157, ANGLE Metal on Apple M5, dpr 2, Dev_Server, source textures in both builds, base 3b2ad27 vs branch):** shader programs at ready 62 → 77 (character preload). Walk-in longest frame 5382/2022 ms → 728/864 ms (two runs each). First Ride longest frame 1599/1729 ms → 370/257 ms, with new programs 18/8 → 8/8. Second Ride programs −5/−4 (freed and later recompiled) → 0. Other sessions were running on the same machine, so frame times are noisy. These are not Release_App numbers.

### Integration of the character branch, 2026-11-15

- **Floor warm-up** now calls the shared `warmup()` (compileAsync, then texture uploads sliced at 4 ms per frame and registered with the perf overlay), showing the hidden floor only for the synchronous start of the call. `collidersBuiltFor` stays `true`: interior floors register no BVH colliders.
- **Blob shadows:** every `Character` registers a blob (radius 0.45 m) whose position is its outer group's world position. A blob is skipped while the character isn't drawn. The detail tier also treats a character on a hidden cached floor as off-screen, so those characters neither animate nor cast a blob.
- **Interior models** (`FurnitureKit`, `Decor`) load through `AssetGLTFLoader` with `optimizedUrl`, so furniture uses the KTX2/meshopt files when the index lists them and the source otherwise. Trees stay on the plain `GLTFLoader`: their textures are separate image files the pipeline doesn't touch, so the optimized tree GLBs would only save download size, not VRAM. The runtime LOD from Group B is already in place.
- (Removed: the Theme store was deleted; seasons now dress the CEO office only, in `interior/seasons/`.) **Theme-switch warm-up** is registered once, by `InteriorRuntime`. The character preload's copy was dropped, since both registered the same `prewarmInterior`.
- **Manifest:** entries added for the seven CEO-suite models from the interior redesign (books, bust, guest_chair, lounge_mid, plant_pot, sofa_leather, vase_brass). Until the next `pnpm build` with toktx, they load from source.


### Final benchmark, 2026-11-15 (integrated `perf-overhaul`)

Headless Chrome on the M5 (ANGLE Metal), 1440×813 CSS px at device scale 2, Dev_Server, seed 1, benchmark started after 40 s of settling. "Before" is `19bb333` (perf tools only, the original scene); its old Adaptive_DPR rule had already dropped it to DPR 1, so it rendered about a quarter of the pixels of a DPR 2 run. Headless Chrome has no real vsync: its frame intervals jitter around 17-19 ms, so P95 sits at the edge of the 60 Hz budget and Adaptive_DPR is more cautious there than on a real display. The Release_App rows of the Measurements table still need a ProMotion Mac.

| Segment | Draw calls | Triangles | Longest frame (ms) | Frames > 50 ms | Texture MB | Programs compiled in segment |
| --- | --- | --- | --- | --- | --- | --- |
| outdoor | 133 → 94 | 29.22M → 0.98M | 53 → 26 | 1 → 0 | 141 → 659* | 0 → 0 |
| walk-in | 226 → 135 | 29.22M → 1.26M | 418 → 35-156 | 3 → 0-2 | 494 → 662* | 32 → 1 |
| ride-1 (first visit) | 311 → 178 | 8.59M → 2.78M | 1135 → 96-393 | 3 → 3-15 | 1303 → 676 | 8 → 4 |
| ride-26 | 111 → 131 | 3.40M → 1.26M | 80 → 28-47 | 9 → 0 | 494 → 676 | 0 → 0 |
| ride-27 | 111 → 131 | 2.91M → 1.26M | 72 → 23-60 | 2 → 0-1 | 494 → 676 | 0 → 0 |

\* The "after" texture figure includes everything preloaded and warmed up front (all characters in KTX2, the hidden lobby, impostor atlases, shadow maps), so it no longer grows during the run. Peak texture memory fell from 1303 MB to 676 MB, and character textures from 1152 MB to 288 MB.

Ranges are across three runs; the first ride's worst frame varies the most (96-393 ms). It is the React mount of the destination floor's furniture groups, before the warm-up starts. Next step if it matters: mount the most likely next floor hidden while idle in the lobby, the same way the lobby is pre-mounted outdoors.

- **Adaptive_DPR startup grace.** No decisions in the first 20 s: startup work (impostor rows, collider slices, texture slices) otherwise lowered the ratio before anyone moved. Windows containing a frame over 4 refresh intervals (at least 33 ms, at most 100 ms) are discarded as loading, not fill rate.

### First-ride hitch (after the final benchmark)

Profiling the first ride showed three costs, none of them React itself:

- Creating the lift tick's `AudioContext` on the floor pick (~94 ms, the audio device opening). `prepareDing` now creates it at startup, suspended; the pick only resumes it.
- Each arriving agent walked its skeleton by name for every clip track and raycast its skinned body for the badge (~30 ms per agent, all in the mount frame). `characters/rigTemplate.ts` measures bounds, chest mount and trimmed clips once per avatar (the preload does the page's avatars during loading); copies only clone.
- Furniture and decor model programs were compiled during the ride (the startup prewarm covered shell and kit materials only). `interior/ModelPrewarm.tsx` prepares every model (one per frame) and compiles it instanced, with uploads sliced, 7 s after load. The clock's glass no longer uses physical transmission, which forced an extra opaque-scene pass every frame it was in view.

Headless benchmark, ride-1: longest frame 393 → 44–115 ms, frames over 50 ms 15 → 0–3, programs compiled during the ride 4 → 0. The remaining 70–100 ms frames show up in every segment, the outdoor one included, so they are headless scheduling noise, not ride work.

### Lift cabin

The cabin is lined in the style of a hotel lift (`interior/liftCabin.ts`):
- **Walls:** oak veneer panels, with a fluted walnut side wall.
- **Panels:** a brushed-steel strip on the back wall carries a lit floor display and backlit dot buttons. A smaller operating panel sits beside the doors.
- **Ceiling and floor:** a stone floor in a bronze border, and an oak ceiling floating in a lit cove (hidden in the Dollhouse).
- **Doors:** oak leaves.
- **Doorway:** bronze face frames with dark reveals through the wall. A dark pocket skin sits in front of the plaster jamb; the leaves slide 1.5 cm past it, so no plaster edge or z-fighting shows in the doorway.

It reuses the existing surface textures (CC0 oak and walnut veneer, marble). Each plate and height builds its geometry once, merged per material: +2 draw calls and about 3k triangles per floor, no new lights, and no programs compiled during rides.

### HQ approach (task 25, 2026-11-16)

**Problem.** Walking up to the HQ, the entrance glass showed only reflections and the painted rooms of the curtain-wall shader: the lobby was mounted and warmed but hidden outdoors. At the door, entering made the whole lobby visible in one frame: 81 to 85 objects drawn for the first time (new GPU pipeline and vertex state per program and geometry, which `compileAsync` does not cover) plus one program, 100 to 230 ms of script in each of the two crossing frames, and the GPU stall behind it.

**Decision.** Near the HQ (camera within 50 m of the lobby centre) the lobby is shown from outside. It waits for its warm-up, then a staggered reveal (`interior/reveal.ts`) shows it two materials per frame, each batch drawn once with frustum culling off so the parts not in view are first-drawn too. Once revealed, the HQ's lobby band and porch glazing fade from painted rooms to blended see-through glass over 0.6 s; going away, the glass shuts before the lobby hides. Seen from outside, the lobby casts no sun shadow (the cascade re-renders every frame outdoors, and the interior never reaches the frozen maps inside). The towers' reflection probes skip the interior and the characters (`world/probeSkip.ts`): the frame-420 sweep, a few seconds after load while the player walks from the spawn by the doors, was compiling the characters' render-target program variants, 7 programs in a 3.3 s frame in one run.

**Measured** (Vite dev, headless Chrome on the M5, ANGLE Metal, 1280×800 at dpr 2, walk from 60 m to 12 m in front of the doors at about 3 m/s; "before" is `48a20b1`). The machine ran at a load average of 200 to 280 from other work during these runs, so wall-clock frame times are not comparable between runs; the counts below are deterministic.

| | Before | After |
| --- | --- | --- |
| First draws in the door crossing (6 runs, both Themes) | 81 to 85 in one frame | 0 |
| Programs compiled walking in | 0 to 1 | 0 |
| Script time in the crossing frame(s) | 99 + 130 ms, 78 + 232 ms | 56 to 58 ms (15 ms of it sampled JS, the rest descheduled) |
| First draws per frame during the approach | up to 129 (probe sweep) | up to 6 (reveal), 127 when the probe sweep lands in the walk |
| Draw calls / triangles at 15 m from the doors | 106 / 0.92M | 193 / 1.56M |
| Draw calls / triangles 41 m out | 120 / 1.02M | 120 / 1.02M |

**Trade-off.** Within about 27 m of the doors the outdoor view exceeds the 150-call, 1.5M-triangle outdoor target of Requirement 5.3 (the lobby's 87 calls, mostly instanced furniture). That is still less than standing in the lobby (about 100 calls and 2.8M triangles), which the budget already accepts, and the view costs it only while the lobby is in view.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Theme store, Theme_Switch warm-up, impostor rebake on Theme_Switch, the Theme trigger of the static map and the report's `theme` field -> removed with the Theme store; seasons dress the CEO office only. Proof: `interior/themeStore.ts` and `interior/themes.ts` absent at HEAD, `web/src/office/interior/seasons/season.ts`, `web/src/office/world/impostors/impostorBaker.ts`, `web/src/office/perf/report.ts`.
- Floor keys `floorKey(level, seed, theme)` -> `floorKey(level, seed)`. Proof: `web/src/office/interior/floorKey.ts`.
- One `PerfRoot` mount -> `PerfRoot` (DOM) plus `PerfProbe` (in canvas), which mounts `AdaptiveDpr`. Proof: `web/src/office/perf/PerfRoot.tsx`, `web/src/office/perf/PerfProbe.tsx`, `web/src/office/OfficeScene.tsx`.
- `perf/BenchmarkRunner.tsx` -> `perf/BenchmarkRunner.ts` with the run logic in `perf/benchmarkRun.ts`. Proof: those files.
- Adaptive_DPR thresholds "above budget" and "below 75% of budget" -> above 1.2 x budget and at or below 1.1 x budget, with a 30 s to 5 min back-off ceiling. Proof: `web/src/office/perf/dprController.ts`.
- `CullSystem` in one `useFrame` -> a `scene.onBeforeRender` render hook. Proof: `web/src/office/world/cull/CullSystem.tsx`, `web/src/office/world/renderHooks.ts`.
- `world/impostors/ImpostorMesh.tsx` -> `ImpostorMesh.ts`. Proof: that file.
- Patched `lights_fragment` -> `lights_fragment_begin` in `shadowChunks.ts`, with two directional lights. Proof: `web/src/office/world/shadows/shadowChunks.ts`, `web/src/office/world/shadows/ShadowSystem.tsx`.
- `characters/BlobShadows.tsx` -> `world/shadows/BlobShadows.tsx`; ground from `surfaceHeight` or the feet; characters register a 0.45 m blob. The inverse fade of the real shadow and the characters' dynamic-caster report are not built; only the helicopter calls `markDynamicCasterMoved`. Proof: `web/src/office/world/shadows/BlobShadows.tsx`, `web/src/office/characters/Character.tsx`, `web/src/office/heli/Helicopter.tsx`.
- `characters/preload.ts` with `useGLTF.preload` -> `characters/preload.tsx` (`<CharacterPreload />`) loading through `AssetGLTFLoader`. Proof: `web/src/office/characters/preload.tsx`.
- `web/public/meshopt/` -> meshopt decoder bundled by Vite; only `web/public/basis/` is copied. Proof: `web/src/office/characters/loaders.ts`.
- Normal maps with `--normal_mode` -> no `--normal_mode`; hero normals without RDO; settings per role in `encoders.mjs`; toktx can come from `$TOKTX`. Proof: `web/scripts/assets/encoders.mjs`, `web/scripts/assets/toktx.mjs`.
- `configureLoaders()` at module load and `drainSync()` / `startBackground()` hooks -> `configureLoaders(gl)` in the Canvas `onCreated`; the collider queue drains in background tasks from the start and no caller runs `drainSync`. Proof: `web/src/office/OfficeScene.tsx`, `web/src/office/world/colliderQueue.ts`.
- Floor_Cache `visible={key === current}`, `pendingLevel`, colliders disabled by flag, cache cleared by `InteriorBoundary` -> `shown={k === current}`, `pending`, no interior BVH colliders (`collidersBuiltFor` is true), destination pinned, outdoors only the lobby (and a pending floor) stays. Proof: `web/src/office/interior/Interior.tsx`, `web/src/office/interior/interiorStore.ts`, `web/src/office/interior/floorCache.ts`, `web/src/office/interior/floorWarmup.ts`.
- Occlusion easing in `explore/followCamera.ts` -> applied in `explore/Explorer.tsx` with `clearSpan` from `followCamera.ts`. Proof: `web/src/office/explore/Explorer.tsx`.
- Lift doors from `doorOffset` -> from `easedDoor`, a smootherstep of the door's linear progress. Proof: `web/src/office/interior/Lift.tsx`, `web/src/office/interior/doorEase.ts`.
- `interior/` using the old `BODY_MARGIN` -> `BODY_MARGIN` is a deprecated alias equal to `BODY_RADIUS` (0.3 m). Proof: `web/src/office/interior/dimensions.ts`.
