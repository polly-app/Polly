# Implementation Plan: HQ CEO Office, Dollhouse View and Amenity Floor

## Overview

All code is TypeScript under `web/src/office/`, mostly in `interior/`. No Swift, backend route, `/ws` message or Bridge message type is added. Pure modules (no React, Three.js or DOM imports) are built first and tested in Node. React Three Fiber components are thin wrappers over them.

The plan has four phases, each ending with a checkpoint where `pnpm typecheck` and `pnpm test` pass and the app still builds:

1. **Shared foundations.** Per-level row lookup (`specialFloors.ts`, `floorY` and `ceilingY` by row), plate shells, theme and amenity stores, and per-theme palettes. This includes the four additive edits to First_Spec files that already exist: `types.ts`, `geom.ts`, `dimensions.ts` and `palette.ts`.
2. **CEO office and amenity floor.** The two fixed layouts, the six new furniture types, the Wall_Screen, the tablet entries, the `P` and `F` Floor_Keys, the path-based ride counter and the Dev_Panel controls.
3. **Dollhouse.** The state machine that replaces `lockExplore`, the HUD World radio, the HQ-only clipping materials, the cut plane, the probe-disable edit, the camera rig and the wiring into `Explorer`, `InteriorRuntime` and `OfficeScene`. It also contains the explicit task that updates the First_Spec documents affected by the replacement.
4. **Halloween dressing layer.** `selectDressing`, the instanced `DressingLayer`, the theme-aware fill light and the scan test.

Notes on the order:

- Task 8.1 only edits First_Spec documents and has no code dependency. It is scheduled in the first wave of the dependency graph so that nobody implements First_Spec tasks 7.1 and 7.2 (the explore lock) before they are removed.
- Test tasks are optional (`*`). Each correctness property has its own test file, so test tasks never write the same file.
- Test files live in `web/src/office/interior/__tests__/` unless a path is given. Run them with `cd web && pnpm test` and type-check with `cd web && pnpm typecheck`.

## Tasks

- [x] 1. Per-level row lookup and plate geometry
  - [x] 1.1 Create `interior/specialFloors.ts`
    - Export `AMENITY_LEVEL = 26`, `CEO_LEVEL = 27`, `SpecialLevel`, `isSpecialLevel`, the `Plate` type, `PLATES` (Plate_0 half 17, diag 27, chamfer 7; Plate_1 half 13.6, diag 21.7, chamfer 5.5; Plate_2 half 10.2, diag 16.4, chamfer 4.0, with `radius = hypot(half, half - chamfer)` and `y0`/`y1` of 0 to 110.2, 110.2 to 159.6, 159.6 to 190), `plateFor(level)` (`RangeError` unless an integer in 0..27), `slabRow(level)` (levels 1 to 25 give `level - 1`, 26 gives 26, 27 gives 38), `rowStart(level)` (`lobbyH + slabRow * floorH`), `specialLabel(level)` ("Amenity", "CEO Office", else null), `SPECIAL_KEY` (`KeyF`, `KeyP`), `LIFT_AISLE` (`x` -1.5 to 1.5, `z` 4.5 to 9.5) and `checkHqTiers(drawn)`.
    - `checkHqTiers` compares tier boundaries 110.2, 159.6 and 190, widths 34, 27.2 and 20.4, and crown height 5 with a 1e-6 tolerance, and returns one message per differing value that names the value.
    - Import only `../world/hqGrid`. No React, Three.js or browser API. Floor surface of a Special_Floor is `rowStart + HQ_GRID.slab` (design finding D1, which corrects the "spandrel" wording of Requirement 1.4).
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.9, 1.10, 3.3_

  - [x] 1.2 Edit `interior/types.ts` (First_Spec edit 1 of 4)
    - Rename the union `CellId` to `GridCellId` and add `SpecialZoneId` (`cafeteria`, `meetingA`, `meetingB`, `gameRoom`, `executive`, `lounge`, `common`), with `CellId = GridCellId | SpecialZoneId`.
    - Add to `ZoneType`: `cafeteria`, `meetingRoom`, `gameRoom`, `executive`, `lounge`. Add to `FurnitureType`: `executiveDesk`, `wallScreen`, `coffeeTable`, `diningTable`, `gameTable`, `arcadeCabinet`.
    - Add the optional `approach?: [number, number]` to `FloorLayout.zones[]` and the optional `partition?: true` to `Blocker`.
    - Update the code that needs the eight grid cells (`shell.ts` `CELL_IDS`, `CELL_RECTS`, `cellAt`, and the `layoutFloor` code if present) to use `GridCellId`. Edits are additive and every existing call keeps compiling.
    - _Requirements: 8.1, 8.2, 8.8_

  - [x] 1.3 Edit `interior/geom.ts` (First_Spec edit 2 of 4)
    - Change the signatures to `insideOctagon(x, z, shrink = 0, plate = PLATES[0])` and `rectInsideOctagon(r, shrink = 0, plate = PLATES[0])`, using `plate.half` and `plate.diag` in place of `GLASS_HALF` and `GLASS_DIAG`. Default arguments keep every Plate_0 call unchanged.
    - _Requirements: 1.8_

  - [x] 1.4 Edit `interior/dimensions.ts` and `interior/shell.ts` (First_Spec edit 3 of 4)
    - `floorY` and `ceilingY` call `rowStart(level)` for `level >= 1`. Levels 1 to 25 must return today's numbers. Levels 26 and 27 give 112.7141 and 116.2756 m, and 161.2810 and 164.8425 m (above `baseY`).
    - Add `clearHeight(level) = ceilingY - floorY` to `dimensions.ts` and make `shell.ts` `clearHeight` delegate to it. Re-export `GLASS_HALF` and `GLASS_DIAG` as `PLATES[0].half` and `PLATES[0].diag`. `MAX_LEVEL` stays 25.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [x] 1.5 Make walkability and the camera ray test follow the plate of the level
    - In `interiorWalkable.ts` (`isWalkableIn`) and `interiorRay.ts` (`interiorCast`) take the wall octagon from `plateFor(layout.level)` and pass it to `insideOctagon` and the ray octagon test, so the player and the camera stay inside the plate of the current floor.
    - _Requirements: 1.8_

  - [x]* 1.6 Write property test for slab heights and tier fit
    - Create `interior/__tests__/special.slabs.test.ts`.
    - **Property 1: Special slabs sit on the facade grid and inside their plate**
    - **Validates: Requirements 1.2, 1.3, 1.4, 1.5**

  - [x]* 1.7 Write property test for `plateFor`
    - Create `interior/__tests__/special.plate.test.ts`.
    - **Property 2: plateFor returns the right plate**
    - **Validates: Requirements 1.6**

  - [x]* 1.8 Write property test for the HQ tier check
    - Create `interior/__tests__/hqTiers.check.test.ts`.
    - **Property 5: The HQ tier check names exactly the values that differ**
    - **Validates: Requirements 1.9**

  - [x]* 1.9 Write unit tests for plate and height constants
    - Create `interior/__tests__/special.constants.test.ts`.
    - Check `PLATES[0]` equals `GLASS_HALF` and `GLASS_DIAG`, the three radii are 19.72, 15.83 and 11.94 to two decimals, and the floor and ceiling of levels 26 and 27 equal 112.71 and 116.28, and 161.28 and 164.84, to two decimals.
    - _Requirements: 1.2, 1.3, 1.4, 1.6_

- [x] 2. Theme and amenity stores and per-theme palettes
  - [x] 2.1 Create `interior/themes.ts` and `interior/amenity.ts` (pure)
    - `themes.ts`: `Theme = "default" | "halloween"`, `THEME_KEY = "polly.interior.theme.v1"`, `parseTheme(raw)` (exactly the two strings, else null) and `resolveTheme(search, stored)` (first `theme` URL parameter if valid, else the stored value if valid, else `default`; never throws).
    - `amenity.ts`: `AMENITY_KEY = "polly.interior.amenity.v1"`, `parseAmenity(raw)` (`"on"` or `"off"`, else null), `serializeAmenity(on)` and `amenityListed(setting, currentLevel)` (`setting || currentLevel === AMENITY_LEVEL`).
    - No React, Three.js or DOM imports.
    - _Requirements: 2.1, 2.2, 2.6, 12.1, 12.2, 12.3, 12.5, 12.10_

  - [x] 2.2 Edit `interior/palette.ts` (First_Spec edit 4 of 4)
    - Add the roles `statusBusy`, `statusIdle`, `screenBackground`, `screenText`, `pumpkin`, `pumpkinStem`, `cobweb`, `cabinet` and `felt` to `SurfaceRole`.
    - Turn `defaultPalette()` into `buildPalette("default")` (same values as today for the existing roles) and add `buildPalette("halloween")`, a memoised `paletteFor(theme)` and `applyTheme(theme)` (`setPalette(paletteFor(theme))`). The live `Palette` object and `setPalette` stay.
    - Halloween roles `floor`, `wall`, `ceiling` and `core` are darker than `default` and within 30 degrees of the hue of `brand.purple`. Pumpkin is `pink.lerp(yellow, 0.62)` and cobweb is a scaled-down white (design finding D14). Use only `Color.lerp`, `multiplyScalar` and `offsetHSL`, with no colour literal. `palette.ts` stays the only interior file that imports `shared/brand.ts`.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.10_

  - [x] 2.3 Create `interior/themeStore.ts` and `interior/amenityStore.ts`
    - Follow `characters/store.ts` (module state, listeners, `useSyncExternalStore`) and accept injectable `storage` and `search` for tests.
    - `themeStore`: `get`, `set`, `subscribe`, `useTheme()`. Initial value `resolveTheme(location.search, readStorage())`. The URL value is never written back. `set` writes `THEME_KEY` inside `try/catch` on every call, emits only on change, and calls `applyTheme(theme)` before emitting.
    - `amenityStore`: `get`, `set`, `subscribe`, `useAmenity()`. Initial value `parseAmenity(raw) ?? true`, writes inside `try/catch` on change.
    - Both swallow storage errors and keep working in memory.
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 12.1, 12.2, 12.4, 12.5, 12.7, 12.8_

  - [x]* 2.4 Write property test for theme resolution
    - Create `interior/__tests__/theme.resolve.test.ts`.
    - **Property 19: Theme resolution follows the param, then storage, then the default**
    - **Validates: Requirements 12.2, 12.3, 12.8, 12.10**

  - [x]* 2.5 Write property test for stored settings
    - Create `interior/__tests__/settings.storage.test.ts`, with fake storages whose `getItem` or `setItem` throw.
    - **Property 20: Stored settings round-trip, bad data never breaks them, and the URL is never persisted**
    - **Validates: Requirements 2.1, 2.5, 2.6, 12.4, 12.5**

  - [x]* 2.6 Write property test for the theme palettes
    - Create `interior/__tests__/palette.themes.test.ts`.
    - **Property 21: Every theme maps every role, and the halloween shell is darker and purple**
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.5, 13.6**

- [x] 3. Plate shells
  - [x] 3.1 Create `interior/panelPosts.ts` and `interior/floorKey.ts` (pure)
    - `panelPosts(plate, opts?)`: one post per panel boundary of each edge, `max(1, round(edgeLength / 1.8))` panels per edge, all on the wall line, deterministic. `opts.skipSpan` on the back edge keeps only the two end posts of that edge.
    - `floorKey(level, seed, theme)` returns `${level}:${theme}` for special levels and `${level}:${seed}:${theme}` otherwise.
    - _Requirements: 9.2, 6.14, 15.2_

  - [x] 3.2 Extend `interior/FloorShell.tsx` to take a plate
    - Take `plate` and `layout`. Build per-`(plate.index, theme)` cached geometries: floor and ceiling octagon caps (`octagonPlate(plate)` using the same `chamfer` outline as the exterior, inset by `WALL_INSET`), Core blocks, cabin walls, instanced posts from `panelPosts(plate)`, sills, and one merged partition mesh from `layout.walkable.blockers.filter((b) => b.partition)`.
    - The CEO_Office passes `skipSpan` for the back edge and draws no sill there. The ceiling plate is a named mesh that the Dollhouse hides later. Colours come from `paletteFor(theme)`. Keep the shell at or below 2,000 triangles per plate. Levels 0 to 25 render as before.
    - _Requirements: 1.6, 1.7, 8.9, 9.2, 11.7_

  - [x] 3.3 Add the HQ tier dev warning in `world/Buildings.tsx`
    - Add a named `HQ_CROWN_H = 5` used by `buildCrown` and by the check, with no change to any rendered output.
    - In development only (`import.meta.env.DEV`), call `checkHqTiers` with the drawn tier boundaries, widths and crown height, and `console.warn` each returned message.
    - _Requirements: 1.9, 16.3_

  - [x]* 3.4 Write property test for panel posts
    - Create `interior/__tests__/panelPosts.test.ts`.
    - **Property 25: Shell posts line up with the panels, and the Big_Window has none**
    - **Validates: Requirements 9.2**

- [x] 4. Checkpoint - Shared foundations
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 5. CEO office and amenity floor layouts, furniture and Wall_Screen
  - [x] 5.1 Create `interior/specialLayout.ts` (pure)
    - `specialLayout(level)` returns the two hand-authored layouts of the design, with an empty `desks` list, the Core, cabin walls, partition walls (`kind: "wall"`, `partition: true`, height 2.7) and furniture footprints in `walkable.blockers`, and the named zones with `approach` points. The result is equal for equal arguments and independent of any seed.
    - `validateSpecialLayout(layout)` returns violations for: footprints outside the plate octagon inset by `WALL_INSET`, footprints in the Core, overlapping footprints, anything in `LIFT_AISLE`, unreachable zone or Executive_Desk approach points (0.1 m flood fill from the Lift_Lobby centre with blockers grown by 0.42), overlapping zones, missing partitions, the content counts of Requirements 9 and 11, and a non-empty `desks` list.
    - No React, Three.js or browser imports.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.10, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

  - [x] 5.2 Wire `layoutFor` and `validateLayout` to the special layouts
    - `layoutFor(level, seed)` returns `lobbyLayout()` for 0, `layoutFloor(HQ_SEED + level, level)` for 1 to 25, `specialLayout(level)` for 26 and 27 for every seed (memo key `level` for special levels), and throws `RangeError` otherwise. `layoutFloor` is never called for 26 or 27.
    - `validateLayout(layout)` calls `validateSpecialLayout` when `isSpecialLevel(layout.level)`. In development, run `validateLayout` on each Special_Layout when it mounts and `console.error` every violation.
    - _Requirements: 4.9, 8.6, 8.7_

  - [x] 5.3 Extend the furniture kit with six types and per-theme caches
    - In `furnitureKit.ts` add merged vertex-coloured geometries for `executiveDesk`, `wallScreen`, `coffeeTable`, `diningTable`, `gameTable` and `arcadeCabinet` (sizes from the design, each at most 200 triangles). Add `kitFor(theme)` that builds from `paletteFor(theme)` on first use and caches per theme (never disposed).
    - In `FurnitureKit.tsx` render one instanced mesh per type through `buildInstanceGroups`, taking the kit for the current theme.
    - _Requirements: 8.8, 13.1, 15.3_

  - [x] 5.4 Create `interior/screenRows.ts` (pure)
    - `SCREEN_CAPACITY = 24`, the `ScreenRow` and `ScreenView` types and `screenRows(roster, capacity = SCREEN_CAPACITY)`: the first `min(n, capacity)` agents in roster order with name, Department, status and the text `"Busy"` or `"Idle"`, `more = max(0, n - capacity)` and `empty = n === 0`.
    - _Requirements: 10.1, 10.2, 10.3, 10.5, 10.6, 10.9_

  - [x] 5.5 Create `interior/WallScreen.tsx`
    - Read the `wallScreen` placement from the layout. Draw a 2048 x 1024 `CanvasTexture` on a `MeshBasicMaterial({ map, toneMapped: false })` plane (3.0 x 1.5 m). Two columns of 12 rows with name, Department, status text and a swatch from the `statusBusy` and `statusIdle` roles, a "+N more" line, and "No agents" when empty. Colour strings come from `Color.getStyle()` of the Palette roles.
    - Draw once on mount and again on each `rosterStore` change, never per frame. Subscribe on mount and unsubscribe on unmount, and dispose the texture and material. A null 2D context leaves the plane blank without throwing. Make no backend call.
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.10_

  - [ ] 5.6 Mount special floors in `interior/Interior.tsx`
    - `FloorInterior key={floorKey(level, seed, theme)}` mounts `FloorShell` with `plateFor(level)`, `FurnitureKit` from `buildInstanceGroups(layoutFor(level, seed))` and `Lift`. Mount `WallScreen` on level 27. Mount no `InteriorAgents` on levels 26 and 27.
    - The Amenity_Floor mounts only while `amenityListed(setting, level)` holds: with the setting off it is kept while the player is on it and removed after the player leaves by a Ride, and a floor selection for it is ignored when it is off and the player is elsewhere. Report readiness through the same `ReadyProbe` and 5 s fallback as every floor.
    - _Requirements: 2.7, 2.8, 2.9, 4.5, 4.6, 4.7, 9.5, 11.6_

  - [x]* 5.7 Write property test for the shell on every level
    - Create `interior/__tests__/special.shell.test.ts`.
    - **Property 3: The shell, the Core and the lift are the same on every level**
    - **Validates: Requirements 1.7, 4.9, 8.6**

  - [x]* 5.8 Write property test for plate-aware walkability and ray cast
    - Create `interior/__tests__/special.walkable.test.ts`.
    - **Property 4: Walkability and the camera ray follow the plate of the level**
    - **Validates: Requirements 1.8**

  - [x]* 5.9 Write property test for special layout validity
    - Create `interior/__tests__/special.layout.test.ts`, including the injected faults.
    - **Property 6: Special layouts are valid, and the validator catches faults**
    - **Validates: Requirements 8.1, 8.3, 8.4, 8.5, 9.6, 11.1, 11.5, 11.7**

  - [x]* 5.10 Write property test for the Wall_Screen rows
    - Create `interior/__tests__/screenRows.test.ts`.
    - **Property 18: The Wall_Screen rows list the roster in order up to the capacity**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.5, 10.6, 10.9**

  - [x]* 5.11 Write unit tests for the fixed layout contents
    - Create `interior/__tests__/special.content.test.ts`.
    - CEO_Office: one Executive_Desk and chair, a sofa and a coffee table, one screen wall, a window span of at least 6.0 m. Amenity_Floor: at least 3 dining tables and 12 cafeteria chairs, 2 meeting rooms each with a table, 4 or more chairs and a 1.6 m doorway, a game table, 4 arcade cabinets and a sofa. Spy that `layoutFloor` is never called for 26 or 27.
    - _Requirements: 8.6, 9.1, 9.2, 9.3, 9.4, 11.2, 11.3, 11.4_

  - [x]* 5.12 Write unit tests for the Wall_Screen subscription
    - Create `interior/__tests__/wallscreen.test.ts` with a fake roster and a fake canvas.
    - The screen subscribes once on mount, redraws once per roster change, unsubscribes on unmount, and does not throw when the 2D context is null.
    - _Requirements: 10.4, 10.7, 10.8_

- [ ] 6. Tablet entries, Floor_Keys, ride counter and Dev_Panel controls
  - [ ] 6.1 Make `interior/ride.ts` path based
    - Add `ridePath(entryLevels, from, to)` (entries strictly between `from` and `to` in the direction of travel, then `to`), `tickTimes(steps)` (evenly spaced inside 0.5 to 2.5 s) and `rideSample(from, path, t, reduceMotion)`. Keep `RIDE` (3.0 s, 0.5 s close, 2.5 s travel end) and `rideAdvance`. For the entry list `[top .. 1, 0]` the counter sequence equals the First_Spec one.
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

  - [ ] 6.2 Extend `tabletEntries.ts`, `tabletKeys.ts` and `floorLabel.ts`
    - `tabletEntries(top, newFloors, current, labelOf, amenitySetting)` returns `[27, 26 (when amenityListed), top .. 1, 0]`, with `key` "P" for 27, "F" for 26, the digit for levels 0 to 9 and null otherwise, `isNew` false for 26 and 27, and accessible names such as "Floor 27, CEO Office, key P" with ", current floor" when current.
    - `tabletKey(ev, entries, editableFocus)`: `KeyP` selects level 27 and `KeyF` selects level 26 only when it is listed, both without modifiers and without editable focus, with `handled` true (the caller calls `preventDefault`). An unlisted `KeyF` returns null with `handled` false. Digit keys are unchanged.
    - `floorLabel` returns `specialLabel(level)` for 26 and 27 before the department rule.
    - _Requirements: 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.6, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [ ] 6.3 Extend `interior/interiorStore.ts` for special floors
    - `startRide(to)` accepts levels 0 to 25, 26 and 27, and refuses `to === AMENITY_LEVEL` when the Amenity_Setting is off and the current level is not 26. `interiorSession` keeps the `ride` flag that `mode.ts` reads later. `interiorStore.ts` never imports `mode.ts`.
    - _Requirements: 2.9, 4.1, 4.8, 6.11_

  - [ ] 6.4 Keep special levels out of desk assignment and pins
    - Add `pinLevelFor(level)` (the level for 1 to 25, else 0) and use it for the Desk_Store pin. `activeFloors` and `topFloor` keep covering 1 to Top_Floor only. `clearBadge(level)` runs only for levels 1 to 25. No Desk is assigned and no New_Badge is set on level 26 or 27.
    - _Requirements: 3.5, 3.6, 3.7_

  - [ ] 6.5 Run rides to and from special floors in `interior/InteriorRuntime.tsx`
    - At Ride start take a snapshot of the entry list and compute `ridePath` from it. Step the counter once per path element, swap the interior while the doors are fully closed, place the player in the Lift_Cabin_Zone facing out when the doors have opened, and complete a Ride to the Amenity_Floor even if the setting turns off meanwhile.
    - Use `pinLevelFor(level)` as the pin level and call `clearBadge(level)` only for levels 1 to 25.
    - _Requirements: 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

  - [ ] 6.6 Update `interior/Tablet.tsx` and `interior/tablet.css`
    - Render the CEO_Entry and the Amenity_Entry above the Active_Floors, show the Floor_Key letter as visible text on each, use the accessible names from `tabletEntries`, and show no "New" on special entries. Handle `KeyP` and `KeyF` in the capture-phase handler through `tabletKey` and call `preventDefault` only when `handled`. Selecting the current special floor hides the tablet without a Ride. All colours use `var(--polly-*)`.
    - _Requirements: 3.1, 3.2, 3.4, 3.6, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [ ] 6.7 Add the Amenity toggle, Theme switch and counts to `interior/DevPanel.tsx`
    - Add a toggle bound to `amenityStore` and a `default`/`halloween` switch bound to `themeStore`. Both update within 1 frame and persist within 1 s. Extend `window.__interior.counts()` to also report distinct materials and geometries found by traversing the scene (design finding D11). Neither control exists in production builds.
    - _Requirements: 2.3, 2.4, 12.6, 12.7, 16.7_

  - [ ]* 6.8 Write property test for the tablet entries
    - Rewrite `interior/__tests__/tablet.entries.test.ts` (it replaces First_Spec Property 17; create it if the file does not exist yet).
    - **Property 7: The tablet lists the floors in order, with the Amenity rule and no badge on special floors**
    - **Validates: Requirements 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.6**

  - [ ]* 6.9 Write property test for the Floor_Keys
    - Rewrite `interior/__tests__/tablet.keys.test.ts` (it replaces First_Spec Property 18; create it if the file does not exist yet).
    - **Property 8: Floor keys select the right entry and are handled correctly**
    - **Validates: Requirements 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14**

  - [ ]* 6.10 Write property test for the ride counter
    - Rewrite `interior/__tests__/ride.timeline.test.ts` (it replaces First_Spec Property 14; create it if the file does not exist yet).
    - **Property 9: The ride counter steps once per entry**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4**

  - [ ]* 6.11 Write property test for desks and pins on special floors
    - Create `interior/__tests__/desk.levels.test.ts`.
    - **Property 26: Special floors never take desks or pins**
    - **Validates: Requirements 3.5, 3.7**

  - [ ]* 6.12 Write unit test for a Ride to the Amenity_Floor when the setting turns off
    - Create `interior/__tests__/ride.amenityoff.test.ts`.
    - A Ride started toward level 26 completes after the Amenity_Setting is turned off, and a new Ride to level 26 is then refused.
    - _Requirements: 2.8, 2.9, 4.8_

- [ ] 7. Checkpoint - CEO office, amenity floor and tablet
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Replace the explore lock with the Dollhouse state machine
  - [ ] 8.1 Update the First_Spec documents affected by the replacement
    - `hq-interior-lobby-lift-floors/requirements.md`: replace criteria 2.1 and 2.2 with a pointer to the Dollhouse of this spec (World requests are accepted inside the HQ and mean Dollhouse, except during a Ride). Amend criterion 2.3 for the `FOCUS_EVENT` exception while Dollhouse_Active. Update the "Future work" paragraph and the scope line that says the World_View is not available inside the HQ.
    - `hq-interior-lobby-lift-floors/design.md`: remove `lockExplore`, `isLocked`, `useModeLocked` and the disabled World radio from the `explore/mode.ts` and `explore/Hud.tsx` rows and from step 1 of the `InteriorRuntime` frame flow. Remove the error-boundary "unlock" wording. Replace Property 20 with a pointer to Property 11 of this spec and drop the `mode.lock.test.ts` entry from the Testing Strategy.
    - `hq-interior-lobby-lift-floors/tasks.md`: delete tasks 7.1 and 7.2 (leave 7.3 to 7.5 numbered as they are) and remove 7.1 and 7.2 from the Task Dependency Graph. Remove "mode lock" from the Overview phase 2 line, remove the unlock call from task 9.1 and the mode lock calls from task 9.2. Add a Notes line that the explore lock was replaced by `hq-ceo-office-dollhouse-amenity`.
    - Run `validate_spec_format` on each of the three edited files and fix any error.
    - _Requirements: 5.1, 17.3_

  - [ ] 8.2 Create `interior/dollhouseState.ts` (pure)
    - `ModeCtx`, `isDollhouse`, `worldRequestAllowed`, `rideStartAllowed`, `DollEvent` and the reducer `step(ctx, event)` for `worldRequest`, `exploreRequest`, `focus`, `enter`, `exit`, `rideStart`, `rideEnd` and `errorExit`, with the rules and the invariant `ride => interiorActive && mode === "explore"` from the design. With `interiorActive` false it reproduces the original `modeStore` transitions.
    - _Requirements: 5.4, 5.5, 5.7, 5.9, 6.11, 6.13, 6.16_

  - [ ] 8.3 Add the world gate to `explore/mode.ts` and the Dollhouse mirror to `interior/interiorStore.ts`
    - `mode.ts`: add `Deps.worldBlocked?(): boolean`. `set("world")` returns before changing state, calling `onChange` or calling `send` when it is true. `setAvailability("failed")` bypasses the gate. The singleton passes `worldBlocked: () => interiorSession.active && interiorSession.ride`. Provide no `lockExplore`, `isLocked` or `useModeLocked`. The `office.mode` and `office.setMode` shapes do not change.
    - `interiorStore.ts`: add `dollhouse: boolean` and the action `setDollhouse`, expose both on `interiorSession`, and refuse `startRide` while `dollhouse` is true. `mode.ts` imports `interiorSession`, never the reverse.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.8, 5.10, 6.11_

  - [ ] 8.4 Enable the HUD World radio inside the HQ in `explore/Hud.tsx`
    - Set `disabled={ride}` on the World radio, with `ride` from `useInterior()`. Keep the label "World". While Dollhouse_Active, the controls card shows "Drag to orbit", "Scroll to zoom" and "C walk around as you" instead of the pan hint.
    - _Requirements: 5.2, 5.6_

  - [ ]* 8.5 Write property test for the Dollhouse state machine
    - Create `interior/__tests__/dollhouse.state.test.ts`.
    - **Property 10: The Dollhouse state machine keeps its invariants**
    - **Validates: Requirements 5.7, 5.9, 6.11, 6.13, 6.16**

  - [ ]* 8.6 Write property test for the mode store gate
    - Create `explore/__tests__/mode.dollhouse.test.ts` and delete `explore/__tests__/mode.lock.test.ts` if it exists. Use `createModeStore` with injected dependencies.
    - **Property 11: The mode store follows the Ride_Gate model**
    - **Validates: Requirements 5.3, 5.4, 5.5, 5.8, 5.10, 17.3**

- [ ] 9. Cut plane and HQ-only clipping materials
  - [ ] 9.1 Create `interior/cutPlane.ts`
    - Export `CUT_OFF = 1e6`, `CUT_PLANE = new Plane(new Vector3(0, -1, 0), CUT_OFF)` and the pure `cutConstant(dollhouse, level, baseY)` (`baseY + ceilingY(level, 0)` when true, else `CUT_OFF`). Import `three`, not React.
    - _Requirements: 6.2, 6.3, 6.4, 6.5_

  - [ ] 9.2 Give the HQ its own clipping materials in `world/Buildings.tsx`
    - For `lot.style === "hq"` only: build `hqSolidMaterial` and `hqLightMaterial` as copies of the shared `solidMaterial` and `lightMaterial` (same parameters) plus `clippingPlanes = [CUT_PLANE]`, and use them for tower 0. Set `clippingPlanes = [CUT_PLANE]` on the glass material of tower 0. Other lots keep the shared materials. With `CUT_PLANE.constant` at `CUT_OFF` the output is unchanged.
    - _Requirements: 6.2, 6.5, 6.7, 16.3_

  - [ ] 9.3 Disable the cut around reflection probe renders in `world/Buildings.tsx`
    - In `useProbes`, set `CUT_PLANE.constant = CUT_OFF` before each probe render and restore the previous value after it, so a clipped HQ is never baked into other towers' reflections (design finding D13).
    - _Requirements: 6.5, 6.7, 16.3_

  - [ ]* 9.4 Write property test for the cut plane
    - Create `interior/__tests__/cutPlane.test.ts`.
    - **Property 13: The cut plane keeps exactly the geometry at and below the current ceiling**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5**

- [ ] 10. Dollhouse camera and tablet state
  - [ ] 10.1 Create `interior/dollhouseCamera.ts` (pure, tuples only)
    - `DollhouseView`, `DOLLHOUSE` constants (pitch 15 to 70 degrees, max radius 60, margin 1.5, start pitch 40 degrees, start radius factor 2.0, target height 1.5, blend 0.8 s), `minRadius(level)`, `clampDollhouseView(view, level)` (clamps pitch and radius only, leaves yaw alone, maps non-finite values to the start values), `initialView(followYaw, level)`, `dollhousePose(view, level, hq, baseY)` (horizontal radius, camera height `radius * tan(pitch)` above the target, target at `floorY(level) + 1.5`), `smoothstep`, `guardCamera(p, circles, groundAt)` and `wheelFactor(deltaY, deltaMode, ctrlKey)`.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6_

  - [ ] 10.2 Create `interior/dollhouseRig.ts`
    - `DollhouseRig` with `view`, `attach(el)` and `apply(camera, dt, ctx)`: phases `off`, `in`, `on`, `out`; each blend starts from the current camera pose, lasts 0.8 s with smoothstep (0 s with Reduce Motion read via `matchMedia` when a blend starts), and reports `modeStore.setFlying(true)` for its duration. The out blend targets the live `followPose`.
    - Pointer drag (pointer capture, with a window-listener fallback) edits yaw and pitch and a non-passive wheel listener edits the radius, both through `clampDollhouseView`. The rig never calls `armMouseLook` while the Dollhouse is active, calls it once when a blend out finishes, and snaps to the target when `interiorSession.active` turns false. It uses `guardCamera` with `LOTS.slice(1)` as circles, skipping the HQ, and applies no Follow_Camera ray test.
    - _Requirements: 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12_

  - [ ] 10.3 Extend `interior/tabletState.ts` with the Dollhouse
    - Add `dollhouse: boolean` and the events `dollhouseOn` and `dollhouseOff`. `shown = inZone && !dismissed && !ride && !dollhouse`. Neither event changes `dismissed`, and `rideStart` is refused while `dollhouse` is true.
    - _Requirements: 6.10, 6.11, 6.12_

  - [ ]* 10.4 Write property test for `clampDollhouseView`
    - Create `interior/__tests__/dollhouse.clamp.test.ts`.
    - **Property 14: clampDollhouseView keeps the camera in bounds and is idempotent**
    - **Validates: Requirements 7.3, 7.4**

  - [ ]* 10.5 Write property test for the Dollhouse pose
    - Create `interior/__tests__/dollhouse.pose.test.ts`.
    - **Property 15: The Dollhouse pose has the view's radius and pitch and looks at the target**
    - **Validates: Requirements 7.2, 7.5, 7.6**

  - [ ]* 10.6 Write property test for the blend
    - Create `interior/__tests__/dollhouse.blend.test.ts`.
    - **Property 16: The blend is continuous, reaches its target and starts from the current pose**
    - **Validates: Requirements 7.7, 7.8, 7.10**

  - [ ]* 10.7 Write property test for the camera guard
    - Create `interior/__tests__/dollhouse.guard.test.ts`.
    - **Property 17: The camera guard keeps the Dollhouse camera clear of other towers and the ground**
    - **Validates: Requirements 7.3**

  - [ ]* 10.8 Write property test for the tablet reducer
    - Rewrite `interior/__tests__/tablet.state.test.ts` (it replaces First_Spec Property 16; create it if the file does not exist yet).
    - **Property 12: The tablet reducer follows the cabin zone and the Dollhouse**
    - **Validates: Requirements 6.10, 6.11, 6.12**

- [ ] 11. Wire the Dollhouse into the scene
  - [ ] 11.1 Hide the ceiling in the Dollhouse
    - Create `interior/useDollhouse.ts` (a `useSyncExternalStore` hook over the mode and interior stores, returning `isDollhouse(...)`). In `FloorShell.tsx` set `visible = !dollhouse` on the named ceiling plate, so a floor that mounts or remounts during the Dollhouse mounts with the ceiling already hidden.
    - _Requirements: 6.2, 6.4, 6.14_

  - [ ] 11.2 Add the Dollhouse step to `interior/InteriorRuntime.tsx`
    - At the start of the frame callback compute `dollhouse = isDollhouse(...)`. When it changes, update the session, call `interiorStore.setDollhouse(dollhouse)` and dispatch `dollhouseOn` or `dollhouseOff` to the tablet reducer (the tablet hides within 200 ms and returns when the Dollhouse ends if it was not dismissed). Set `CUT_PLANE.constant = cutConstant(dollhouse, level, HQ.baseY)` in the same frame.
    - While `dollhouse`, skip the threshold crossing and do not advance `prev`. Keep the shadow freeze, the detail cull and the Interior_Agents running. The error boundary also sets the mode to `"explore"` when it is `"world"` and places the player at the outdoor spawn point.
    - _Requirements: 5.9, 6.1, 6.2, 6.3, 6.4, 6.6, 6.9, 6.10, 6.12, 6.13_

  - [ ] 11.3 Hook `explore/Explorer.tsx` to the Dollhouse rig
    - Export `followPose` and write it whenever the follow camera is computed. Wrap the frame callback so `dollhouseRig.apply(camera, rawDt, { level, follow: followPose })` runs at its end (no second `useFrame`, design finding D12). The mode subscription starts no outdoor flight while `interiorSession.active`. `onFocus` keeps its world branch, so `FOCUS_EVENT` returns the Dollhouse to explore. The player gets `NO_INPUT` while the mode is not `"explore"`, and mouse look stays inactive in the Dollhouse.
    - _Requirements: 5.7, 6.8, 7.1, 7.9, 7.11, 7.12_

  - [ ] 11.4 Update `OfficeScene.tsx` for clipping and orbit controls
    - In the Canvas `onCreated` set `gl.localClippingEnabled = true`. Change the orbit condition to `availability !== "ready" || (mode === "world" && !flying && !dollhouse)` and pass `enabled={orbit && !dollhouse}` to `OrbitControls`.
    - _Requirements: 6.5, 7.1_

  - [ ]* 11.5 Write unit test for `FOCUS_EVENT` in the Dollhouse
    - Create `explore/__tests__/focus.dollhouse.test.ts` with a fake store.
    - The `Explorer` focus handler sets the mode to `"explore"` while the mode is `"world"` and the interior is active.
    - _Requirements: 5.7_

- [ ] 12. Checkpoint - Dollhouse
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. Halloween dressing layer
  - [ ] 13.1 Create `interior/dressing.ts` (pure)
    - `DressingProp`, `PUMPKIN_TOP_OFFSET`, `octagonVertices(plate, shrink?)` and `selectDressing(layout, theme)`. For `default` it returns `[]`. For `halloween` it returns one pumpkin per placement of type `desk`, `executiveDesk` or `receptionDesk` (position plus the type's local offset turned by `rot` quarter turns with an integer table, at `y = placement.height`) and one cobweb per plate octagon vertex at `y = clearHeight(level)` with `yaw = atan2(-x, -z)`.
    - No random source, no mutation of the layout, no React or Three.js imports.
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

  - [ ] 13.2 Create `interior/DressingLayer.tsx`
    - Two instanced meshes (`pumpkin` at most 64 triangles, `cobweb` at most 16 triangles) from `selectDressing(layout, theme)`, with module-level geometries and one vertex-coloured `MeshStandardMaterial` per theme from `paletteFor(theme)` roles `pumpkin`, `pumpkinStem` and `cobweb`. Dispose the instance buffers on unmount. Add no `walkable.blockers` and take no part in the camera ray test.
    - _Requirements: 14.5, 14.6, 14.7, 14.8, 14.9_

  - [ ] 13.3 Mount the Dressing_Layer in `interior/Interior.tsx`
    - Mount `DressingLayer` in `FloorInterior` for every floor with the current theme. A Theme change remounts the floor through `floorKey` and keeps the player position, level, mode and tablet state, which live in stores. When the interior is not active, the new theme applies at the next floor mount and nothing is mounted for the change.
    - _Requirements: 15.1, 15.2, 15.5, 15.6_

  - [ ] 13.4 Make `interior/InteriorFill.tsx` theme-aware
    - Read `useTheme()`. Use the colour `paletteFor(theme).fill` and the intensity target 0.8 for `default` and 0.5 for `halloween`. The light stays mounted for every theme so the light count never changes.
    - _Requirements: 13.8, 13.9_

  - [ ]* 13.5 Extend the scan test to the new files
    - Edit `interior/__tests__/scan.test.ts` (create it if the First_Spec task 17.4 has not landed). Cover the new interior files, `WallScreen.tsx`, `DressingLayer.tsx` and `tablet.css`: no `#hex`, `rgb(`, `rgba(` or `hsl(` literal, no `shared/brand.ts` import outside `palette.ts`, no `react`, `three`, `@react-three/*` or `window` import in the pure modules (`specialFloors`, `specialLayout`, `dollhouseState`, `dollhouseCamera`, `screenRows`, `themes`, `amenity`, `dressing`, `panelPosts`, `floorKey`), no `lockExplore`, `isLocked` or `useModeLocked` in `mode.ts`, and no `shared/bridge` import in new files except `mode.ts` and `Hud.tsx`.
    - _Requirements: 8.10, 12.11, 13.4, 13.7, 16.1, 16.2, 17.1, 17.5_

  - [ ]* 13.6 Write property test for the Dressing selector
    - Create `interior/__tests__/dressing.select.test.ts`.
    - **Property 22: The Dressing selector is deterministic and follows the layout**
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.8**

  - [ ]* 13.7 Write property test for triangle budgets
    - Create `interior/__tests__/budget.triangles.test.ts`.
    - **Property 23: Triangle budgets hold for every floor and theme**
    - **Validates: Requirements 8.8, 8.9, 14.6**

  - [ ]* 13.8 Write property test for remounts and theme caches
    - Create `interior/__tests__/floorKey.remount.test.ts`.
    - **Property 24: Floors remount only when they must, and theme caches stay bounded**
    - **Validates: Requirements 6.14, 15.2, 15.3, 15.4**

- [ ] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Then run `cd web && pnpm typecheck` and `make web-build`, and confirm the Dev_Panel strings are absent from `web/dist` (Requirement 16.7).

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Core implementation tasks are never optional.
- Each task references specific requirement criteria. Property tests validate the 26 correctness properties of the design. Each property has its own test file.
- Properties 7, 8, 9 and 12 replace First_Spec Properties 17, 18, 14 and 16 and reuse those test file names (`tablet.entries.test.ts`, `tablet.keys.test.ts`, `ride.timeline.test.ts`, `tablet.state.test.ts`). Property 11 replaces First_Spec Property 20 in a new file, and `mode.lock.test.ts` is deleted. Properties 3 and 4 also cover levels 26 and 27 for the First_Spec properties on the fixed shell, walkability and ray casting (First_Spec Properties 3, 9 and 12).
- **Prerequisite on the First_Spec.** Most of the First_Spec is not implemented yet. Files that exist today are `types.ts`, `geom.ts`, `dimensions.ts`, `shell.ts`, `palette.ts`, `interiorWalkable.ts`, `interiorRay.ts`, `entrance.ts` and `seed.ts`. Where a task here says "extend" a First_Spec module that does not exist yet (`ride.ts`, `tabletEntries.ts`, `tabletKeys.ts`, `tabletState.ts`, `floorLabel.ts`, `interiorStore.ts`, `InteriorRuntime.tsx`, `Interior.tsx`, `FloorShell.tsx`, `FurnitureKit.tsx`, `furnitureKit.ts`, `Tablet.tsx`, `DevPanel.tsx`, `roster.ts`, `deskStore.ts`), implement the module directly in its extended form, as the design describes it, or run the task after the matching First_Spec task.
- **Design decisions not yet confirmed.** The defaults recommended by the design are used:
  1. Cut height at the ceiling underside of the current floor.
  2. Amenity_Floor on row 26, with row 25 vacant.
  3. The opaque glass hides a floor strip behind the near wall in the Dollhouse (4.2 m at 40 degrees). No cutaway.
  4. Dollhouse lighting is the hemisphere light plus the fill light (0.8 default, 0.5 halloween). No boost.
  5. The city detail cull stays at 110 m in the Dollhouse.
  6. The HUD World radio keeps its label. The controls card shows orbit, zoom and "C walk around as you" in the Dollhouse.
  7. The four additive edits to `types.ts`, `geom.ts`, `dimensions.ts` and `palette.ts` are made in place (tasks 1.2 to 1.4 and 2.2).
  8. Pumpkin orange is `pink.lerp(yellow, 0.62)` and cobweb is scaled white. No new brand token.
  9. The two special layouts use the design's coordinates and assumed footprints. `validateSpecialLayout` reports any clash when the First_Spec kit lands.
  10. The Dressing_Layer budget of 900 triangles holds up to 12 desks.
  11. Dollhouse radius is the horizontal distance from the HQ axis.
  12. Stored settings are raw strings (`"on"`, `"off"`, `"default"`, `"halloween"`).
  13. The mutable session mirror stays in `interiorStore.ts`. `mode.ts` imports it and it never imports `mode.ts`.
  14. The ceiling and upper tiers vanish in the same frame as the world request. The cut is not animated.
- **Differences between the requirements and the code, already resolved in the design.** `HQ_GRID.spandrel` is the fraction 0.12, so the floor surface adds `HQ_GRID.slab` (0.4857 m). The CEO_Office row start is 160.7953 m, not 160.81 m. Levels 26 and 27 are labels on rows 26 and 38, not contiguous rows, so `floorY` and `ceilingY` go through `rowStart`.
- **Not covered by automated tests, checked by hand** in `make web-dev`, then in the app with `make run` (Requirement 17.6):
  - The Dollhouse from the Lobby, an Office_Floor, the Amenity_Floor and the CEO_Office. The ceiling and the upper tiers hide, the cut edge is clean at the top of the current floor's glass, and everything returns in the next frame when `C` is pressed again.
  - 20 Dollhouse switches and 20 Theme changes, comparing `window.__interior.counts()` after the first switch and after the twentieth. Geometries, textures, programs and scene materials must not grow.
  - Dollhouse camera drag, scroll and pinch stay in bounds, the camera never enters another tower, the blend has no jump, interrupting a blend with `C` is smooth, and Reduce Motion gives an instant switch.
  - The Wall_Screen updates when the Dev_Panel changes an agent status or adds and removes agents, and shows "+N more" above 24 agents.
  - `?theme=halloween` in a plain browser, with and without stored settings.
  - The visual limits accepted in the design: interior lit only by the hemisphere and fill lights, the near wall hiding a strip of floor at low pitch, fins cut open at the top, and the horizon ring where the city detail cull ends.
  - Frame rate (at least 30 fps average and never below 20 fps in any second) for the CEO_Office with the Wall_Screen, the Amenity_Floor, and the Dollhouse over a furnished Office_Floor, each with the halloween theme on.
  - A World request during a Ride: the HUD World radio is disabled, `C` does nothing and no `office.mode` message is sent (watch the browser console).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "8.1"] },
    { "id": 1, "tasks": ["1.4", "1.7", "1.8", "2.2", "2.4", "3.1", "3.3", "5.4", "6.1", "6.2", "8.2"] },
    { "id": 2, "tasks": ["1.5", "1.6", "1.9", "2.3", "2.6", "3.2", "3.4", "5.1", "5.3", "5.5", "5.10", "6.4", "6.8", "6.9", "6.10", "8.5", "9.1", "10.1", "10.3"] },
    { "id": 3, "tasks": ["2.5", "5.2", "5.9", "6.3", "6.7", "6.11", "9.2", "9.4", "10.4", "10.5", "10.7", "10.8"] },
    { "id": 4, "tasks": ["5.6", "5.7", "5.8", "5.11", "5.12", "6.5", "6.6", "8.3", "9.3", "13.1"] },
    { "id": 5, "tasks": ["6.12", "8.4", "8.6", "10.2", "11.1", "11.2", "13.2", "13.4", "13.6"] },
    { "id": 6, "tasks": ["10.6", "11.3", "13.3", "13.7", "13.8"] },
    { "id": 7, "tasks": ["11.4", "11.5", "13.5"] }
  ]
}
```
