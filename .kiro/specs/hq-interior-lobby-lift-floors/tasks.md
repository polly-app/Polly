# Implementation Plan: HQ Interior, Lobby, Lift and Floors

## Overview

The plan follows the build order of the HQ interior plan. Language is TypeScript, in `web/` only. No Swift, backend route or `/ws` message is added.

1. Tooling and requirement fix: add `vitest` and `fast-check`, then update requirements 3.4 and 18.6 for the HQ entrance geometry.
2. Lobby and walk-in entrance: doorway geometry, lobby layout, walkability, threshold crossing, interior camera, detail culling and shadow freeze.
3. Lift, tablet and floor swap with a placeholder floor: ride timeline, tablet logic and UI, lift visuals, floor mount and unmount.
4. Furniture kit, floor shell, `layoutFloor` and the dev seed slider: the placeholder floor is replaced.
5. Desk assignment, automatic floors and agents: roster, desk store, floor labels, agent behaviour and the remaining dev controls.

Each pure module (no React, Three.js or DOM imports) is built first and tested in Node. React Three Fiber components are thin wrappers over those results. Every phase ends with a checkpoint where the app still builds and runs.

Notes on the order:

- The lobby in phase 1 is drawn with simple palette-coloured boxes (`LobbyScene.tsx`) because the furniture kit does not exist yet. Phase 3 replaces it with `FloorShell` and `FurnitureKit`.
- Until phase 4 provides `activeFloors`, the tablet uses a placeholder top floor constant in `interiorStore.ts` and the placeholder label "Floor N". Task 19.14 removes both.
- Test files are created one per property, so test tasks never write the same file.

## Tasks

- [x] 1. Add the test tooling
  - [x] 1.1 Add `vitest` and `fast-check` to `web`
    - Add both as devDependencies in `web/package.json` and the script `"test": "vitest --run"`, then run `pnpm install` from the repo root.
    - Create `web/vitest.config.ts` with the Node environment and `include: ["src/**/__tests__/**/*.test.ts"]`. Add `vitest.config.ts` to `include` in `web/tsconfig.json` so `tsc --noEmit` checks it.
    - Add one sanity test under `web/src/office/interior/__tests__/` that runs a trivial `fast-check` property, and confirm `pnpm test` and `pnpm typecheck` pass.
    - _Requirements: 18.4, 18.5_

- [x] 2. Update the requirements for the HQ entrance exception
  - [x] 2.1 Edit `requirements.md` criteria 3.4 and 18.6
    - In criterion 3.4, keep the existing sentence and add that the outdoor scene matches the build before this feature, except for the HQ entrance geometry (the doorway cut in the facade and base course, and the reshaped vestibule).
    - In criterion 18.6, add the same exception: additions to `web/src/office/world/` SHALL NOT alter any rendered output while Interior_Active is false, other than the HQ entrance geometry.
    - Do not change any other criterion. Run `validate_spec_format` on `requirements.md` afterwards.
    - _Requirements: 3.4, 18.6_

- [x] 3. Build the shared foundations
  - [x] 3.1 Create `world/hqGrid.ts` and use it in `world/city.ts`
    - Export `HQ_SEED = 31337` and `HQ_GRID = { lobbyH: 7, floorH, spandrel, slab }`, computed by replaying `mulberry32(HQ_SEED)` the same way `buildTower` does. Import only `noise.ts`.
    - In `world/city.ts` replace the literal `31337` of `LOTS[0]` with `HQ_SEED`. This must not change any value.
    - _Requirements: 18.3, 18.6_

  - [x] 3.2 Create `interior/types.ts` and `interior/dimensions.ts`
    - `types.ts`: `Rect`, `CellId`, `ZoneType`, `FurnitureType`, `DeskId`, `Placement`, `Desk`, `Blocker`, `WalkableData`, `FloorLayout`, as in the design's Data Models.
    - `dimensions.ts`: `GLASS_HALF`, `GLASS_DIAG`, `WALL_INSET`, `BODY_MARGIN` (now `BODY_RADIUS = 0.3`), `CELL_LINES`, `ENTRANCE`, `ENTRANCE_THRESHOLD_Z = 19.0`, `FLOOR_H`, `LOBBY_H` (the lift numbers moved to `liftFrame.ts`, and `MAX_LEVEL` is gone), `floorY`, `ceilingY`, `INTERIOR_CAM` (3.0 m, 22°), `RIDE_CAM` (1.9 m, 14°), `HQ_SEED_DEFAULT = 1000`, `DETAIL_CULL_DISTANCE = 110`.
    - Both files are pure: no React, Three.js or DOM imports.
    - _Requirements: 1.6, 4.1, 9.11, 18.3, 18.5_

  - [x] 3.3 Create `interior/palette.ts`
    - Define `SurfaceRole` and `Palette` (`paletteFor()`): the material colours as hex values, the brand colours from `brand` as accents. (No `setPalette`: the Themes were removed.)
    - It imports `shared/brand.ts` for the brand accents (so do `LobbyDecor.tsx`, `liftCounter.ts`, `screens.ts` and `wallScreenCanvas.ts`).
    - _Requirements: 11.4, 11.7, 18.1, 18.2_

  - [x]* 3.4 Write unit test for `HQ_GRID`
    - Compare `HQ_GRID` with a replay of `mulberry32(31337)` and check `LOTS[0].seed === HQ_SEED` and `LOTS[0].w === 34`.
    - _Requirements: 18.6_

- [x] 4. Cut the HQ entrance doorway
  - [x] 4.1 Add `openings` to `walls(...)` in `world/towerKit.ts`
    - Add the optional last parameter `openings?: WallOpening[]` with `WallOpening = { edge, center, width, top }`.
    - For an opened edge emit the left piece, the right piece and a header from `top` to `y1` (none when `top >= y1`). Keep `u` continuous along the edge. With no openings the output must be identical to today.
    - _Requirements: 1.6, 18.6_

  - [x]* 4.2 Write property test for the wall builder
    - Create `world/__tests__/walls.openings.test.ts`.
    - **Property 32: The wall builder is unchanged without openings**
    - **Validates: Requirements 18.6**

  - [x] 4.3 Open the HQ vestibule, facade and base course in `world/Buildings.tsx`
    - For the HQ only: vestibule becomes `rect(6.4, 2.3, 0, half + 1.15)` with openings on edge 0 (width 7, top 3.4) and edge 2 (width 4, top 3.4); roof block becomes `rect(6.8, 2.5, 0, half + 1.25)`; skip the header bar.
    - Tier 0 `walls(...)` gets `{ edge: 4, center: 0.5, width: 4, top: 3.4 }`. `buildLobby` emits the base course as `walls(...)` only (no cap), with the same opening.
    - Add a dev-only warning if the drawn `floorH` or `spandrel` differ from `HQ_GRID`. Other lots are unchanged.
    - _Requirements: 1.4, 1.6, 18.6_

  - [x]* 4.4 Write unit tests for the entrance geometry
    - Check the clear gap is 4.0 m at every `z` from 16 to 20.3, `insideTowerFootprint` is true at `z = 17` and false at `z = 19`, and the outdoor walkability rejects the footprint except the opening.
    - _Requirements: 1.4, 1.6_

- [x] 5. Implement the lobby layout, walkability and threshold crossing
  - [x] 5.1 Create `interior/lobby.ts`
    - `lobbyLayout(): FloorLayout` with `level: 0`: reception desk at `(-9, 10.5)`, a waiting lounge, a reading lounge, a coffee point, window lounges, planters and plants, no partition wall, the Core, and `walkable.extensions` for the entrance corridor with jamb blockers.
    - Pure, deterministic, no seed.
    - _Requirements: 1.3, 1.5, 1.6_

  - [x] 5.2 Create `interior/layouts.ts` and `interior/interiorWalkable.ts`
    - `layouts.ts`: `layoutFor(level, seed)` with a memo keyed `(seed, level)`. For now it returns `lobbyLayout()` for level 0 and is extended in tasks 12.5 and 15.10.
    - `interiorWalkable.ts`: `isInteriorWalkable(x, z, level, seed, margin = BODY_MARGIN)` and `nearestWalkable(x, z, level, seed)`.
    - _Requirements: 1.3, 1.8, 10.8, 18.5_

  - [x] 5.3 Create `interior/entrance.ts`
    - `entranceCrossing(prev, cur, active, level): "enter" | "exit" | null` using HQ-local `[x, z]`, the plane `z = 19.0` and `|x| < 2.0`.
    - _Requirements: 1.1, 1.2_

  - [x]* 5.4 Write property test for threshold crossing
    - Create `interior/__tests__/entrance.crossing.test.ts`.
    - **Property 11: Crossing the threshold toggles the interior exactly once**
    - **Validates: Requirements 1.1, 1.2**

  - [x]* 5.5 Write unit tests for `lobbyLayout`
    - Check it holds the entrance, one reception desk, sofas and plants, the Core, and a walkable route from the corridor to the Lift_Lobby.
    - _Requirements: 1.5_

- [x] 6. Add interior state and world adapters
  - [x] 6.1 Create `interior/interiorStore.ts` and `interior/seed.ts`
    - Store `{ active, level, seed, ride, tablet, ready }` with `get`, `subscribe`, `useInterior()` (`useSyncExternalStore`) and actions `enter`, `exit`, `setLevel`, `setSeed`. Export the mutable `interiorSession` mirror.
    - `seed.ts`: pure `clampSeed(n)` returning an integer in `0..9999`. `setSeed` uses it. Do not persist the seed.
    - _Requirements: 2.5, 12.3, 12.7_

  - [x] 6.2 Create `interior/interiorWorld.ts`
    - Export `interiorWorld: World` with `isWalkable` using `toLocal` and `isInteriorWalkable`, and `groundHeight` using `floorY(level, HQ.baseY)`. No `blocked` hook.
    - _Requirements: 1.3, 1.7_

- [x] 7. Integrate with the explore code
  - [x] 7.3 Create `interior/interiorRay.ts` and add `RayWorld` to `explore/followCamera.ts`
    - `interiorCast(layout, ox, oy, oz, dx, dy, dz, maxDist)` with slab tests for the wall octagon, floor, ceiling and blocker boxes. `interiorRayWorld(level, seed)` adapts it and converts world rays to HQ-local.
    - `clearDistance` and `shoulderPivot` take an optional `RayWorld`. Default behaviour is unchanged.
    - _Requirements: 4.2, 4.3, 4.4, 18.5_

  - [x] 7.4 Hook `explore/Explorer.tsx` to the interior
    - Pass `interiorWorld` to `stepPlayer` while `interiorSession.active`. Use `NO_INPUT` while `playerControl.locked`. Consume `playerControl.place` and `playerControl.glide`. Export `playerControl`.
    - Tween the camera between outdoor and `INTERIOR_CAM` over 0.6 s (smoothstep on distance and pitch). Use the interior `RayWorld` in `clearDistance` while active. `onFocus` resets to the interior rig while active. Mouse look is off while locked.
    - Outdoor behaviour must stay unchanged.
    - _Requirements: 2.3, 2.4, 4.1, 4.5_

  - [x]* 7.5 Write property test for player movement in the lobby
    - Create `explore/__tests__/lobby.movement.test.ts`.
    - **Property 10: The player never leaves the walkable area**
    - **Validates: Requirements 1.7, 1.9**

- [x] 8. Add city detail culling and the shadow freeze
  - [x] 8.1 Create `world/detailCullCore.ts` and `world/detailCull.ts`
    - Core: `selectVisible(centers, n, px, pz, dist, radius)`. Registry: `registerObject`, `registerInstances` (master copy of `instanceMatrix` and `instanceColor`), `apply`, `update` (5 m rule), `restore`, and the `useDetailCull` hook.
    - _Requirements: 3.3, 3.4, 3.5_

  - [x]* 8.2 Write property test for detail culling
    - Create `world/__tests__/detailCull.test.ts`.
    - **Property 21: Detail culling keeps exactly the near instances and restores everything**
    - **Validates: Requirements 3.3, 3.4, 3.5**

  - [x] 8.3 Register far trees and roads in `world/Trees.tsx`, `world/Vegetation.tsx` and `world/Roads.tsx`
    - Add one `useDetailCull` call per instance component and `registerObject` per road mesh with its bounding sphere. Terrain, water, sky and glass shells are never registered.
    - _Requirements: 3.1, 3.3, 18.6_

  - [x] 8.4 Register non-HQ lot details in `world/Buildings.tsx`
    - Register each non-HQ lot's `solid` and `lights` meshes with `detailCull`. The HQ and every glass shell stay unregistered.
    - _Requirements: 3.1, 3.3, 3.5, 18.6_

- [x] 9. Add the lobby scene and the runtime
  - [x] 9.1 Create `interior/Interior.tsx`, `interior/LobbyScene.tsx` and `interior/InteriorFill.tsx`
    - `Interior` renders nothing unless active, inside a `<group>` at the HQ position and rotation, with an error boundary that calls `interiorStore.exit()` and places the player at `findSpawn()`.
    - `LobbyScene`: lobby floor, 7 m ceiling, Core, jambs and a simple reception, sofas and plants drawn as palette boxes (replaced in task 16.2). No glass pane.
    - `InteriorFill`: an always-mounted ambient light, intensity 0 outdoors, tweened to 0.8 indoors.
    - _Requirements: 1.5, 1.7, 3.1, 8.1, 8.5_

  - [x] 9.2 Create `interior/InteriorRuntime.tsx` and mount it in `OfficeScene.tsx`
    - Per frame: read `playerPose`, run `entranceCrossing`, and on `"enter"` or `"exit"` toggle `active`, `level`, `gl.shadowMap.autoUpdate = !active`, `needsUpdate = true` on exit, `detailCull.apply` or `restore`, and the camera target. Call `detailCull.update` while active.
    - Mount `<InteriorRuntime/>`, `<Interior/>` and `<InteriorFill/>` inside `IslandWorld`.
    - Keep the lobby mounted and hidden on exit (design choice for Requirement 8.5).
    - _Requirements: 1.1, 1.2, 3.2, 3.4, 8.5_

- [x] 10. Checkpoint - Lobby and walk-in entrance
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Implement the ride and tablet logic
  - [x] 11.1 Create `interior/ride.ts`
    - `RIDE`, `tickTimes(from, to)`, `rideSample(from, to, t, reduceMotion)` and `rideAdvance(t, dt, ready)`. Reduced motion makes `door` take only 0 and 1.
    - _Requirements: 7.1, 7.2, 7.4, 7.7, 7.8, 7.12_

  - [x]* 11.2 Write property test for the ride timeline
    - Create `interior/__tests__/ride.timeline.test.ts`.
    - **Property 14: The ride timeline is the same shape for every trip**
    - **Validates: Requirements 7.1, 7.2, 7.4, 7.7, 7.12**

  - [x]* 11.3 Write property test for ride waiting
    - Create `interior/__tests__/ride.advance.test.ts`.
    - **Property 15: The ride waits for the destination**
    - **Validates: Requirements 7.8**

  - [x] 11.4 Create `interior/tabletState.ts`
    - Reducer for `{ inZone, dismissed, ride, shown }` with events `enterZone`, `leaveZone`, `dismiss`, `rideStart`, `rideDone`, and `decideSelection(current, selected)` returning `"dismiss"` or `"ride"`.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.8, 6.7, 6.8, 7.10_

  - [x]* 11.5 Write property test for the tablet reducer
    - Create `interior/__tests__/tablet.state.test.ts` with a reference model.
    - **Property 16: The tablet follows the cabin zone**
    - **Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.8, 7.10**

  - [x] 11.6 Create `interior/tabletKeys.ts` and `interior/tabletEntries.ts`
    - `tabletKey(ev, entries, editableFocus)` returning select, close or `null`, with a `handled` flag. `tabletEntries(top, pin, newFloors, current, labelOf)` returning entries highest first with the Lobby last, with accessible names containing the floor number, label, "new" and "current floor".
    - _Requirements: 5.7, 6.1, 6.2, 6.3, 6.4, 6.5, 6.9, 6.10_

  - [x]* 11.7 Write property test for the tablet floor list
    - Create `interior/__tests__/tablet.entries.test.ts` with an injected `labelOf`.
    - **Property 17: The tablet lists the floors correctly**
    - **Validates: Requirements 5.7, 6.1, 6.2, 6.3**

  - [x]* 11.8 Write property test for tablet keys
    - Create `interior/__tests__/tablet.keys.test.ts`.
    - **Property 18: Tablet keys select the right floor and are handled correctly**
    - **Validates: Requirements 6.4, 6.5, 6.9, 6.10**

- [x] 12. Build the lift, the placeholder floor and the tablet
  - [x] 12.1 Create `interior/ding.ts`
    - Lazily create one `AudioContext` on first call, play a 0.12 s decaying 880 Hz tone, and swallow every error.
    - _Requirements: 7.5, 7.6_

  - [x]* 12.2 Write unit test for `ding`
    - With an `AudioContext` that throws on construction and on `resume`, `ding()` does not throw.
    - _Requirements: 7.6_

  - [x] 12.3 Create `interior/Lift.tsx`
    - Cabin trim, two door leaves driven by `door` from the session, a counter label using drei `Html` styled with `var(--polly-*)`, and a `ding()` call on each tick.
    - _Requirements: 5.1, 7.1, 7.4, 7.5, 7.12_

  - [x] 12.4 Add ride state to `interior/interiorStore.ts`
    - Add `startRide`, `finishRide`, `markReady`, `ready`, and the tablet reducer wiring. Refuse `startRide` while a ride runs. Add a temporary `PLACEHOLDER_TOP` constant and a temporary `newFloors` list, removed in task 19.14.
    - _Requirements: 6.8, 7.10, 8.1_

  - [x] 12.5 Add a shell-only layout and `interior/PlaceholderFloor.tsx`
    - In `layouts.ts` return a shell-only `FloorLayout` (walls, Core, Lift_Lobby, no furniture, no desks) for levels 1 and up. `PlaceholderFloor` draws a slab, ceiling and Core with the Palette.
    - _Requirements: 5.1, 8.4_

  - [x] 12.6 Mount floors by level in `interior/Interior.tsx`
    - `FloorInterior key={level:seed}` mounts `LobbyScene` or `PlaceholderFloor`, plus `Lift`. Add a `ReadyProbe` that calls `markReady(level)` from an effect, with a 5 s fallback timer.
    - On unmount dispose instance buffers and non-shared geometries and materials. Visited floors stay mounted and hidden in the Floor_Cache (`floorCache.ts`, from `office-performance-and-feel`).
    - _Requirements: 7.7, 7.8, 8.1, 8.2, 8.4_

  - [x] 12.7 Create `interior/Tablet.tsx` and `interior/tablet.css`
    - Render after `<Hud/>` in `OfficeScene.tsx`. One focusable `<button>` per entry, highest first and Lobby last, with the accessible names from `tabletEntries`, a "You are here" marker, and a "New" badge. Drawn as a stainless lift panel with its own colour variables in `tablet.css`.
    - Capture-phase `keydown` using `tabletKey`, `preventDefault` for handled keys, block `Space` on a focused button, `blur()` after a pointer click. Call `releaseMouse(true)` on open and `armMouseLook()` on close without `Escape`. Labels are the placeholder "Floor N" until task 19.14.
    - _Requirements: 5.2, 5.3, 5.4, 5.6, 5.7, 5.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11_

  - [x] 12.8 Run rides in `interior/InteriorRuntime.tsx` and the ride camera in `explore/Explorer.tsx`
    - Detect the Lift_Cabin_Zone and dispatch tablet events. On `startRide`: lock input, glide to the stand point `liftFrame(level).rideStand`, switch to `RIDE_CAM`, advance the ride clock with `rideAdvance`, call `setLevel` at 0.5 s, hold at 2.5 s until ready, then place the player facing out, unlock input and call `finishRide`.
    - Read reduced motion with `matchMedia`.
    - _Requirements: 4.6, 5.5, 7.1, 7.2, 7.3, 7.7, 7.8, 7.9, 7.10, 7.12_

  - [ ]* 12.9 Write property test for the ride camera
    - Create `interior/__tests__/ride.camera.test.ts`.
    - **Property 13: The ride camera keeps the player in view**
    - **Validates: Requirements 4.6**

  - [x] 12.10 Make the floor counter an in-world, depth-tested indicator
    - Replace the drei `Html` counter (drawn over everything, the player included) with `interior/liftCounter.ts`: one canvas texture per theme, lit digits and a direction arrow on black glass, on an unlit `MeshBasicMaterial` with depth testing.
    - `liftCabin.ts` mounts the faces as one merged geometry: over the doors outside and inside, on a hall station at eye level beside the doors, on the back-wall display and on the operating panel.
    - Create `interior/__tests__/liftCounter.test.ts`: faces 2:1, over the doorway clear of the architrave and under the ceiling on every level, the hall station beside the frame, the material depth-tested.
    - _Requirements: 7.1, 7.4_

- [x] 13. Checkpoint - Lift, tablet and floor swap
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Build the furniture kit
  - [x] 14.1 Create `interior/furnitureKit.ts`
    - Per `FurnitureType` (desk, chair, monitor, meetingTable, sofa, kitchenCounter, plant, receptionDesk and more), one merged `BufferGeometry` per surface with a shared material per surface (`surfaces.ts`), within the triangle budgets of `FURNITURE_TRIANGLES`.
    - Pure `buildInstanceGroups(layout)` that groups placements by type.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_

  - [x] 14.2 Create `interior/FurnitureKit.tsx`
    - One `<instancedMesh>` per entry of `buildInstanceGroups`, matrices set in a layout effect, `dispose()` on unmount for instance buffers only.
    - _Requirements: 11.2, 11.3, 8.2_

  - [x]* 14.3 Write property test and unit tests for instancing
    - Covered in `interior/__tests__/furnitureKit.test.ts`.
    - **Property 27: Instancing and mounts are bounded by the layout**
    - **Validates: Requirements 11.2, 11.3**
    - Add unit tests for the eight kit types and each geometry's triangle count against its budget.

- [x] 15. Implement `layoutFloor`
  - [x] 15.1 Create `interior/layout.ts`
    - `layoutFloor(seed, level)` per the design algorithm, seeded by `mulberry32(Math.imul(seed, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b))`. Throw `RangeError` for a level that is not an office level or a non-integer seed.
    - Also export `validateLayout(layout)` returning a list of violations. No React, Three.js or browser imports.
    - _Requirements: 9.1, 9.2, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_

  - [x]* 15.2 Write property test for determinism
    - Covered in `interior/__tests__/layout.floor.test.ts`, including equal `buildInstanceGroups` output.
    - **Property 1: Layout is deterministic**
    - **Validates: Requirements 9.3, 8.4**

  - [x]* 15.3 Write property test for invalid arguments
    - Covered in `interior/__tests__/layout.floor.test.ts`.
    - **Property 2: Invalid arguments throw RangeError**
    - **Validates: Requirements 9.10**

  - [x]* 15.4 Write property test for the fixed shell
    - Covered in `interior/__tests__/layout.floor.test.ts`, also comparing with `lobbyLayout()`.
    - **Property 3: The shell, the cells and the lift never change**
    - **Validates: Requirements 9.5, 5.1**

  - [x]* 15.5 Write property test for zone rules
    - Covered in `interior/__tests__/layout.floor.test.ts`.
    - **Property 4: Zone rules hold**
    - **Validates: Requirements 9.6, 10.1, 10.2, 10.3, 10.4**

  - [x]* 15.6 Write property test for desks
    - Covered in `interior/__tests__/layout.floor.test.ts`.
    - **Property 5: Desks are well formed**
    - **Validates: Requirements 9.7, 9.8, 9.9**

  - [x]* 15.7 Write property test for furniture placement
    - Covered by `validateOfficeLayout` in `interior/__tests__/layout.floor.test.ts`.
    - **Property 6: Furniture placement is valid**
    - **Validates: Requirements 10.5, 9.6, 11.5**

  - [x]* 15.8 Write property test for reachability
    - Covered by `validateOfficeLayout` (a 0.2 m flood fill) in `interior/__tests__/layout.floor.test.ts`.
    - **Property 7: Every desk and zone is reachable**
    - **Validates: Requirements 10.6**

  - [x]* 15.9 Write property test for seed variation
    - Covered in `interior/__tests__/layout.floor.test.ts`.
    - **Property 8: Layouts vary with the seed**
    - **Validates: Requirements 10.7**

  - [x] 15.10 Switch `interior/layouts.ts` to `layoutFloor`
    - `layoutFor(level, seed)` returns `lobbyLayout()` for 0 and `layoutFloor(HQ_SEED + level, level)` for 1 and up. Run `validateLayout` in development and `console.error` on a violation.
    - _Requirements: 9.4, 8.4_

  - [x]* 15.11 Write unit test for the seed rule
    - `layoutFor(level, seed)` equals `layoutFloor(seed + level, level)` for sample levels.
    - _Requirements: 9.4_

  - [x]* 15.12 Write property test for walkability
    - Covered in `interior/__tests__/special.walkable.test.ts` with an independent oracle built from the plate and `layout.walkable`.
    - **Property 9: Walkability equals the layout data**
    - **Validates: Requirements 1.3, 1.8, 10.8**

  - [ ]* 15.13 Write property test for the interior camera ray
    - Create `interior/__tests__/ray.cast.test.ts` with a brute-force reference, over the lobby and `layoutFloor` layouts.
    - **Property 12: The interior camera stays on the near side of every collider**
    - **Validates: Requirements 4.2, 4.3, 4.4**

- [x] 16. Build the floor shell and replace the placeholder
  - [x] 16.1 Create `interior/FloorShell.tsx`
    - Shared geometries built once: floor and ceiling octagon plates, Core blocks, cabin walls, an instanced mullion every 1.8 m, 0.12 m sills. No glass pane. Lobby variant uses the 7 m ceiling and the porch jambs. Colours from `Palette`.
    - Keep the shell at or below 2,000 rendered triangles.
    - _Requirements: 11.6, 5.1_

  - [x] 16.2 Use shell and kit in `interior/Interior.tsx`
    - `FloorInterior` renders `FloorShell`, `FurnitureKit` (from `buildInstanceGroups(layoutFor(level, seed))`) and `Lift` for the lobby and every office floor. Delete `PlaceholderFloor.tsx` and `LobbyScene.tsx`.
    - _Requirements: 1.5, 8.4, 11.3, 11.6_

- [x] 17. Add the dev panel with the seed slider
  - [x] 17.1 Create `interior/DevPanel.tsx` and mount it in `OfficeScene.tsx`
    - Seed slider 0 to 9999 calling `setSeed`. Expose `window.__interior.counts()` reading `renderer.info.memory`. Load with `import.meta.env.DEV ? lazy(() => import("./DevPanel")) : null` so production builds drop it. Do not persist the seed.
    - _Requirements: 12.1, 12.2, 12.3, 12.7, 12.8_

  - [x] 17.2 Remount on seed change in `interior/InteriorRuntime.tsx`
    - On a seed change, remount the current floor within 500 ms. If the player is on a non-walkable point, place the player at `nearestWalkable`.
    - _Requirements: 12.4_

  - [ ]* 17.3 Write property test for seed input and recovery
    - Create `interior/__tests__/seed.recovery.test.ts`.
    - **Property 31: Seed input and recovery positions are always valid**
    - **Validates: Requirements 12.3, 12.4**

  - [ ]* 17.4 Write smoke scan tests
    - Create `interior/__tests__/scan.test.ts`: no `#hex`, `rgb(`, `rgba(` or `hsl(` in `interior/**`, `characters/InteriorAgents.tsx` and `tablet.css`; only `palette.ts` imports `shared/brand.ts`; pure modules import no `react`, `three` or `@react-three/*`.
    - _Requirements: 11.4, 11.7, 18.1, 18.5_

- [x] 18. Checkpoint - Furniture kit, shell, layoutFloor and seed slider
  - Ensure all tests pass, ask the user if questions arise.

- [x] 19. Implement the roster, labels, desk assignment and the desk store
  - [x] 19.1 Create `interior/roster.ts`
    - `OfficeDepartment`, `AgentStatus`, `AgentSpec`, `DEMO_ROSTER` with 8 sample agents for tests (ids `agent-ava` to `agent-hal`; support x2, marketing x2, research x2, inbox, design; four busy, four idle; the live roster starts empty and is filled from the backend), and `rosterStore` with `add`, `removeLast`, `setStatus` and a ticker that flips one random agent's status every 20 to 40 s while the page is visible.
    - _Requirements: 13.1, 13.2, 13.3, 13.8_

  - [ ]* 19.2 Write unit test for the roster
    - Check about 8 agents, unique ids, at least 3 departments and both statuses.
    - _Requirements: 13.1, 13.2_

  - [x] 19.3 Create `interior/floorLabel.ts`
    - `floorLabel(level, roster, assignment, names, floors)`: "Lobby" for 0, a special floor's name, a team's floor name, otherwise "Open office", "Open office 2" and on.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_

  - [ ]* 19.4 (Removed: the department labels were replaced; `floorLabel.test.ts` now checks the Open office labels) Write property test for floor labels
    - Create `interior/__tests__/floorLabel.test.ts`.
    - **Property 26: Floor labels follow the occupants**
    - **Validates: Requirements 16.1, 16.2, 16.3, 16.4**

  - [x] 19.5 Desk state parsing (no separate `deskState.ts`)
    - `DeskState` and `clearBadge(state, level)` in `assignment.ts`; `parseDeskState(raw)` (total) and `serializeDeskState` in `deskStore.ts`. Storage key `polly.interior.desks.v1`.
    - _Requirements: 13.4, 13.6, 7.11, 15.4_

  - [x] 19.6 Create `interior/assignment.ts`
    - `assignDesks(prev, roster, layoutOf, pinLevel, teamSeats)` and `activeFloors`, following normalise, place (same department pod, lowest active floor, new floor at the lowest office level nobody uses), prune. No `topFloor`. Pure.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9_

  - [ ]* 19.7 Write property test for assignment invariants
    - Create `interior/__tests__/assignment.invariants.test.ts`. (Not built as a property test; examples are in `deskStore.test.ts` and `desk.levels.test.ts`.)
    - **Property 22: Desk assignment keeps its invariants**
    - **Validates: Requirements 14.3, 14.4, 14.5, 14.6, 14.7, 13.5, 12.5**

  - [ ]* 19.8 Write property test for the placement rule
    - Create `interior/__tests__/assignment.placement.test.ts` with a brute-force oracle. (Not built.)
    - **Property 23: A new agent gets the desk the placement rule names**
    - **Validates: Requirements 14.1, 14.2**

  - [x]* 19.9 Write property test for floor addition and removal
    - Covered by examples in `interior/__tests__/deskStore.test.ts` and `interior/__tests__/desk.levels.test.ts`.
    - **Property 24: Floors appear and disappear with the occupants**
    - **Validates: Requirements 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9**

  - [x]* 19.10 Write property test for desk state storage
    - Covered in `interior/__tests__/deskStore.test.ts`.
    - **Property 25: Desk state survives storage and bad data never breaks it**
    - **Validates: Requirements 13.4, 13.6**

  - [ ]* 19.11 Write property test for selection and badge clearing
    - Create `interior/__tests__/ride.selection.test.ts`.
    - **Property 19: Selecting a floor starts a ride or does nothing, and arrival clears the badge**
    - **Validates: Requirements 6.7, 6.8, 7.11, 15.4**

  - [x] 19.12 Create `interior/deskStore.ts`
    - Store following `characters/store.ts` (in-memory state, listeners, `useSyncExternalStore`), reading `localStorage` through `parseDeskState` and writing inside `try/catch`. Subscribe to `rosterStore`, `interiorStore.seed` and `interiorStore.level` and re-run `assignDesks` with the player's office level as `pinLevel`. Export `clearBadge(level)` and `useDeskState()`.
    - _Requirements: 12.5, 13.4, 13.5, 13.6, 13.7, 13.8, 14.1, 15.8_

  - [x]* 19.13 Write unit test for storage failures
    - A `localStorage` whose `getItem` or `setItem` throws leaves the store working in memory with all agents assigned.
    - _Requirements: 13.6, 13.7_

  - [x] 19.14 Wire desk state into the tablet and the ride
    - Remove `PLACEHOLDER_TOP` and the temporary badge list from `interiorStore.ts`. `Tablet.tsx` takes floors and badges from `deskStore` and labels from `floorLabel`. `InteriorRuntime.tsx` calls `clearBadge(level)` on ride completion and keeps the pin level up to date. Update the tablet within 200 ms of a roster change.
    - _Requirements: 6.1, 6.3, 6.11, 7.11, 15.4, 15.8, 16.6_

- [x] 20. Add agents that sit or wander
  - [x] 20.1 Create `interior/nav.ts`
    - `findPath(layout, from, to)`: A* on a 0.25 m grid (`NAV_STEP`), 8 neighbours, no corner cutting, cells free at margin 0.32 (`NAV_MARGIN`), then pulled tight with `clearLine`.
    - _Requirements: 17.3, 17.7_

  - [x] 20.2 Create `interior/agentBehavior.ts`
    - The `AgentBrain` class, one per agent on the mounted floor, with its phases (rest, rise, walk, settle). Pure. (In the app every agent is kept at its desk, `agents/stateBody.ts`.)
    - Busy agents sit with `yaw = desk.facing`; idle agents leave the seat within 1 s, walk at `WALK_SPEED`, and pause 2 to 8 s with `idle` or `talk`; an agent with no desk behaves as idle.
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.10_

  - [x]* 20.3 Write property test for agent movement
    - Covered in `interior/__tests__/agents.test.ts`.
    - **Property 28: Agents only walk where the floor is walkable**
    - **Validates: Requirements 17.7, 17.3**

  - [x]* 20.4 Write property test for sitting and wandering
    - Covered in `interior/__tests__/agents.test.ts`.
    - **Property 29: Agents sit when busy and wander when idle**
    - **Validates: Requirements 17.2, 17.4, 17.5, 17.6, 17.10**

  - [ ]* 20.5 Write property test for mount determinism
    - Create `characters/__tests__/agent.mount.test.ts`.
    - **Property 30: Mounting a floor places agents the same way every time**
    - **Validates: Requirements 17.8, 17.1**

  - [x] 20.6 Dispose cloned materials in `characters/Character.tsx`
    - Add a cleanup effect that disposes the materials cloned in `rig` (not textures). Behaviour for the Player_Character and the Crowd is otherwise unchanged.
    - _Requirements: 8.2, 8.3, 17.9_

  - [x] 20.7 Create `interior/InteriorAgents.tsx` and mount it in `interior/Interior.tsx`
    - Render a `<Character>` for each roster agent whose Desk_Id is on this level, inside the HQ-local group, with appearances from `assignAgentAvatars` and `HARNESS_COLORS`. Drive each agent with its `AgentBrain`.
    - Wrap in `<Suspense>` with `ReadyProbe` in the same boundary, and an error boundary that calls `markReady`.
    - _Requirements: 17.1, 17.2, 17.3, 17.8, 17.9, 7.8_

- [x] 21. Finish the dev controls and prewarm
  - [x] 21.1 Add agent controls to `interior/DevPanel.tsx`
    - Add and remove demo agent buttons, per-agent status buttons, and a "Building full" note when an agent cannot be assigned.
    - _Requirements: 12.6, 13.8_

  - [x] 21.2 Prewarm shaders in `interior/InteriorRuntime.tsx`
    - Keep the lobby mounted, hidden and warmed outdoors (`Interior.tsx`), so the first entry has no visible stall.
    - _Requirements: 1.1, 3.6_

- [x] 22. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Core implementation tasks are never optional.
- Each task references specific requirement criteria for traceability.
- Property tests validate the 32 correctness properties from the design. Unit tests cover specific examples and edge cases.
- Not covered by automated tests, and checked by hand as listed in the design's Testing Strategy: frame rate (3.6), resource growth over 20 rides (8.3), shadow freeze and cull draw calls, lighting, door animation, Reduce Motion and keyboard-only use of the tablet.
- Run `make web-build` after the last task to confirm the dev panel is absent from `web/dist` (Requirement 12.2).
- The explore lock (former tasks 7.1 and 7.2) was replaced by the Dollhouse of `hq-ceo-office-dollhouse-amenity`. The mode store has no `lockExplore`, and Property 20 is covered by Property 11 of that spec.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1", "3.2", "3.3", "4.1"] },
    { "id": 1, "tasks": ["3.4", "4.2", "4.3", "5.1", "5.3", "8.1"] },
    { "id": 2, "tasks": ["4.4", "5.2", "5.4", "5.5", "8.2", "8.3", "8.4"] },
    { "id": 3, "tasks": ["6.1", "7.3"] },
    { "id": 4, "tasks": ["6.2", "9.1"] },
    { "id": 5, "tasks": ["7.4", "7.5"] },
    { "id": 6, "tasks": ["9.2"] },
    { "id": 7, "tasks": ["11.1", "11.4", "12.1"] },
    { "id": 8, "tasks": ["11.2", "11.3", "11.5", "11.6", "12.2", "12.3", "12.4", "12.5"] },
    { "id": 9, "tasks": ["11.7", "11.8", "12.6", "12.7", "12.9"] },
    { "id": 10, "tasks": ["12.8", "12.10"] },
    { "id": 11, "tasks": ["14.1", "15.1", "16.1"] },
    { "id": 12, "tasks": ["14.2", "14.3", "15.2", "15.3", "15.4", "15.5", "15.6", "15.7", "15.8", "15.9", "15.10"] },
    { "id": 13, "tasks": ["15.11", "15.12", "15.13", "16.2"] },
    { "id": 14, "tasks": ["17.1", "17.2", "17.3"] },
    { "id": 15, "tasks": ["17.4"] },
    { "id": 16, "tasks": ["19.1", "19.5"] },
    { "id": 17, "tasks": ["19.2", "19.3", "19.6", "19.10", "19.11"] },
    { "id": 18, "tasks": ["19.4", "19.7", "19.8", "19.9", "19.12"] },
    { "id": 19, "tasks": ["19.13", "19.14"] },
    { "id": 20, "tasks": ["20.1", "20.6"] },
    { "id": 21, "tasks": ["20.2"] },
    { "id": 22, "tasks": ["20.3", "20.4", "20.5", "20.7"] },
    { "id": 23, "tasks": ["21.1", "21.2"] }
  ]
}
```
