# Requirements Document

## Introduction

This feature makes the 3D office in `web/src/office` (React Three Fiber 9, three.js 0.187, rendered in a WKWebView in the macOS app) render faster and feel smoother, with no visible quality loss near the camera. The approach is to choose what is drawn, how often it is redrawn, and at what detail, rather than to lower quality everywhere.

The feature covers four areas, delivered as four phases. Each phase is shippable on its own and is measured before and after:

1. A performance overlay and a repeatable benchmark (new folder `web/src/office/perf/`).
2. Culling and level of detail for trees, vegetation and city detail, the shadow rework, and adaptive resolution (`web/src/office/world/` and `OfficeScene.tsx`).
3. An asset pipeline (new folder `web/scripts/assets/`), compressed character textures, preloading and shader pre-compilation, and floor caching (`web/src/office/characters/`, `web/scripts/`, `web/src/office/interior/`).
4. Collision, the follow camera and the lift (`web/src/office/interior/` and `web/src/office/explore/`, plus `MouseRecenter.swift`).

`OfficeScene.tsx` is shared between phases 1, 2 and 3; each phase edits it in one designated task. Phase 3 also moves collider builds in `world/colliders.ts` off the hot path (Requirement 19). The tasks are grouped by file area (`perf/`; `world/`; `characters/` with `scripts/`; `interior/` with `explore/`) so that the groups can be built in parallel without editing the same files.

**Boundaries with other specs.** `character-explore-and-ui-revamp` owns Explore_Mode, the Movement_Controller and the Follow_Camera. `hq-interior-lobby-lift-floors` owns the Interior, the Lift, the Ride timeline (`RIDE` in `interior/ride.ts`) and `detailCull`. `hq-ceo-office-dollhouse-amenity` owns the Dollhouse and the Theme store (Removed: `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`). This feature changes how those parts render, load, collide and move. It does not change their rules (which floors exist, the Ride_Duration of 3.0 s, the mode toggle, the bridge messages, the Floor_Layout placements).

**Decisions taken in the clarify phase:**

- Asset tooling is Node glTF-Transform, `toktx` from KTX-Software, and meshoptimizer, added as `web/` devDependencies. The script lives in `web/scripts/assets/`. `web/scripts/characters/` stays as it is.
- Shadows use one fitted cascade that follows the player and camera. Static island shadows are rendered into a separate map that is re-rendered only on a Scene_Change. Only nearby objects cast real-time shadows. Distant characters get blob shadows. Full cascaded shadow maps are used only if the single cascade cannot beat today's near sharpness.
- 120 Hz is a measured investigation in the Release_App. If WKWebView caps `requestAnimationFrame` at 60 Hz, the finding is recorded and the 60 Hz fallback budget (Frame_P95 of 16.6 ms or less) applies.
- LOD levels are generated automatically with meshoptimizer simplification. The far level is a billboard impostor.
- The shared Perf_Overlay and Benchmark_Runner live in `web/src/office/perf/`.
- Tests are TypeScript with vitest and fast-check. `pnpm test` runs `vitest --run`.
- (Removed: the Theme store, `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`.) Every new visual works in both Themes and degrades without errors in a Plain_Browser. Colors come from Brand_Tokens only; no brand hex is hard-coded.
- Release_App measurements load `polly://app/office.html` and cannot depend on the backend, because Release builds do not bundle Python.

**Values to confirm against the code in design.** The following were not read while these requirements were written, so design SHALL confirm them: how the Perf_Overlay is enabled inside the Release_App (a URL parameter needs `PollySchemeHandler` and `WebSurfaces` to pass a query string; a key chord or a launch argument are alternatives); whether the Theme store in `interior/themeStore.ts` also restyles the outdoor world; which library `world/colliders.ts` uses for BVHs and where it builds them; how `characters/Character.tsx` positions its `<Html>` labels; and how `interior/Interior.tsx` mounts and unmounts floors today. `interior/ride.ts` `rideAdvance` already holds a Ride at 2.5 s while the destination is not ready; this feature widens what "ready" means rather than adding a second gate.

### Measurements

The "before" column holds the baseline measured on 2026-11-15 at `localhost:5173/office.html` with a device pixel ratio of 2. Rows marked "not measured" are recorded by phase 1 before any other change. The Release_App baseline is recorded by phase 1 in the same way. The "after" column is filled when each phase lands.

| Metric | Scenario | Before (2026-11-15, Dev_Server, dpr 2) | Target | After |
| --- | --- | --- | --- | --- |
| Triangles per frame | Outdoors, explore | ~29M | ≤ 1.5M | |
| Draw calls per frame | Outdoors, explore | 122 | ≤ 150 | |
| Triangles per frame | Inside the HQ | ~3M | Record | |
| Draw calls per frame | Inside the HQ | 70–100 | Record | |
| CPU time per frame | Inside the HQ | ~1–2 ms | Record | |
| Frame_P95 | Outdoors, Release_App, full window | Not measured | ≤ 8.3 ms (≤ 16.6 ms if 60 Hz cap) | |
| Frame_P95 | Inside the HQ, Release_App, full window | Not measured | ≤ 8.3 ms (≤ 16.6 ms if 60 Hz cap) | |
| `requestAnimationFrame` rate | Release_App, ProMotion display | Not measured | 120 Hz, or recorded cap | |
| Rendered pixels per frame | Full-size Retina window | ~7M (dpr 2) | Full dpr while within Frame_Budget | |
| Sun shadow map | Outdoors | 4096², 660 m ortho, re-rendered every frame | Static map re-rendered only on Scene_Change | |
| Shadow_Texel_Size near the player | Outdoors | ~16 cm | ≤ 8 cm | |
| Character texture memory | Any | 44 uncompressed 2048² textures, ~1.3 GB | ≤ 325 MB (≥ 4× lower) | |
| Shader programs compiled after Loading_State | Benchmark_Path | ~100, on first use | 0 | |
| Longest frame | Walk-in | 320 ms + 160 ms long tasks, then ~2 s at 15–20 fps | ≤ 50 ms | |
| Longest frame | First Ride to an unvisited floor | 1.25 s freeze at door open | ≤ 50 ms | |
| Longest frame | (Removed: no Theme_Switch exists) Theme_Switch | Not measured | ≤ 50 ms | |
| Blocked square around a plant | Interior collision | 1.36 m × 1.36 m | Visual bounds + Body_Radius | |

## Glossary

- **Office_Scene**: The React Three Fiber scene in `web/src/office/OfficeScene.tsx` and everything it renders.
- **Release_App**: The Polly macOS app built in the Release configuration, loading `polly://app/office.html` from the app bundle, with no backend running.
- **Dev_Server**: The Vite dev server at `http://localhost:5173`.
- **Plain_Browser**: A web browser outside the macOS app, where the bridge `send` function only logs.
- **Reference_Mac**: An M-series MacBook with a ProMotion display, running the Release_App at full window size.
- **Frame_Time**: The interval in milliseconds between two consecutive `requestAnimationFrame` callbacks of the Office_Scene.
- **Frame_P95**: The 95th percentile of Frame_Time over a measured segment.
- **Long_Frame**: A frame whose Frame_Time exceeds 50 ms.
- **Display_Rate**: The `requestAnimationFrame` rate measured in the running surface, either about 120 Hz or about 60 Hz.
- **Frame_Budget**: 8.3 ms when the Display_Rate is about 120 Hz, and 16.6 ms when the Display_Rate is about 60 Hz.
- **Loading_State**: The existing loading state of the Office_Scene, shown from page load until the scene is ready to explore.
- **Perf_Overlay**: The development overlay in `web/src/office/perf/` that shows live render statistics.
- **Render_Stats**: The values the Perf_Overlay shows: frames per second, Frame_P95, draw calls, triangles, texture count, Texture_Memory_Estimate and shader program count.
- **Texture_Memory_Estimate**: The sum, over all textures uploaded to the GPU, of width × height × bytes per texel of the GPU format, including the mip chain. WebGL does not expose real VRAM use, so this estimate stands for it.
- **Benchmark_Path**: The fixed, scripted sequence of segments that the Benchmark_Runner plays: outdoors, walk-in, and a Ride to each Active_Floor.
- **Benchmark_Runner**: The module in `web/src/office/perf/` that plays the Benchmark_Path and produces a Benchmark_Report.
- **Benchmark_Report**: The per-segment result of one Benchmark_Runner run, as JSON text and as a table in the Perf_Overlay.
- **Near_Zone**: The region within 25 m of the camera.
- **Camera_Frustum**: The view frustum of the active camera.
- **Vegetation**: Trees (`world/Trees.tsx`), bushes and plants (`world/Vegetation.tsx`) and other instanced city detail.
- **Cull_Unit**: One instance, or one spatial chunk of instances, that culling and LOD treat as a whole.
- **LOD_Level**: One detail level of a model. LOD0 is the full model. LOD1 is a simplified mesh. LOD2 is an Impostor.
- **Impostor**: A camera-facing billboard rendered from a model, used as the farthest LOD_Level.
- **LOD_Transition**: The change of a Cull_Unit from one LOD_Level to another.
- **Interior_Active**: The state in which the Player_Character is inside the HQ, as defined by `hq-interior-lobby-lift-floors`.
- **Current_Floor**: The Level on which the Player_Character stands while Interior_Active is true.
- **Detail_Cull**: The existing culler in `world/detailCull.ts` that hides city detail beyond the Detail_Cull_Distance while Interior_Active is true.
- **Character_Renderer**: The code in `web/src/office/characters/` that loads, animates and draws avatars.
- **Near_Character**: A character that is inside the Camera_Frustum and within the Near_Zone.
- **Far_Character**: A character that is inside the Camera_Frustum and outside the Near_Zone.
- **Offscreen_Character**: A character whose bounds lie entirely outside the Camera_Frustum.
- **Character_Label**: The name label shown above a character (today an `<Html>` element in `characters/Character.tsx`).
- **Label_Distance**: 30 m from the camera.
- **Shadow_System**: The outdoor sun light and the shadow maps it uses.
- **Shadow_Cascade**: The single shadow map fitted to the area around the player and camera, re-positioned as they move.
- **Static_Shadow_Map**: The shadow map that holds the shadows of static island geometry (terrain, buildings, Vegetation) across the whole island.
- **Scene_Change**: An event that changes static shadows: a change of static geometry, a change of sun direction, or Interior_Active becoming false.
- **Dynamic_Caster**: An object that casts into the Shadow_Cascade: any object whose bounds intersect the Shadow_Cascade volume.
- **Blob_Shadow**: A soft, flat contact shadow drawn under a character on the ground.
- **Shadow_Texel_Size**: The width in metres of one shadow-map texel on the ground.
- **Adaptive_DPR**: The controller that sets the canvas device pixel ratio at run time.
- **Max_DPR**: The lower of 2 and `window.devicePixelRatio`.
- **Asset_Pipeline**: The script in `web/scripts/assets/` that converts Source_Assets into Optimized_Assets.
- **Source_Asset**: An original GLB under `web/public/models/`, as committed before this feature.
- **Optimized_Asset**: The GLB the Asset_Pipeline writes for a Source_Asset, with KTX2 (BasisU) textures, meshopt geometry compression and LOD levels.
- **Asset_Manifest**: The checked-in file that lists every Source_Asset with its texture size per use and whether it is a Hero_Asset.
- **Hero_Asset**: An asset seen at close range (the Player_Character and other characters seen in the Near_Zone), which keeps 2048² textures.
- **Asset_Loader**: The GLTF loading setup of the Office_Scene, with `KTX2Loader` and `MeshoptDecoder`.
- **Warmup**: Shader compilation with `renderer.compileAsync` and texture upload with `renderer.initTexture` before an object is first shown.
- **Floor_Cache**: The store that keeps built floors (geometry, materials, agents, colliders) after a Ride leaves them.
- **Destination_Ready**: The state in which the destination floor of a Ride is mounted, its programs compiled, its textures uploaded and its colliders built.
- **Collider_Builder**: The code that builds collision BVHs for `world/colliders.ts`.
- **Visual_Bounds**: The bounds of a placed model as rendered, after the scaling and turn applied by `interior/modelKit.ts` and the placement rotation.
- **Collision_Footprint**: The blocked area of a placed furniture item that interior collision uses.
- **Body_Radius**: 0.3 m, the radius of the Player_Character's collision body.
- **Movement_Controller**: `stepPlayer` and its helpers in `explore/movement.ts`.
- **Player_Character**: The user's avatar controlled in Explore_Mode.
- **Explore_Mode**: The mode in which the Follow_Camera follows the Player_Character.
- **Follow_Camera**: The third-person camera in `explore/Explorer.tsx` and `explore/followCamera.ts`.
- **Camera_Occluder**: An object that the Follow_Camera's occlusion ray test treats as blocking.
- **Obstruction_Event**: The interval from the frame in which the Follow_Camera's line of sight to the Player_Character first becomes blocked until the line of sight has stayed clear for 0.25 s.
- **Mouse_Look**: Camera rotation from mouse movement, in `explore/input.ts` and `Features/Office/MouseRecenter.swift`.
- **Cursor_Warp**: A move of the system cursor back to the window centre by the native recentre path.
- **Lift**: The cabin and doors that carry the Player_Character between floors.
- **Lift_Doors**: The sliding doors of the Lift, animated by `interior/Lift.tsx`.
- **Ride**: The timed sequence in `interior/ride.ts` that moves the Player_Character between floors.
- **Ride_Camera**: The Follow_Camera settings used during a Ride (`RIDE_CAM` in `interior/dimensions.ts`) and the blend into and out of them.
- **Active_Floors**: The floors that exist, as defined by `hq-interior-lobby-lift-floors`.
- **Theme**: (Removed: the Theme store, `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`.) `"default"` or `"halloween"`, from `interior/themes.ts`.
- **Theme_Switch**: (Removed: there is no Theme store.) A change of Theme through the Theme store in `interior/themeStore.ts`.
- **Brand_Tokens**: `Brand` in `Brand.swift`, `--polly-*` in `web/src/shared/base.css`, and `brand` in `web/src/shared/brand.ts`.

## Requirements

### Requirement 1: Performance overlay

**User Story:** As a developer, I want live render statistics on screen, so that I can see the cost of each change while I make it.

#### Acceptance Criteria

1. WHILE the Perf_Overlay is enabled, THE Perf_Overlay SHALL show the Render_Stats and refresh them at least twice per second.
2. THE Perf_Overlay SHALL compute Frame_P95 over a sliding window of the last 120 frames.
3. THE Perf_Overlay SHALL be disabled by default in every build.
4. WHERE the Office_Scene runs on the Dev_Server or in a Plain_Browser, THE Perf_Overlay SHALL be enabled by a URL parameter named `perf`.
5. WHERE the Office_Scene runs in the Release_App, THE Perf_Overlay SHALL be enabled by an explicit developer opt-in that design defines and that requires no backend.
6. WHILE the Perf_Overlay is disabled, THE Office_Scene SHALL spend no per-frame work on collecting Render_Stats.
7. THE Perf_Overlay SHALL take its colors from Brand_Tokens.
8. THE Perf_Overlay SHALL show the Display_Rate measured over the last 120 frames.

### Requirement 2: Repeatable benchmark

**User Story:** As a developer, I want a scripted benchmark path, so that before and after numbers are comparable.

#### Acceptance Criteria

1. THE Benchmark_Path SHALL consist of these segments in order: an outdoor segment of at least 10 s, a walk-in through the HQ Entrance, and one Ride from the Lobby to each Active_Floor that has not been visited in the run.
2. WHEN the Benchmark_Runner is started twice with the same seed and window size, THE Benchmark_Runner SHALL drive the Player_Character and camera through the same positions at the same Benchmark_Path times in both runs.
3. WHEN a Benchmark_Runner run ends, THE Benchmark_Runner SHALL produce a Benchmark_Report that lists, for each segment, the average frames per second, Frame_P95, the longest Frame_Time, the count of Long_Frames, the peak draw calls, the peak triangles, the texture count, the Texture_Memory_Estimate, and the shader program count at the start and at the end of the segment.
4. WHEN a Benchmark_Report is produced, THE Perf_Overlay SHALL show the Benchmark_Report as a table and SHALL offer the Benchmark_Report as JSON text that the developer can copy.
5. THE Benchmark_Runner SHALL run in the Release_App, on the Dev_Server and in a Plain_Browser without a backend connection.
6. WHILE the Benchmark_Runner is running, THE Office_Scene SHALL ignore keyboard and mouse movement input to the Player_Character.
7. WHEN the user presses Escape during a Benchmark_Runner run, THE Benchmark_Runner SHALL stop and return control of the Player_Character to the user.

### Requirement 3: Measurement record

**User Story:** As a developer, I want each phase measured and recorded in this spec, so that progress is visible and regressions are caught.

#### Acceptance Criteria

1. WHEN phase 1 is complete, THE developer SHALL record the Benchmark_Report of the Release_App and of the Dev_Server, at full window size on the Reference_Mac, in the "before" rows marked "not measured" of the Measurements table.
2. WHEN a phase is complete, THE developer SHALL run the Benchmark_Runner in the Release_App on the Reference_Mac and record the results in the "after" column of the Measurements table.
3. WHEN a phase is complete, THE developer SHALL capture side-by-side screenshots, before and after the phase, from at least 5 fixed viewpoints of the Benchmark_Path that include outdoor Vegetation, a character in the Near_Zone, a shadow next to the player, and an Office_Floor.
4. IF a recorded metric of a completed phase is worse than the same metric before the phase, THEN THE developer SHALL record the regression and its cause next to the metric.

### Requirement 4: Display rate investigation

**User Story:** As a developer, I want to know whether WKWebView can render at 120 Hz on ProMotion, so that the frame budget matches what the display can show.

#### Acceptance Criteria

1. WHEN the investigation runs, THE developer SHALL measure the Display_Rate in the Release_App on the Reference_Mac and record the measured rate in the Measurements table.
2. IF the measured Display_Rate in the Release_App is about 60 Hz, THEN THE developer SHALL record the cap, each method tried to raise the Display_Rate, and the result of each method.
3. IF the only method that raises the Display_Rate to about 120 Hz uses a private WebKit API or preference, THEN THE developer SHALL record that method and obtain the user's approval before adopting the method.
4. WHERE a method that uses only public API raises the Display_Rate to about 120 Hz, THE Release_App SHALL use that method for the Office_Scene web view.
5. THE Office_Scene SHALL derive the Frame_Budget from the measured Display_Rate.

### Requirement 5: Frame rate targets

**User Story:** As a user, I want the office to run at the display's full frame rate, so that moving around feels fluid.

#### Acceptance Criteria

1. WHILE the Release_App runs the Office_Scene at full window size on the Reference_Mac with the Player_Character outdoors, THE Office_Scene SHALL keep Frame_P95 at or below the Frame_Budget over each Benchmark_Path outdoor segment.
2. WHILE the Release_App runs the Office_Scene at full window size on the Reference_Mac with Interior_Active true, THE Office_Scene SHALL keep Frame_P95 at or below the Frame_Budget over each Benchmark_Path interior segment.
3. WHILE the Player_Character is outdoors, THE Office_Scene SHALL render at most 1.5 million triangles and at most 150 draw calls per frame, counted across all render passes.
4. WHEN the Loading_State has ended, THE Office_Scene SHALL produce zero Long_Frames during a walk-in and during any Ride. (Removed: the Theme_Switch case; there is no Theme_Switch.)

### Requirement 6: Vegetation and city detail culling

**User Story:** As a user, I want the scene to skip what I cannot see, so that the frame rate stays high without changing what is on screen.

#### Acceptance Criteria

1. THE Office_Scene SHALL test each Cull_Unit of Vegetation and city detail against the Camera_Frustum by the Cull_Unit's own bounding sphere, not by the bounding sphere of the whole instanced mesh.
2. WHEN a Cull_Unit's bounding sphere lies entirely outside the Camera_Frustum, THE Office_Scene SHALL exclude the Cull_Unit from the color pass of that frame.
3. THE Office_Scene SHALL select shadow casters by the Shadow_Cascade volume, so that an object outside the Camera_Frustum still casts a shadow that is visible inside the Camera_Frustum.
4. WHEN culling and LOD selection run, THE Office_Scene SHALL keep the CPU time spent on culling and LOD selection at or below 1 ms per frame on the Reference_Mac.
5. THE culling and LOD selection logic SHALL be a pure function of the camera, the Cull_Unit bounds and the previous selection, with no dependency on React, so that fast-check property tests can check the selection without rendering.
6. FOR ALL camera positions and Cull_Unit sets, THE culling logic SHALL keep every Cull_Unit whose bounding sphere intersects the Camera_Frustum (invariant: culling never removes a visible Cull_Unit).

### Requirement 7: Distance level of detail

**User Story:** As a user, I want distant trees and buildings drawn with less detail and near ones at full detail, so that the scene is fast and still looks the same up close.

#### Acceptance Criteria

1. WHILE a Cull_Unit lies within the Near_Zone, THE Office_Scene SHALL draw the Cull_Unit at LOD0 with the same geometry and materials as before this feature.
2. WHILE a Cull_Unit lies outside the Near_Zone, THE Office_Scene SHALL draw the Cull_Unit at LOD1 or LOD2, chosen by distance from the camera.
3. WHEN a Cull_Unit makes an LOD_Transition, THE Office_Scene SHALL blend the two LOD_Levels by dithered crossfade over a distance band of at least 2 m.
4. WHILE the camera distance to a Cull_Unit stays within 1 m of an LOD boundary, THE Office_Scene SHALL keep the Cull_Unit at the LOD_Level that the Cull_Unit had when the camera entered that 1 m band (hysteresis).
5. THE Impostor of each model SHALL match the model's silhouette and average color under the sun direction.
6. (Removed: the Theme store, `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`.) WHEN a Theme_Switch completes, THE Office_Scene SHALL show Impostors that match the new Theme.

### Requirement 8: Rendering while inside the HQ

**User Story:** As a user, I want the HQ interior to draw only what I can see, so that the frame rate stays high indoors.

#### Acceptance Criteria

1. WHILE Interior_Active is true and the Dollhouse is not active, THE Office_Scene SHALL issue draw calls for the interior of the Current_Floor only, plus the Lift cabin during a Ride.
2. WHILE Interior_Active is true, THE Office_Scene SHALL draw outdoor objects only when they lie inside the Camera_Frustum and within the Detail_Cull_Distance, using Detail_Cull and the culling of Requirement 6.
3. WHILE Interior_Active is true, THE Office_Scene SHALL draw outdoor objects beyond the Near_Zone at LOD1 or LOD2.
4. WHILE Interior_Active is true, THE Office_Scene SHALL keep the outdoor scene visible through the HQ windows and Entrance with the same composition as before this feature, judged by the screenshots of Requirement 3.
5. WHILE Interior_Active is true, THE Shadow_System SHALL perform zero Static_Shadow_Map renders, as `hq-interior-lobby-lift-floors` Requirement 3.2 requires.

### Requirement 9: Character detail by distance

**User Story:** As a user, I want nearby characters at full detail and distant characters cheap, so that a crowd does not slow the scene.

#### Acceptance Criteria

1. WHILE a character is a Near_Character, THE Character_Renderer SHALL update the character's skeleton every frame and draw the character at full mesh and texture detail.
2. WHILE a character is a Far_Character, THE Character_Renderer SHALL update the character's skeleton at a rate between 10 Hz and 30 Hz.
3. WHILE a character is an Offscreen_Character, THE Character_Renderer SHALL perform zero skeleton updates for that character and SHALL keep advancing the character's animation time.
4. WHEN an Offscreen_Character enters the Camera_Frustum, THE Character_Renderer SHALL show the character in the pose of its current animation time in the same frame.
5. WHILE a character is a Far_Character, THE Character_Renderer SHALL sample the character's textures at a reduced mip level or a reduced texture size.

### Requirement 10: Character labels

**User Story:** As a user, I want character labels that cost little and stay out of the way at a distance, so that labels do not slow the scene.

#### Acceptance Criteria

1. WHILE a character is farther than the Label_Distance from the camera or is an Offscreen_Character, THE Character_Renderer SHALL hide the character's Character_Label.
2. WHILE a Character_Label is hidden, THE Character_Renderer SHALL perform zero DOM writes for that Character_Label.
3. WHEN a Character_Label becomes shown or hidden, THE Character_Renderer SHALL fade the Character_Label over 0.15 s to 0.3 s.
4. WHILE 20 Character_Labels are shown, THE Character_Renderer SHALL spend at most 0.5 ms of CPU time per frame on Character_Labels on the Reference_Mac.
5. THE Character_Label SHALL keep its current text, font and Brand_Token colors.

### Requirement 11: Fitted shadow cascade

**User Story:** As a user, I want sharp shadows around my character, so that the scene near me looks better than today.

#### Acceptance Criteria

1. THE Shadow_System SHALL fit the Shadow_Cascade to an area that contains the Near_Zone around the camera and the Player_Character.
2. WHILE the Player_Character is outdoors, THE Shadow_System SHALL keep the Shadow_Texel_Size of the Shadow_Cascade at or below 0.08 m.
3. WHEN the camera or the Player_Character moves, THE Shadow_System SHALL move the Shadow_Cascade in whole-texel steps, so that the shadow of a static object stays at a fixed world position within one texel.
4. THE Shadow_System SHALL render into the Shadow_Cascade only the Dynamic_Casters.
5. WHEN, since the previous Shadow_Cascade render, the Shadow_Cascade has not moved and no Dynamic_Caster has moved or animated, THE Shadow_System SHALL skip the Shadow_Cascade render for that frame.
6. WHERE a ground point lies inside the Shadow_Cascade, THE Shadow_System SHALL shade the point from the Shadow_Cascade, and WHERE a ground point lies outside the Shadow_Cascade, THE Shadow_System SHALL shade the point from the Static_Shadow_Map.
7. THE Shadow_System SHALL blend the Shadow_Cascade into the Static_Shadow_Map over a border band of at least 2 m, so that no seam is visible.
8. IF a single Shadow_Cascade cannot meet criterion 2 within the Frame_Budget, THEN THE Shadow_System SHALL use cascaded shadow maps instead and THE developer SHALL record the reason in the design document.

### Requirement 12: Static island shadows

**User Story:** As a user, I want the island's shadows to stay, so that the scene looks the same while the GPU stops redrawing shadows that never change.

#### Acceptance Criteria

1. WHEN the Loading_State ends, THE Shadow_System SHALL render the Static_Shadow_Map once.
2. WHEN a Scene_Change occurs, THE Shadow_System SHALL re-render the Static_Shadow_Map within the next 2 frames.
3. WHILE no Scene_Change occurs, THE Shadow_System SHALL perform zero Static_Shadow_Map renders.
4. THE Static_Shadow_Map SHALL cover the same island area that the current 660 m shadow camera covers.

### Requirement 13: Distant character shadows

**User Story:** As a user, I want distant characters to stay grounded, so that they do not look like they float when their real shadow is dropped.

#### Acceptance Criteria

1. WHILE a character stands outside the Shadow_Cascade, THE Character_Renderer SHALL draw a Blob_Shadow under the character instead of a real-time shadow.
2. (Not built: the real-time shadow side. The real-time shadow is not faded; only the Blob_Shadow fades in and out, over 0.4 s.) WHEN a character crosses the Shadow_Cascade border, THE Character_Renderer SHALL crossfade between the Blob_Shadow and the real-time shadow over at least 0.3 s.
3. THE Blob_Shadow SHALL follow the ground height under the character within 0.02 m.
4. THE Blob_Shadow SHALL use Brand_Token-derived or neutral shadow colors.

### Requirement 14: Adaptive resolution

**User Story:** As a user, I want full Retina sharpness whenever the Mac can afford it, so that the scene only gets softer when it would otherwise stutter.

#### Acceptance Criteria

1. WHEN the Office_Scene starts, THE Adaptive_DPR SHALL set the device pixel ratio to Max_DPR.
2. WHEN Frame_P95 over a 1 s window exceeds 1.2 times the Frame_Budget in 2 consecutive windows, THE Adaptive_DPR SHALL lower the device pixel ratio by 0.25, to no lower than 1.0.
3. WHEN Frame_P95 over a 1 s window stays at or below 1.1 times the Frame_Budget in 3 consecutive windows, THE Adaptive_DPR SHALL raise the device pixel ratio by 0.25, to no higher than Max_DPR. After a lowering, the lowered ratio is a ceiling for a back-off of 30 s that doubles up to 5 min.
4. WHEN the Adaptive_DPR has changed the device pixel ratio, THE Adaptive_DPR SHALL keep the new ratio for at least 2 s before the next change.
5. WHILE the Benchmark_Runner is running, THE Adaptive_DPR SHALL record every device pixel ratio change in the Benchmark_Report.
6. THE Adaptive_DPR decision logic SHALL be a pure function of the Frame_Time history and the current ratio, so that fast-check property tests can check that a steady Frame_Time produces no more than one ratio change in each direction.

### Requirement 15: Asset pipeline

**User Story:** As a developer, I want one reproducible script that compresses every model, so that assets are small on disk and on the GPU and can be rebuilt at any time.

#### Acceptance Criteria

1. THE Asset_Pipeline SHALL be a Node script in `web/scripts/assets/` that runs from a `pnpm` script in `web/package.json`.
2. THE Asset_Pipeline SHALL use glTF-Transform and meshoptimizer installed as `web/` devDependencies, and `toktx` from KTX-Software.
3. IF `toktx` is missing or older than the version that design specifies, THEN THE Asset_Pipeline SHALL stop with exit code 1 and print the required version and the install instructions.
4. WHEN the Asset_Pipeline runs, THE Asset_Pipeline SHALL convert every texture of every Source_Asset to KTX2 with BasisU compression and a full mip chain.
5. THE Asset_Pipeline SHALL size each texture by the Asset_Manifest, using 2048² only for Hero_Assets.
6. THE Asset_Pipeline SHALL encode color textures and normal or data textures with the BasisU mode that design assigns to each texture role.
7. WHEN the Asset_Pipeline runs, THE Asset_Pipeline SHALL compress the geometry of every Optimized_Asset with meshopt compression.
8. WHEN the Asset_Pipeline runs, THE Asset_Pipeline SHALL generate LOD1 for every Optimized_Asset by meshoptimizer simplification and LOD2 as an Impostor for every Optimized_Asset used as Vegetation or city detail.
9. WHEN the Asset_Pipeline runs twice on the same Source_Assets with the same tool versions, THE Asset_Pipeline SHALL produce byte-identical Optimized_Assets.
10. THE Asset_Pipeline SHALL leave every Source_Asset unchanged and SHALL leave `web/scripts/characters/` unchanged.
11. WHEN the Asset_Pipeline finishes, THE Asset_Pipeline SHALL print, for each asset, the file size and the Texture_Memory_Estimate before and after conversion.
12. THE Asset_Pipeline SHALL read only local files and SHALL download no file from the network.

### Requirement 16: Compressed asset loading

**User Story:** As a user, I want the compressed assets to look the same as the originals up close, so that the speed-up costs no quality.

#### Acceptance Criteria

1. THE Asset_Loader SHALL load Optimized_Assets with `KTX2Loader` and `MeshoptDecoder`.
2. THE Asset_Loader SHALL load the BasisU transcoder and the meshopt decoder from files bundled in the web build, served at `polly://app/` in the Release_App.
3. WHEN the Office_Scene has loaded all characters of the Benchmark_Path, THE Office_Scene SHALL report a character Texture_Memory_Estimate at or below 25 percent of the baseline of about 1.3 GB.
4. WHILE a Hero_Asset is within the Near_Zone, THE Office_Scene SHALL render the Hero_Asset with no visible difference from the Source_Asset, judged by the side-by-side screenshots of Requirement 3.
5. IF the GPU or browser does not support a compressed format that the BasisU transcoder targets, THEN THE Asset_Loader SHALL fall back to an uncompressed transcode target and the Office_Scene SHALL continue to render.

### Requirement 17: Preloading and pre-compilation

**User Story:** As a user, I want everything ready before I start walking, so that entering the HQ and riding the lift never freeze.

#### Acceptance Criteria

1. WHILE the Loading_State is shown, THE Office_Scene SHALL load and Warmup every model, texture and material that the Benchmark_Path uses.
2. WHEN the Loading_State ends, THE Office_Scene SHALL compile zero additional shader programs during the Benchmark_Path.
3. (Removed: the Theme store, `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`.) WHEN a Theme_Switch is requested, THE Office_Scene SHALL Warmup the materials of the new Theme before the frame that first shows the new Theme.
4. WHILE a Warmup runs after the Loading_State has ended, THE Office_Scene SHALL split the Warmup work so that no frame becomes a Long_Frame.
5. WHEN the Loading_State ends, THE Office_Scene SHALL keep the existing Loading_State behavior and SHALL extend the Loading_State duration by at most 1.5 s on the Reference_Mac compared with the phase 1 Release_App baseline.

### Requirement 18: Floor caching and destination warm-up

**User Story:** As a user, I want each floor ready when the lift doors open, so that the ride ends smoothly.

#### Acceptance Criteria

1. WHEN a Ride leaves a floor, THE Floor_Cache SHALL keep that floor's built geometry, materials, agents and colliders.
2. WHEN a Ride arrives at a floor held in the Floor_Cache, THE Office_Scene SHALL create zero new materials, zero new shader programs and zero character clones for that floor.
3. WHEN a Floor_Entry is selected, THE Office_Scene SHALL start building and warming the destination floor in the same frame.
4. WHILE a Ride is in progress, THE Office_Scene SHALL produce zero Long_Frames.
5. IF Destination_Ready is false at 2.5 s into a Ride, THEN THE Lift SHALL keep the Lift_Doors closed until Destination_Ready becomes true, using the existing hold in `rideAdvance`.
6. WHEN the Floor_Cache would hold more floors than the limit that design sets from the Texture_Memory_Estimate, THE Floor_Cache SHALL release the least recently visited floor other than the Current_Floor, the Lobby and the Ride's destination.

### Requirement 19: Collider builds off the hot path

**User Story:** As a user, I want collision data ready before I need it, so that collision setup never stalls a frame.

#### Acceptance Criteria

1. WHEN a collider is added to `world/colliders.ts`, THE Collider_Builder SHALL build the collider's BVH during the Loading_State, in a Web Worker, or during idle time outside `requestAnimationFrame` callbacks.
2. WHEN the Loading_State has ended, THE Collider_Builder SHALL perform zero synchronous BVH builds inside a `requestAnimationFrame` callback.
3. IF a collision or ray query reaches a collider whose BVH is not built yet, THEN THE collision code SHALL answer the query from the collider's bounding box.
4. FOR ALL collider meshes, THE BVH built off the hot path SHALL give the same ray and collision results as a BVH built synchronously (equivalence).

### Requirement 20: Collision from visual bounds

**User Story:** As a user, I want to walk right up to furniture, so that I am not stopped by invisible boxes.

#### Acceptance Criteria

1. THE interior collision SHALL derive each Collision_Footprint from the Visual_Bounds of the placed model.
2. THE Collision_Footprint SHALL follow the placement rotation of the model.
3. THE interior collision SHALL keep the Player_Character's body centre at least Body_Radius from every Collision_Footprint, wall and Core block.
4. FOR ALL furniture placements and approach directions, THE Movement_Controller SHALL let the Player_Character reach a position whose body surface lies within 0.1 m of the Visual_Bounds (no hidden margin).
5. FOR ALL movement sequences of up to 10,000 steps, THE Movement_Controller SHALL keep the Player_Character's body centre at least Body_Radius minus 0.01 m from every Collision_Footprint (invariant: no penetration).
6. THE Floor_Layout SHALL keep the furniture placements, desks and seats of every seed and level unchanged by this feature.
7. FOR ALL seeds and Active_Floors, THE interior collision SHALL keep every seat and the Lift_Lobby reachable from the Lift.
8. THE Collision_Footprint derivation SHALL be a pure function with no dependency on React or a renderer, following the existing pure-function and fast-check test style of `interior/__tests__/`.

### Requirement 21: Slide along walls

**User Story:** As a user, I want my character to slide along walls and around corners, so that I do not get stuck.

#### Acceptance Criteria

1. WHEN a movement step is blocked, THE Movement_Controller SHALL move the Player_Character along the blocking surface by the component of the requested motion that is parallel to the surface.
2. FOR ALL straight walls and request angles θ between 5° and 85° from the wall normal, THE Movement_Controller SHALL move the Player_Character along the wall at the requested speed times sin θ, within 5 percent.
3. WHEN the Player_Character pushes against a convex corner, THE Movement_Controller SHALL move the Player_Character around the corner without stopping.
4. WHEN the Player_Character pushes into a concave corner, THE Movement_Controller SHALL hold the Player_Character still with a position change of at most 0.005 m per frame.
5. FOR ALL step durations up to 0.1 s, THE Movement_Controller SHALL keep the Player_Character on the walkable side of every collision surface (no tunnelling).
6. THE Movement_Controller SHALL apply the same sliding rules outdoors and while Interior_Active is true.

### Requirement 22: Camera occlusion without popping

**User Story:** As a user, I want the camera to stay smooth when furniture or walls come between it and my character, so that the view does not jump.

#### Acceptance Criteria

1. THE Follow_Camera SHALL test occlusion against the real height of each Camera_Occluder.
2. THE Follow_Camera SHALL exclude from the Camera_Occluders every interior object whose top lies below 1.2 m or whose largest horizontal extent is below 0.3 m.
3. WHEN an Obstruction_Event starts, THE Follow_Camera SHALL ease the camera distance in with a smooth curve that reaches the clear distance within 0.15 s.
4. WHILE an Obstruction_Event lasts, THE Follow_Camera SHALL keep the camera distance non-increasing.
5. WHEN an Obstruction_Event ends, THE Follow_Camera SHALL ease the camera distance back out to the default distance over 0.4 s to 0.8 s.
6. WHILE the Follow_Camera eases in, THE Follow_Camera SHALL keep the camera's near plane on the Player_Character's side of the occluding surface.
7. THE occlusion easing logic SHALL be a pure function of the ray results, the elapsed time and the previous camera distance, so that fast-check property tests can check that each Obstruction_Event produces at most one reversal of the direction of distance change.

### Requirement 23: Smooth mouse look

**User Story:** As a user, I want mouse look to track my hand exactly, so that turning does not stutter.

#### Acceptance Criteria

1. WHEN a Cursor_Warp occurs, THE Mouse_Look SHALL exclude only the cursor motion caused by the Cursor_Warp and SHALL apply the user's motion from the same event.
2. FOR ALL sequences of mouse events with interleaved Cursor_Warps, THE Mouse_Look SHALL apply a total rotation equal to the total user motion within 1 pixel (invariant: no user motion is lost).
3. THE Mouse_Look SHALL apply input smoothing that reaches 95 percent of a step input within 50 ms.
4. WHEN Mouse_Look is used through the native recentre path in `MouseRecenter.swift`, THE Mouse_Look SHALL produce camera motion of the same smoothness as with pointer lock in a Plain_Browser, judged by the Frame_Time trace and a recorded comparison.

### Requirement 24: Smooth lift

**User Story:** As a user, I want lift doors and the ride camera to move smoothly, so that a ride feels like a real lift.

#### Acceptance Criteria

1. WHEN the Lift_Doors open or close, THE Lift SHALL move the Lift_Doors along an ease-in-out curve with zero speed at the start and at the end of the motion.
2. THE Ride_Camera SHALL blend into and out of `RIDE_CAM` along a curve with continuous position and continuous speed.
3. THE Ride_Camera SHALL take its blend progress from the Ride time in `interior/ride.ts`.
4. WHEN the Lift_Doors start to open at the end of a Ride, THE Office_Scene SHALL have Destination_Ready true.
5. WHERE reduced motion is requested, THE Lift SHALL keep the existing reduced-motion behavior of `rideSample`.
6. THE Lift SHALL keep the Ride_Duration and the Ride phases of `RIDE` in `interior/ride.ts` unchanged.

### Requirement 25: Themes, browsers and brand

**User Story:** As a user, I want the faster scene to look right in both themes and outside the app, so that nothing breaks in any setting.

#### Acceptance Criteria

1. (Removed: the Theme store, `interior/themeStore.ts` and `interior/themes.ts` were deleted; seasons now dress the CEO office only, in `interior/seasons/`.) THE Office_Scene SHALL render every visual of this feature (LOD_Levels, Impostors, Shadow_Cascade, Static_Shadow_Map, Blob_Shadows, Character_Labels and the Perf_Overlay) in both Themes.
2. WHEN the Office_Scene runs in a Plain_Browser, THE Office_Scene SHALL render the scene, the Perf_Overlay and the Benchmark_Runner without errors.
3. THE code of this feature SHALL take every brand color from Brand_Tokens and SHALL contain no hard-coded brand hex value.
4. WHEN `pnpm typecheck`, `pnpm test` and `make web-build` run after each phase, THE web project SHALL finish each command with exit code 0.
5. THE feature SHALL add no backend route, no `/ws` message type and no bridge message type that the Release_App needs for measurement.
