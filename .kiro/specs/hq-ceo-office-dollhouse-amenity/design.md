# Design Document

## Overview

This feature adds two fixed floors in the upper tiers of the HQ (an optional Amenity_Floor at level 26 and the CEO_Office at level 27), a Dollhouse view that replaces the First_Spec explore lock, a web-only Theme store, and a Halloween interior. All code is TypeScript under `web/src/office/`, mostly in `interior/`. No Swift, backend route, `/ws` message or Bridge message type is added.

The design follows the style of the First_Spec design (`hq-interior-lobby-lift-floors`): logic that needs testing sits in pure modules with no React, Three.js or DOM imports, and thin React Three Fiber components render the results.

**State of the First_Spec.** It is being implemented while this design is written. These files already exist: `world/hqGrid.ts`, `interior/dimensions.ts`, `interior/types.ts`, `interior/geom.ts`, `interior/palette.ts`, and the vitest tooling. Everything else in the First_Spec is still design only (`layout.ts`, `lobby.ts`, `interiorStore.ts`, `InteriorRuntime.tsx`, `Tablet.tsx`, `ride.ts`, the explore hooks, and so on). This design therefore extends the First_Spec design where code does not exist yet, and lists the small edits needed to First_Spec files that already exist (D10 below).

The five parts, in build order:

1. **Plates and special slabs.** `specialFloors.ts` holds the three plate shells, the slab rows of levels 26 (row 24, on Plate_0) and 27 (row 38), and `plateFor`. `floorY`, `ceilingY`, the wall octagon test and the camera ray test take the plate of the level.
2. **State machine and Dollhouse.** A pure state machine replaces `lockExplore`. A clipping plane on the HQ materials hides everything above the current floor. The existing explore flight goes out to the scene's `OrbitControls`, which take the Dollhouse limits (`interior/dollhouse.ts`).
3. **Special layouts and kit.** `specialLayout(level)` returns two hand-authored layouts. Four furniture types (`executiveDesk`, `wallScreen`, `coffeeTable`, `diningTable`) and a Wall_Screen are added.
4. **Tablet and ride.** Two entries and two Floor_Keys are added. The ride counter steps once per entry.
5. (Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.) **Themes.** A theme store, one palette per theme, and an instanced Dressing_Layer.

## Findings in the code

These come from reading `world/city.ts`, `world/Buildings.tsx`, `world/towerKit.ts`, `world/glass.ts`, `explore/mode.ts`, `explore/Hud.tsx`, `explore/Explorer.tsx`, `explore/followCamera.ts`, `explore/input.ts`, `explore/constants.ts`, `OfficeScene.tsx`, the existing `interior/*` files, and the First_Spec design and tasks. The numbers marked "computed" come from replaying `mulberry32(31337)` in Node.

### Values the requirements asked the design to confirm

| Value | Requirement says | Code says | Result |
| --- | --- | --- | --- |
| Tier boundaries | 110.2, 159.6, 190 m | `tiersFor` hq: `y1 = H * 0.58`, `H * 0.84`, `H` with `H = 190`. In floating point `0.58 * 190 = 110.19999999999999`. | Confirmed. Comparisons use a 1e-6 tolerance. |
| Plate widths | 34, 27.2, 20.4 m | `chamfer(w, d, 7)`, `chamfer(w * 0.8, d * 0.8, 5.5)`, `chamfer(w * 0.6, d * 0.6, 4)` with `w = d = 34` | Confirmed. |
| Plate radii | 19.72, 15.83, 11.94 m | `hypot(half, half - chamfer)`: 19.7231, 15.8294, 11.9365 | Confirmed. |
| Crown height | 5 m | `buildCrown`: `lot.style === "hq" ? 5 : ...` | Confirmed. |
| `floorH` | 4.0472 m | computed 4.047245 (`3.7 + r() * 0.5`, the first draw for the HQ) | Confirmed. |
| Spandrel | 0.4857 m | The second draw is 0.2072, which is below 0.3, so the **fraction** is 0.12. The band is `0.12 * floorH = 0.485669 m`. `HQ_GRID.spandrel` is the fraction; the metres are `HQ_GRID.slab`. | See D1. |
| Slab row 26 | 112.23 m | `7 + 26 * floorH = 112.2284` | Confirmed. |
| Slab row 38 | 160.81 m | `7 + 38 * floorH = 160.7953` | **Differs by 0.015 m.** See D2. |
| Clear height | 3.56 m | `floorH - slab = 3.56158` | Confirmed. |
| HQ glass renders front faces only | First_Spec F7 | `glassMaterial` is a plain `MeshStandardMaterial` with no `side` and no transparency | Confirmed, with a consequence for the Dollhouse (D4). |

### Discrepancies and consequences

| # | Requirement or First_Spec says | Code says | Effect on the design |
| --- | --- | --- | --- |
| D1 | Interfaces list and Requirement 1.4 call `spandrel` "0.4857 m" and add `spandrel` to the row start | `HQ_GRID.spandrel` is the fraction 0.12. The metre value is `HQ_GRID.slab`. | Requirement 1.4 must read "plus `HQ_GRID.slab`". Floor surface = row start + `HQ_GRID.slab`. |
| D2 | Row 38 starts at 160.81 m | 160.7953 m (floorH 4.047245) | The design uses the computed value. All requirement checks (floor at or above 159.6, ceiling at or below 185) still hold. |
| D3 | First_Spec `floorY(level)` and `ceilingY(level)` put level `n` on row `n - 1` | Levels 26 and 27 are labels, not contiguous rows: level 26 is row 26 (row 25 stays vacant) and level 27 is row 38 (rows 27 to 37 stay vacant). Under the First_Spec formula level 26 would be row 25, whose ceiling (112.23 m) lies above the 110.2 m tier line. | `floorY` and `ceilingY` in `dimensions.ts` delegate to `specialFloors.rowStart(level)`. Levels 1 to 25 give the same numbers as today. |
| D4 | The Dollhouse looks at the floor "from outside the glass" | The glass is opaque: interior mapping draws fake offices, there is no transparency. Far walls are invisible from outside (front faces only). Near walls hide the strip of floor behind them. With the camera at pitch `p`, the hidden strip is `3.56 / tan(p)` deep: 4.2 m at the default 40°, 13 m at the 15° minimum. | The real interior is seen only over the cut top of the near wall. Accepted (decision 3). A near-wall cutaway is possible later and is not designed here. |
| D5 | One Cut_Plane hides "everything above" | `buildTower` merges all tiers, terraces, fins, crown, roof plant and spire into **one** `solid` mesh and one `lights` mesh per lot. All lots share one `solidMaterial` and one `lightMaterial`. The glass material is already one instance per tower. | One clipping plane on three HQ-only material instances clips everything above the cut. The HQ needs its own copies of `solidMaterial` and `lightMaterial`. Other lots are untouched. |
| D6 | World requests are accepted inside the HQ | `modeStore.set` has no lock today, so there is nothing to remove. But `Explorer` starts an "out" flight on every world request, returns early in world mode (the orbit controls own the camera), and `IslandWorld` enables `OrbitControls` whenever `mode === "world" && !flying`. | `Explorer` skips the outdoor flight while the interior is active. `IslandWorld` adds `&& !dollhouse` to the orbit condition. |
| D7 | The HUD World radio is "disabled during a Ride" | `ModeSwitch` has no `disabled` on the World radio today. The controls card shows "Right-drag to pan" in world view. | `Hud.tsx` gets `disabled={ride}` on the World radio. The pan hint does not apply to the Dollhouse (decision 6). |
| D8 | `pushOutOfTowers` keeps the orbit camera out of towers | It includes the HQ (`radius + 3 = 29.5 m`). The Dollhouse camera must be 21.2 m or less from the HQ axis on Plate_0 (19.72 + 1.5). | The Dollhouse camera uses its own guard that skips the HQ and also keeps the camera above the ground. |
| D9 | `FOCUS_EVENT` returns to explore (Requirement 5.7) | `Explorer`'s `onFocus` already does `modeStore.set("explore")` when the mode is `"world"`. | No new code. The First_Spec edit "onFocus resets to the interior rig while active" must keep the world branch. A test covers it. |
| D10 | Plates and special zones fit the First_Spec types | `types.ts`: `CellId` is the eight grid cells and `FloorLayout.zones` is typed for them. `geom.ts`: `insideOctagon` is hard-coded to Plate_0. `dimensions.ts`: `floorY` and `ceilingY` use row `n - 1`. | Four small edits to existing files (see Components). They are additive and keep Plate_0 behaviour. |
| D11 | `renderer.info.memory` is the resource counter (First_Spec task 17.1) | It counts geometries and textures only. Materials are not counted. Requirements 6.15 and 15.4 name materials. | `window.__interior.counts()` also traverses the scene and counts distinct materials and geometries. |
| D12 | The Dollhouse camera runs after the follow camera | `Explorer` renders inside `<Suspense>` and registers its `useFrame` when its assets have loaded, which can be after any sibling. A positive `useFrame` priority turns off R3F's automatic render. | The Dollhouse rig is a plain object called at the end of `Explorer`'s own frame callback. There is no second `useFrame` for the camera. |
| D13 | Reflection probes see the HQ | `useProbes` re-renders each tower's cube map at frames 15, 120 and 420 onward. A probe rendered while the cut is active would bake a clipped HQ into other towers' reflections. | `useProbes` sets the cut to "off" around each probe render and restores it (two lines in `Buildings.tsx`, inside the Upper_Geometry hook scope of Requirement 16.3). |
| D14 | Pumpkins and cobwebs use Brand_Tokens only | There is no orange or grey brand token. | Orange is `pink.lerp(yellow, 0.62)`. Cobweb is `white` scaled down. Confirm the look (decision 8). |
| D15 | Dressing_Layer is at most 900 triangles | 12 desks x 64 + 8 cobwebs x 16 = 896 | The budget holds with 4 triangles to spare. If the First_Spec capacity ever exceeds 12 desks, the budget breaks. |
| D16 | The Wall_Screen "SHALL NOT redraw every frame" | Palette colours are `Color` objects. Canvas 2D needs CSS strings. | `Color.getStyle()` produces them at runtime, so no colour literal appears in source. |
| D17 | The Big_Window has no mullion | The exterior curtain wall draws mullion lines in the glass shader and cannot be turned off per span. | "No interior mullion" means no shell post and no sill in the interior. The exterior lines remain visible from outside and from the Dollhouse. |
| D18 | The native app follows the mode | `OfficeView.handle` only mirrors `office.mode` into `app.officeMode`. A world request that is ignored during a Ride sends nothing, so the native value stays at the old mode. | No native change. The mirror is correct again as soon as the next mode change is sent. |
| D19 | Ride counter steps once per level (First_Spec 7.4) | With levels 26 and 27 and an optional Amenity entry, levels are not contiguous. | `ride.ts` works on a **path** (list of entry levels) instead of `(from, to)`. For contiguous entries the result equals the First_Spec behaviour. |

## Resolved values

| Item | Value | Reason |
| --- | --- | --- |
| Plate_0 | half 17, diagonal limit 27, chamfer 7, radius 19.7231, covers 0 to 110.2 m | `chamfer(34, 34, 7)`. |
| Plate_1 | half 13.6, diagonal limit 21.7, chamfer 5.5, radius 15.8294, covers 110.2 to 159.6 m | `chamfer(27.2, 27.2, 5.5)`. |
| Plate_2 | half 10.2, diagonal limit 16.4, chamfer 4.0, radius 11.9365, covers 159.6 to 190 m | `chamfer(20.4, 20.4, 4)`. |
| Octagon identities | `diag = 2 * half - chamfer`, `radius = hypot(half, half - chamfer)` | Same chamfer function for all three plates. |
| Amenity_Floor (level 26) | row 24 (storey 25, Plate_0), row start 104.1339, floor 104.6195, ceiling 108.1811 m above `baseY` | The Game Room is drawn in the office plate's top storey (`slabRow` in `specialFloors.ts`). |
| CEO_Office (level 27) | row 38, row start 160.7953, floor 161.2810, ceiling 164.8425 m above `baseY` | Lowest row start at or above 159.6. Ceiling is 20.2 m under the 185 m limit. |
| `rowStart(level)` | levels 1 to 25: `7 + (level - 1) * floorH`; level 26: `7 + 24 * floorH`; level 27: `7 + 38 * floorH` | See D3. |
| Cut_Plane height | `ceilingY(level)`: lobby 7.0, level `n` at `7 + n * floorH`, level 26 at 116.2756, level 27 at 164.8425 | The ceiling underside is the bottom of the next row's spandrel band, so the cut leaves a clean top edge on the glass. |
| Plane representation | `Plane(normal (0, -1, 0), constant c)` keeps `y <= c`. Active: `c = baseY + ceilingY`. Off: `c = 1e6`. | Three.js clips points with negative signed distance. The plane stays on the three HQ materials at all times, so toggling never recompiles a shader. |
| `LIFT_AISLE` | `x in [-1.5, 1.5]`, `z in [4.5, 9.5]` | 3 m wide, in front of the Lift_Lobby, inside Plate_2's wall line (10.1 m). The First_Spec design names the 3 m aisle but defines no rectangle. |
| Special wall inset and margins | `WALL_INSET` 0.1, `BODY_MARGIN` 0.4, reachability growth 0.42 (as First_Spec Property 7) | Unchanged. |
| Dollhouse_Bounds | `OrbitControls` distance 12 m to 85 m, polar angle 8° to 72°, target within 4 m of `dollhouseCenter` | `DOLLHOUSE` in `interior/dollhouse.ts`, applied in `OfficeScene.tsx`. |
| Dollhouse start view | yaw of the follow camera, pitch 54°, distance 44 m | `DOLLHOUSE.pitch`, `DOLLHOUSE.dist`; the fly-out in `explore/Explorer.tsx`. |
| Dollhouse orbit target | the floor centre at `floorY(level) + 0.8` (`dollhouseCenter`) | Requirement 7.2 and glossary. |
| (Not built: `OrbitControls` distance is spherical.) Radius meaning | **Horizontal** distance from the axis. Camera height above the target is `radius * tan(pitch)`. | Keeps the "stay outside the glass" bound independent of pitch. At 60 m and 70° the camera is 165 m above the target (decision 11). |
| (Not built: `OrbitControls` handles drag and zoom.) Drag and zoom | drag: 0.005 rad per px for yaw and pitch (drag down raises the camera). Wheel: `radius *= exp(deltaY * 0.0015)`, line mode times 16, pinch (`ctrlKey`) times 4. | Same feel as the existing orbit controls. |
| Dollhouse_Blend | the explore flight, 1.0 s to 2.0 s by distance (`FLIGHT.minTime`, `FLIGHT.maxTime`); no Reduce Motion case | Requirement 7.7. |
| (Not built.) Camera guard | push out of every lot circle except the HQ (`radius + 3`) while below `baseY + height + 10`; keep `y >= max(groundHeight, 0) + 1.6` | Reuses the rules of `pushOutOfTowers` and `CameraBounds`. |
| Special furniture sizes | `executiveDesk` 2.96 x 2.29 x 0.78, `wallScreen` 3.8 x 0.12 x 3.0, `coffeeTable` 1.2 x 0.6 x 0.45, `diningTable` 1.6 x 0.9 x 0.75; no `gameTable` or `arcadeCabinet` | `FURNITURE_SIZE` in `interior/furniture.ts`; triangle budgets per type in `FURNITURE_TRIANGLES` (for example 1550, 750, 1900, 1150). |
| Footprints assumed for First_Spec types | chair 0.55 x 0.55, desk 1.6 x 0.8, sofa 2.0 x 0.9, kitchen counter 2.0 x 0.7, meeting table 2.4 x 1.0, plant 0.5 x 0.5 | The First_Spec kit is not written yet. `validateSpecialLayout` re-checks the layouts against the real sizes when it lands. |
| (Removed: the wall screen draws the agents dashboard, see `ceo-office-pass`.) Wall_Screen canvas | 2048 x 1024, two columns of 12 rows, 72 px rows, "+N more" line below the grid | `Screen_Capacity` 24. |
| Fill light | colour `Palette.fill`, ambient 0.24 and key light 0.7 (`interior/InteriorFill.tsx`) | Requirement 13.8. |
| Storage keys | `polly.interior.amenity.v1` (`"on"` or `"off"`), a raw string; the theme key was removed with the themes | Plain strings are easy to edit by hand. |
| Amenity key and CEO key | `KeyF` and `KeyP`, matched by `KeyboardEvent.code` | Requirement 3, decided there. |

## Architecture

### Plates, rows and heights

All interior code works in HQ-local metres, as in the First_Spec (origin at the tower centre, +z toward the plaza). Heights are above `baseY = LOTS[0].baseY`.

```mermaid
flowchart TB
  subgraph tower[HQ glass, one shell per tier]
    P2[Plate_2 20.4 m, 159.6 to 190 m<br/>CEO_Office, level 27, row 38]
    P1[Plate_1 27.2 m, 110.2 to 159.6 m<br/>no interior floor]
    P0[Plate_0 34 m, 0 to 110.2 m<br/>Lobby, levels 1 to 25, rows 0 to 24<br/>Amenity_Floor, level 26, drawn on row 24]
  end
  P0 --> P1 --> P2
```

| Level | Plate | Row | Floor surface (m above `baseY`) | Ceiling underside (m) |
| --- | --- | --- | --- | --- |
| 0 (Lobby) | 0 | none | 0.02 | 7.0 |
| 1 to 25 | 0 | `level - 1` | `7 + (level - 1) * floorH + slab` | `7 + level * floorH` |
| 26 (Amenity, the Game Room) | 0 | 24 | 104.6195 | 108.1811 |
| 27 (CEO) | 2 | 38 | 161.2810 | 164.8425 |

The Core, the cabin, the Lift_Lobby, the Lift_Cabin_Zone and the ride stand point are the same HQ-local rectangles on every level (Requirement 1.7). Plate_2 is the tightest fit. Its wall line is at 10.1 m, so a ring 5.6 m wide remains around the 9 m Core, and the Core corner `(4.5, 4.5)` has `|x| + |z| = 9`, well inside the 16.26 m diagonal limit.

### Dollhouse state machine

The state is the triple `(mode, interiorActive, ride)`. The Dollhouse is a derived state, not a stored one: `isDollhouse = interiorActive && mode === "world"`. A Ride can only exist while the mode is `"explore"`.

```mermaid
stateDiagram-v2
  [*] --> OutdoorExplore
  OutdoorExplore --> OutdoorWorld: world request
  OutdoorWorld --> OutdoorExplore: explore request or focus
  OutdoorExplore --> IndoorExplore: cross threshold in
  IndoorExplore --> OutdoorExplore: cross threshold out at level 0
  IndoorExplore --> Dollhouse: world request
  Dollhouse --> IndoorExplore: explore request or focus
  IndoorExplore --> Ride: ride start
  Ride --> IndoorExplore: ride end
  Dollhouse --> OutdoorExplore: interior error
  Ride --> OutdoorExplore: interior error
```

Rules, written as the reducer `step(state, event)` in `dollhouseState.ts`:

| Event | Effect |
| --- | --- |
| `worldRequest` | If `interiorActive && ride`, ignored (Ride_Gate). Otherwise `mode = "world"`. |
| `exploreRequest`, `focus` | `mode = "explore"`. |
| `enter` | Only when `mode === "explore"` and not `interiorActive`: `interiorActive = true`. |
| `exit` | Only when `interiorActive`, not Dollhouse and no ride: `interiorActive = false`. |
| `rideStart` | Only when `interiorActive`, `mode === "explore"` and no ride: `ride = true`. |
| `rideEnd` | `ride = false`. |
| `errorExit` | `interiorActive = false`, `ride = false`, `mode = "explore"`. |

Invariant: `ride` implies `interiorActive` and `mode === "explore"`. Outdoors (`interiorActive` false) the reducer reproduces the current `modeStore` exactly, so the outdoor behaviour of `character-explore-and-ui-revamp` is unchanged (Requirement 5.8).

`mode.ts` keeps its own mode value. It gains one dependency, `worldBlocked(): boolean`, which the singleton wires to `interiorSession.active && interiorSession.ride`. `set("world")` returns before changing anything, calling `onChange` or calling `send` when `worldBlocked()` is true. `setAvailability("failed")` bypasses the gate (the page must fall back to the world view). Nothing is removed, because `lockExplore` was never written. `mode.ts` imports `interiorSession` from `interior/interiorStore.ts`. `interiorStore.ts` must not import `mode.ts`, so `interiorStore` learns about the Dollhouse through a `setDollhouse(boolean)` call from `InteriorRuntime`.

### Per-frame flow

`InteriorRuntime` (First_Spec) gains a Dollhouse step at the start of its frame callback:

1. `dollhouse = isDollhouse(modeStore.get(), interiorSession.active)`. If it differs from `interiorSession.dollhouse`: store it, call `interiorStore.setDollhouse(dollhouse)` (hides the tablet, Requirement 6.10). The First_Spec shadow freeze stays as it is.
2. `CUT_PLANE.constant = dollhouse ? HQ.baseY + ceilingY(level) : CUT_OFF`. This runs in a normal `useFrame`, so it takes effect in the same frame as the state change (Requirements 6.2 and 6.4).
3. If `dollhouse`, skip the threshold crossing and **do not advance `prev`**. When the Dollhouse ends, the next evaluation compares the position from before the Dollhouse with the current one. If the player slid across the threshold while stopping, the segment test still returns the right `"exit"`.
4. The rest of the First_Spec flow runs as before (cabin zone, ride, cull).

`Explorer.tsx`'s frame callback keeps its body and gains a wrapper:

```ts
useFrame((state, rawDt) => {
  followPose.valid = false;
  step(state, rawDt);                         // the existing body, unchanged except for followPose writes
  dollhouseRig.apply(camera, rawDt, { level, follow: followPose });
});
```

`step` writes `followPose` (pivot, yaw, pitch, distance) whenever it computes the follow camera, which is whenever the mode is `"explore"`. In the Dollhouse the player gets `NO_INPUT` (existing behaviour for `mode !== "explore"`), so the player stands still (Requirement 6.8).

### Camera rig and blend

*(Not built: there is no `DollhouseRig`, `dollhouseRig.ts` or `dollhouseCamera.ts`. `explore/Explorer.tsx` flies out with its existing flight to `DOLLHOUSE.dist` and `DOLLHOUSE.pitch`, looking at `dollhouseCenter`, and hands the camera to the scene's `OrbitControls`, which take the Dollhouse limits in `OfficeScene.tsx`. The text below is the plan.)*

```mermaid
sequenceDiagram
  participant U as User
  participant M as modeStore
  participant R as InteriorRuntime
  participant E as Explorer step
  participant D as DollhouseRig
  U->>M: C or World radio
  M-->>R: mode "world", interior active
  R->>R: dollhouse true, cut plane on, ceiling hidden
  E->>E: no outdoor flight (interior active), no camera write
  D->>D: capture camera pose, start blend in (0.8 s)
  D->>M: setFlying(true)
  loop each frame during blend
    D->>D: camera = blend(from, dollhouse pose, smoothstep k)
  end
  D->>M: setFlying(false)
  U->>M: C again
  M-->>R: mode "explore"
  R->>R: dollhouse false, cut plane off, ceiling shown
  E->>E: step computes the follow pose into followPose
  D->>D: capture camera pose, blend out toward followPose
```

`DollhouseRig` (`interior/dollhouseRig.ts`) holds `view: DollhouseView`, a phase (`off`, `in`, `on`, `out`) and the blend record `{ t, duration, fromPivot, fromRig, fromLook }`.

- **Enter.** When `dollhouse` becomes true: `view = initialView(followYaw, level)`; capture `fromLook` = what the camera looks at now (the follow pivot) and `fromRig = rigFrom(fromLook, camera.position)`. This starts every blend from the **current** camera pose, so interrupting a blend never jumps (Requirement 7.8).
- **Blend.** Per frame `k = smoothstep(t / duration)`. The pivot is `lerp(fromPivot, toPivot, k)`, the rig is `mixRig(fromRig, toRig, k)` (shortest way round in yaw, logarithmic in distance, both from `followCamera.ts`), and the camera looks at `lerp(fromLook, toPivot, k)`. At `k = 0` this equals the captured pose and at `k = 1` it equals the target pose exactly. The target is live: the Dollhouse pose (so a drag during the blend still works) or `followPose` (for the blend out).
- **On.** The camera is the pose of `view` every frame.
- **Reduce Motion.** `matchMedia("(prefers-reduced-motion: reduce)")` is read when a blend starts. If it matches, `duration = 0`.
- **Flying.** `modeStore.setFlying(true)` at the start of a blend and `false` at the end (Requirement 7.9). The HUD already treats `flying` as "camera is busy".
- **Mouse look.** The Dollhouse never calls `armMouseLook`. After a blend out finishes, the rig calls `armMouseLook()` once, as `Explorer` does at the end of a fly-in.
- **Interior error.** If `interiorSession.active` turns false during a blend (error exit), the rig snaps to the target and clears `flying`.
- **Failure to find a follow pose.** If `followPose.valid` is false at the start of a blend out (for example `Explorer` is unmounted), the rig finishes at once.

Input is attached to `gl.domElement` while the rig is mounted: a pointer drag (pointer capture, primary button) edits yaw and pitch, and a non-passive `wheel` listener edits the radius and calls `preventDefault`. Both write `view` through `clampDollhouseView(view, level)`. The existing `attachMouseLook` is inactive in `"world"` mode, so the two never fight. `IslandWorld` passes `enabled={orbit && !dollhouse}` to `OrbitControls`.

The Dollhouse pose is computed by the pure `dollhousePose(view, level, hq, baseY)`: target `(hq.x, floorY(level) + 1.5, hq.z)`, camera `target - (sin(yaw) * R, -R * tan(pitch), cos(yaw) * R)`. This is the same yaw convention as `Rig` in `followCamera.ts` (forward is `(sin yaw, cos yaw)`, the camera sits behind it), so the start view keeps the follow camera's heading.

### Cut plane

```ts
// interior/cutPlane.ts  (imports three, no React)
export const CUT_OFF = 1e6;
export const CUT_PLANE = new Plane(new Vector3(0, -1, 0), CUT_OFF);
```

`Buildings.tsx` changes, for `lot.style === "hq"` only:

1. The glass material of tower 0 gets `clippingPlanes = [CUT_PLANE]`.
2. Tower 0 uses its own `hqSolidMaterial` and `hqLightMaterial`, built with the same parameters as the shared ones plus `clippingPlanes = [CUT_PLANE]`. Other lots keep the shared materials.
3. `useProbes` sets `CUT_PLANE.constant = CUT_OFF` before each probe render and restores the previous value after it (D13).
4. In development, `buildTower` calls `checkHqTiers(...)` (below) and logs each returned string with `console.warn`.

`OfficeScene.tsx` sets `gl.localClippingEnabled = true` in the Canvas `onCreated`. With the plane constant at `CUT_OFF`, every fragment passes the test, so outdoor output is unchanged (Requirement 6.5).

The ceiling plate of the current floor is a named mesh in `FloorShell`. It is hidden with `visible = !dollhouse`, read from `useDollhouse()` (a `useSyncExternalStore` over the mode and interior stores), so a floor that mounts while the Dollhouse is active mounts with the ceiling already hidden (Requirement 6.14). Core blocks keep their tops, so the lift shaft reads as a solid column in the cut view and the cabin and alcove stay open from above.

Known visual limits, accepted: fins and parapet boxes cut by the plane show as open boxes (back faces are culled), and the interior is lit only by the hemisphere light and the fill light because the frozen sun shadow covers it (First_Spec F8). See decisions 4 and 5.

### Module map

*(Built differently: `dollhouseCamera.ts` and `dollhouseRig.ts` became `dollhouse.ts`; `screenRows.ts` was replaced by `dashboardModel.ts` (`ceo-office-pass`); `themes.ts`, `themeStore.ts`, `dressing.ts` and `DressingLayer.tsx` were removed.)*

```mermaid
flowchart LR
  subgraph pure[Pure modules, Node-testable]
    sf[specialFloors.ts]
    sl[specialLayout.ts]
    ds[dollhouseState.ts]
    dc[dollhouseCamera.ts]
    sr[screenRows.ts]
    th[themes.ts]
    am[amenity.ts]
    dr[dressing.ts]
    pp[panelPosts.ts]
    fk[floorKey.ts]
    ext[extended: ride.ts, tabletEntries.ts, tabletKeys.ts, tabletState.ts, floorLabel.ts]
  end
  subgraph stores[Stores]
    ts[themeStore.ts]
    as[amenityStore.ts]
    is[interiorStore.ts]
  end
  subgraph r3f[React and Three.js]
    rig[dollhouseRig.ts]
    cp[cutPlane.ts]
    shell[FloorShell.tsx]
    kit[FurnitureKit.tsx]
    dl[DressingLayer.tsx]
    ws[WallScreen.tsx]
    rt[InteriorRuntime.tsx]
    tab[Tablet.tsx]
    dev[DevPanel.tsx]
  end
  subgraph existing[Existing code]
    ex[Explorer.tsx]
    mode[mode.ts]
    hud[Hud.tsx]
    bld[Buildings.tsx]
    osc[OfficeScene.tsx]
  end
  sf --> sl
  sf --> dc
  ds --> mode
  ds --> rt
  dc --> rig
  rig --> ex
  cp --> bld
  cp --> rt
  th --> ts
  am --> as
  sl --> kit
  dr --> dl
  sr --> ws
  pp --> shell
  ts --> kit
  ts --> shell
  ts --> dl
  as --> tab
  is --> mode
  is --> tab
  rt --> is
  dev --> ts
  dev --> as
```

## Components and Interfaces

### Changes to existing files

| File | Change |
| --- | --- |
| `interior/types.ts` (exists) | Rename the existing union `CellId` to `GridCellId` and add `SpecialZoneId = "cafeteria" \| "meetingA" \| "meetingB" \| "gameRoom" \| "executive" \| "lounge" \| "common"`. `CellId = GridCellId \| SpecialZoneId`. Add to `ZoneType`: `"cafeteria" \| "meetingRoom" \| "gameRoom" \| "executive" \| "lounge"`. Add to `FurnitureType`: `executiveDesk`, `wallScreen`, `coffeeTable`, `diningTable`, `gameTable`, `arcadeCabinet`. `FloorLayout.zones[]` gets an optional `approach?: [number, number]`. `Blocker` gets an optional `partition?: true`. Code that needs the eight cells (`CELL_LINES`, `layoutFloor`) uses `GridCellId`. |
| `interior/geom.ts` (exists) | `insideOctagon(x, z, shrink = 0, plate = PLATES[0])` and `rectInsideOctagon(r, shrink = 0, plate = PLATES[0])` use `plate.half` and `plate.diag` in place of `GLASS_HALF` and `GLASS_DIAG`. Default arguments keep every Plate_0 call as it is. |
| `interior/dimensions.ts` (exists) | `floorY` and `ceilingY` call `rowStart(level)` for `level >= 1`. Add `clearHeight(level) = ceilingY - floorY`. Re-export `GLASS_HALF` and `GLASS_DIAG` as `PLATES[0].half` and `PLATES[0].diag`. `MAX_LEVEL` stays 25. Levels 1 to 25 return today's numbers. |
| `interior/palette.ts` (exists) | `SurfaceRole` gains `statusBusy`, `statusIdle`, `screenBackground`, `screenText`, `cabinet`, `felt`. One `buildPalette()` and a memoised `paletteFor()`, with no theme argument. The live `Palette` object and `setPalette` stay. |
| `interior/layouts.ts` (First_Spec design) | `layoutFor(level, seed)`: 0 is `lobbyLayout()`, 1 to 25 is `layoutFloor(HQ_SEED + level, level)`, 26 and 27 are `specialLayout(level)` for **every** seed, anything else throws `RangeError`. `layoutFloor` is never called for 26 or 27. The memo key is `(level)` for special levels and `(seed, level)` otherwise. |
| `interior/layout.ts` (First_Spec design) | `validateLayout(layout)` calls `validateSpecialLayout(layout)` when `isSpecialLevel(layout.level)`. |
| `interior/interiorWalkable.ts`, `interiorRay.ts` (First_Spec design) | The wall octagon comes from `plateFor(level)` (Requirement 1.8). |
| `interior/ride.ts` (First_Spec design) | Path based, see below. |
| `interior/tabletEntries.ts`, `tabletKeys.ts`, `tabletState.ts`, `floorLabel.ts` (First_Spec design) | Extended, see below. |
| `interior/interiorStore.ts` (First_Spec design) | State gains `dollhouse: boolean` and action `setDollhouse`. `startRide(to)` is refused while `dollhouse` is true (Requirement 6.11) and for `to === AMENITY_LEVEL` when the Amenity_Setting is off and the current level is not 26 (Requirement 2.9). `interiorSession` gains `dollhouse` and `ride` (true while a Ride runs), which `mode.ts` reads. |
| `interior/InteriorRuntime.tsx` (First_Spec design) | Dollhouse step (above). `pinLevel = level in 1..25 ? level : 0` (Requirement 3.7). `clearBadge(level)` only for levels 1 to 25. The error boundary also calls `modeStore.set("explore")` when the mode is `"world"` (Requirement 5.9). |
| `interior/Interior.tsx` (First_Spec design) | `FloorInterior key={floorKey(level, seed)}`. Mounts `FloorShell` (plate and ceiling), `FurnitureKit`, `Lift`, `InteriorAgents` (not on special floors), and on level 27 `WallScreen`, `SeasonDecor` and `ChiefOffice`. |
| `interior/InteriorFill.tsx` (First_Spec design) | Colour `Palette.fill` and `Palette.lamp`, intensity targets 0.24 (ambient) and 0.7 (key). The lights stay mounted. |
| `interior/DevPanel.tsx` (First_Spec design) | Adds the Amenity toggle (the Theme switch was removed with the themes). `window.__interior.counts()` also returns the distinct material and geometry counts found by traversing the scene (D11). |
| `explore/mode.ts` | `Deps.worldBlocked?(): boolean`. `set("world")` honours it. `setAvailability("failed")` bypasses it. The singleton passes `worldBlocked: () => interiorSession.active && interiorSession.ride`. |
| `explore/Hud.tsx` | World radio gets `disabled={ride}` from `useInterior()`. In the Dollhouse the controls card shows "Drag to orbit", "Scroll to zoom" and "C walk around as you" instead of the pan hint (decision 6). |
| `explore/Explorer.tsx` | While `interiorSession.active`, the out flight goes to `DOLLHOUSE.dist` and `DOLLHOUSE.pitch` over `dollhouseCenter(level)` and hands the orbit controls that target. No `followPose`. |
| `OfficeScene.tsx` | `onCreated` sets `gl.localClippingEnabled = true`. While inside, `OrbitControls` gets the `DOLLHOUSE` limits and no panning, and the target is held within `DOLLHOUSE.targetRadius` of `dollhouseCenter`. |
| `world/Buildings.tsx` | The four changes under "Cut plane" and a named `HQ_CROWN_H = 5` used by `buildCrown` and the dev check. |
| `world/glass.ts`, `world/towerKit.ts`, `world/city.ts`, `explore/followCamera.ts`, `explore/input.ts`, `explore/constants.ts` | No change. |

### New pure modules

**`interior/specialFloors.ts`**. Imports only `../world/hqGrid`.

```ts
export const AMENITY_LEVEL = 26;
export const CEO_LEVEL = 27;
export type SpecialLevel = typeof AMENITY_LEVEL | typeof CEO_LEVEL;
export const isSpecialLevel = (l: number): l is SpecialLevel => l === AMENITY_LEVEL || l === CEO_LEVEL;

export type Plate = {
  index: 0 | 1 | 2;
  half: number;       // glass-line half width of the square the octagon is cut from
  diag: number;       // glass-line limit on |x| + |z|
  chamfer: number;
  radius: number;     // farthest vertex from the HQ axis
  y0: number; y1: number;   // height range above baseY
};
export const PLATES: readonly [Plate, Plate, Plate];   // the three rows of "Resolved values"
export function plateFor(level: number): Plate;        // RangeError unless an integer in 0..27

export function slabRow(level: number): number;        // level >= 1: 1..25 -> level - 1, 26 -> 26, 27 -> 38
export function rowStart(level: number): number;       // lobbyH + slabRow(level) * floorH
export function specialLabel(level: number): string | null;   // 26 "Amenity", 27 "CEO Office", else null
export const SPECIAL_KEY: Record<SpecialLevel, "KeyF" | "KeyP">;
export const LIFT_AISLE: Rect;

export type DrawnHq = { tiers: { y0: number; y1: number; width: number }[]; crown: number };
export function checkHqTiers(drawn: DrawnHq): string[];   // one message per differing value, naming it
```

`PLATES[0]` literals (17, 27, 7) are asserted equal to `GLASS_HALF` and `GLASS_DIAG` by a unit test, so the two cannot drift. `checkHqTiers` compares against 110.2, 159.6, 190, widths 34, 27.2, 20.4 and crown 5 with a tolerance of 1e-6 and returns `[]` when all match. `Buildings.tsx` supplies the drawn values; the `import.meta.env.DEV` test stays there, so this module reads no environment.

**`interior/specialLayout.ts`**.

```ts
export function specialLayout(level: SpecialLevel): FloorLayout;       // no seed, equal result for equal input
export function validateSpecialLayout(layout: FloorLayout): string[];  // violations, [] when valid
```

`validateSpecialLayout` checks Requirement 8.3 to 8.5 and 9 and 11: every footprint inside the plate octagon inset by `WALL_INSET`, outside the Core, no two footprints overlapping, `LIFT_AISLE` clear, every zone `approach` and the Executive_Desk approach reachable from the Lift_Lobby centre by a 0.1 m flood fill with blockers grown by 0.42, partitions present as `kind: "wall"` blockers with a height, the content counts of Requirements 9 and 11, and `desks.length === 0`.

**`interior/dollhouseState.ts`**.

```ts
export type ModeCtx = { mode: "explore" | "world"; interiorActive: boolean; ride: boolean };
export const isDollhouse = (c: Pick<ModeCtx, "mode" | "interiorActive">): boolean => c.interiorActive && c.mode === "world";
export const worldRequestAllowed = (c: ModeCtx): boolean => !(c.interiorActive && c.ride);
export const rideStartAllowed = (c: ModeCtx): boolean => c.interiorActive && c.mode === "explore" && !c.ride;
export type DollEvent = "worldRequest" | "exploreRequest" | "focus" | "enter" | "exit" | "rideStart" | "rideEnd" | "errorExit";
export function step(c: ModeCtx, e: DollEvent): ModeCtx;
```

**`interior/dollhouseCamera.ts`**. (Not built: replaced by `interior/dollhouse.ts`, the `DOLLHOUSE` limits and `dollhouseCenter(level)`.) Imports `three` only for `Vector3` in the pose type, or none if it uses tuples (it uses tuples).

```ts
export type DollhouseView = { yaw: number; pitch: number; radius: number };
export const DOLLHOUSE = { minPitch: deg(15), maxPitch: deg(70), maxRadius: 60, margin: 1.5,
  startPitch: deg(40), startRadiusFactor: 2.0, targetHeight: 1.5, blend: 0.8 } as const;
export const minRadius = (level: number) => plateFor(level).radius + DOLLHOUSE.margin;
export function clampDollhouseView(v: DollhouseView, level: number): DollhouseView;
export function initialView(followYaw: number, level: number): DollhouseView;
export function dollhousePose(v: DollhouseView, level: number, hq: { x: number; z: number }, baseY: number):
  { position: [number, number, number]; target: [number, number, number] };
export const smoothstep = (t: number) => { const k = Math.min(Math.max(t, 0), 1); return k * k * (3 - 2 * k); };
export function guardCamera(p: [number, number, number], circles: { x: number; z: number; r: number; top: number }[],
  groundAt: (x: number, z: number) => number): [number, number, number];
export function wheelFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number;
```

`clampDollhouseView` clamps pitch and radius only. It leaves `yaw` alone (so a view inside the bounds is returned unchanged), and maps a non-finite pitch or radius to the start values. The yaw is wrapped by the caller with `wrapAngle`.

**`interior/screenRows.ts`**. (Removed: replaced by `dashboardModel.ts` in `ceo-office-pass`.)

```ts
export type ScreenRow = { name: string; department: OfficeDepartment; status: AgentStatus; statusText: "Busy" | "Idle" };
export type ScreenView = { rows: ScreenRow[]; more: number; empty: boolean };
export const SCREEN_CAPACITY = 24;
export function screenRows(roster: readonly AgentSpec[], capacity = SCREEN_CAPACITY): ScreenView;
```

**`interior/themes.ts`**, **`interior/amenity.ts`**. (`themes.ts` removed with the themes; `amenity.ts` is built as below.)

```ts
export type Theme = "default" | "halloween";
export const THEME_KEY = "polly.interior.theme.v1";
export const parseTheme = (raw: unknown): Theme | null;                 // exactly the two strings
export function resolveTheme(search: string, stored: unknown): Theme;   // param, else stored, else "default"

export const AMENITY_KEY = "polly.interior.amenity.v1";
export const parseAmenity = (raw: unknown): boolean | null;             // "on" | "off"
export const serializeAmenity = (on: boolean): "on" | "off";
export const amenityListed = (setting: boolean, currentLevel: number): boolean => setting || currentLevel === AMENITY_LEVEL;
```

`resolveTheme` reads the first `theme` value of `new URLSearchParams(search)`. A value other than exactly `default` or `halloween` is ignored.

**`interior/dressing.ts`**. (Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.)

```ts
export type DressingProp =
  | { kind: "pumpkin"; x: number; y: number; z: number; yaw: number }
  | { kind: "cobweb"; x: number; y: number; z: number; yaw: number };
export function selectDressing(layout: FloorLayout, theme: Theme): DressingProp[];
export const PUMPKIN_TOP_OFFSET: Record<"desk" | "executiveDesk" | "receptionDesk", [number, number]>;
export function octagonVertices(plate: Plate, shrink?: number): [number, number][];   // 8 vertices of the wall line
```

For `default` it returns `[]`. For `halloween`: one pumpkin per placement of type `desk`, `executiveDesk` or `receptionDesk`, at the placement position plus the type's local offset turned by `rot` quarter turns (integer table, no trigonometry) at `y = placement.height`; one cobweb per plate vertex at `y = clearHeight(level)` with `yaw = atan2(-x, -z)` (local +z points to the corner's inside). No random source, no mutation of the layout.

**`interior/panelPosts.ts`**.

```ts
export function panelPosts(plate: Plate, opts?: { skipSpan?: { edge: "back"; x0: number; x1: number } }): [number, number][];
```

Posts sit on the wall line at the panel boundaries that `walls(...)` uses for the exterior: each edge has `max(1, round(length / 1.8))` equal panels, so interior posts line up with the exterior mullions (this refines the First_Spec "every 1.8 m"). Counts: Plate_0 straight edges 20 m give 11 panels, diagonals 9.9 m give 5; Plate_1 16.2 m gives 9, 7.78 m gives 4; Plate_2 12.4 m gives 7, 5.66 m gives 3. For the CEO_Office the span of the back edge is the whole straight face and only its two end posts remain.

**`interior/floorKey.ts`**.

```ts
export const floorKey = (level: number, seed: number): string =>
  isSpecialLevel(level) ? `${level}` : `${level}:${seed}`;
```

A seed change on a special floor does not remount it. There is no theme in the key.

### Extended First_Spec pure modules

**`ride.ts`** (path based, D19).

```ts
export const RIDE = { duration: 3.0, close: 0.5, travelEnd: 2.5 } as const;
/** Levels the counter shows after `from`, in order, ending at `to`: the entries strictly between them in the list, then `to`. */
export function ridePath(entryLevels: readonly number[], from: number, to: number): number[];
export const tickTimes = (steps: number): number[] => Array.from({ length: steps }, (_, i) => 0.5 + (2.0 * (i + 0.5)) / steps);
export function rideSample(from: number, path: readonly number[], t: number, reduceMotion: boolean):
  { phase: "closing" | "travel" | "opening" | "done"; door: number; counter: number; ticks: number };
export function rideAdvance(t: number, dt: number, ready: boolean): number;     // unchanged
```

`entryLevels` is the list as it was when the Ride started (Requirement 4.2). With entries `[top..1, 0]` this gives the First_Spec behaviour. Timeline, door values and Reduce Motion handling are unchanged.

**`tabletEntries.ts`**.

```ts
export type TabletEntry = { level: number; label: string; key: string | null; isNew: boolean; current: boolean; name: string };
export function tabletEntries(top: number, newFloors: readonly number[], current: number,
  labelOf: (level: number) => string, amenitySetting: boolean): TabletEntry[];
```

Order: `[27, 26 (if amenityListed), 28, office floors highest first, 0]` (`entryLevels`; the first argument is the list of office floors, not `top`). `key` is `"P"` for 27, `"F"` for 26, `"M"` for 28, else the floor's number in the list when it is 0 to 9, else `null`. `isNew` is false for 26 and 27 even if they appear in `newFloors`. The accessible `name` is `Floor N, Label` for office floors and `Label, key P` (or `F`, `M`) for specials, plus `, new` and `, current floor` when they apply.

**`tabletKeys.ts`**. `tabletKey(ev, entries, editableFocus)` adds: `ev.code === "KeyP"` selects the entry of level 27, `ev.code === "KeyF"` selects the entry of level 26 when it is listed, both only without modifier keys and without editable focus. A handled Floor_Key sets `handled` (the caller calls `preventDefault`). An unlisted `KeyF` returns `null` and `handled: false`. A digit selects the entry whose button shows it, so no special floor has a digit.

**`tabletState.ts`**. State gains `dollhouse: boolean`. Events `dollhouseOn` and `dollhouseOff`. `shown = inZone && !dismissed && !ride && !dollhouse`. `dismissed` is not changed by either event, so returning from the Dollhouse restores a tablet that was not dismissed (Requirement 6.12). `rideStart` is refused while `dollhouse`.

**`floorLabel.ts`**. `floorLabel(level, roster, assignment)` returns `specialLabel(level)` ("Game Room", "CEO Office") for 26 and 27 before the department rule.

### Stores

(`themeStore.ts` removed with the themes.) `themeStore.ts` and `amenityStore.ts` follow `characters/store.ts` (module state, listeners, `useSyncExternalStore`). Both take injectable `storage` and `search` so tests can pass fakes.

- (Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.) `themeStore`: `get`, `set(theme)`, `subscribe`, `useTheme()`. The initial value is `resolveTheme(location.search, readStorage())`. The URL value is **not** written back. `set` writes `THEME_KEY` inside `try/catch` on every call and emits only when the value changes. On a change it calls `applyTheme(theme)` before emitting.
- `amenityStore`: `get`, `set(on)`, `subscribe`, `useAmenity()`. Initial value `parseAmenity(raw) ?? true`. Writes inside `try/catch` within 1 s of the change (synchronously).

Both swallow storage errors and keep working in memory (Requirements 2.6 and 12.5).

### New React and Three.js modules

**`dollhouseRig.ts`**. (Not built, see "Camera rig and blend".) `DollhouseRig` as described under "Camera rig and blend": `view`, `attach(el)`, `apply(camera, dt, ctx)`. It uses `guardCamera` with `LOTS.slice(1)` as circles (`{ x, z, r: radius + 3, top: baseY + height + 10 }`) and `groundHeight` from `world/island` as `groundAt`.

**`cutPlane.ts`**. `CUT_PLANE`, `CUT_OFF`, and `cutConstant(dollhouse, level, baseY) = dollhouse ? baseY + ceilingY(level, 0) : CUT_OFF`, which is pure and is what Property 16 tests.

**`FloorShell.tsx`** (First_Spec) takes `plate` and `layout`. Shared geometries are cached per `(plate.index, theme)`: floor and ceiling octagon caps (`octagonPlate(plate)` using the same `chamfer` outline as the exterior, inset by `WALL_INSET`), Core blocks, cabin walls, instanced posts from `panelPosts(plate)`, sills, and one merged partition mesh from `layout.walkable.blockers.filter(b => b.partition)`. The CEO_Office passes `skipSpan` for the back edge and draws no sill there. The ceiling plate is the named mesh the Dollhouse hides. The shell stays at or below 2,000 triangles per plate.

**`FurnitureKit.tsx`** and **`furnitureKit.ts`** (First_Spec). `kitFor()` (no theme) returns the kit's parts by type, built on first use. The four new types are in the kit, each within its budget in `FURNITURE_TRIANGLES`.

**`DressingLayer.tsx`**. (Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.) Two instanced meshes (`pumpkin`, `cobweb`) built from `selectDressing(layout, theme)`, with module-level geometries and a vertex-coloured `MeshStandardMaterial` per theme from `paletteFor(theme)`. Instance buffers are disposed on unmount. The geometry is: pumpkin, a squashed 8 by 4 sphere plus a stem (at most 64 triangles); cobweb, a flat fan of 16 triangles that droops 0.1 m at its tip.

**`WallScreen.tsx`**. (Built differently: since `ceo-office-pass` it draws the agents dashboard from `hubStore` through `dashboardModel.ts` and `wallScreenCanvas.ts`, on a 3.6 x 1.8 m plane; there is no `rosterStore` subscription or `screenRows`.) Reads the `wallScreen` placement from the layout. A `MeshBasicMaterial({ map, toneMapped: false })` plane (3.0 x 1.5 m, centre at 1.8 m, 0.02 m in front of the bezel) with a `CanvasTexture` of 2048 x 1024. On mount it draws once and subscribes to `rosterStore`; on each roster change it calls `drawScreen(ctx, screenRows(roster), colours)` and sets `texture.needsUpdate`. On unmount it unsubscribes and disposes the texture and material, so no subscription exists while the CEO_Office is not mounted (Requirement 10.8). If `getContext("2d")` returns null the plane stays blank. `drawScreen` is a pure function of the canvas context and the `ScreenView`, with colour strings from `color.getStyle()` of the `statusBusy`, `statusIdle`, `screenBackground` and `screenText` roles.

### Special layouts

Coordinates are HQ-local metres, +z toward the plaza. `rot` is quarter turns; "faces" is the direction a seated or standing user looks. All numbers were checked with a Node script (octagon fit, no overlap, aisle clear, 0.42 m reachability from the Lift_Lobby centre `(0, 3.1)`) using the assumed footprints in "Resolved values". `validateSpecialLayout` repeats those checks in the test suite.

**CEO_Office (Plate_2, wall line half 10.1, diagonal limit 16.26).** (Built differently: `ceoFurniture()` in `interior/specialLayout.ts`. The Big_Window is the whole front face (`bigWindowSpan`). Out of the lift: the assistant's desk and a waiting bench; across the room the CEO at the L-desk (`executiveDesk` at `(0, 6.7)`) facing the lift, with bookcases and a credenza in front of the window; west a lounge with two leather sofas facing the media wall (`wallScreen` at `(-10.03, 0)`); east a glass meeting room and a coffee bar. The table below is the plan.)

| Item | Placement | Notes |
| --- | --- | --- |
| Big_Window | whole back straight face (`z = -10.2`, `x in [-6.2, 6.2]`, 12.4 m) | No shell posts except the two end posts, no sill. |
| Executive_Desk | `(0, -7.4)`, `rot 2`, footprint `x [-0.9, 0.9]`, `z [-7.85, -6.95]` | User faces the window (-z). |
| Executive chair | `(0, -6.5)`, footprint 0.55 | Between the desk and the Core. |
| Executive approach | `(0, -5.4)` | 0.9 m from the Core face and 0.83 m behind the chair. |
| Sofa A | `(-5.45, 0)`, `rot 1`, faces -x | Back toward the Core, 0.5 m gap. |
| Sofa B | `(-7.6, 2.4)`, faces -z | Forms an L with sofa A. |
| Coffee table | `(-7.6, 0)`, `rot 1` | Footprint `x [-7.9, -7.3]`, `z [-0.6, 0.6]`. |
| Wall_Screen | `(-10.04, 0)`, `rot 1`, faces +x, footprint `x [-10.1, -9.98]`, `z [-1.6, 1.6]` | On the left wall, facing the Couch_Area. |
| Plants | `(5.2, 8.6)`, `(-5.2, 8.6)`, `(8, -7)`, `(-8, -7)` | Decoration. |
| Zones | `executive` `x [-3, 3]`, `z [-9.6, -5]`; `lounge` `x [-10.1, -5]`, `z [-3.4, 3.4]` | Approach points: `(0, -5.4)` and `(-8.2, -1.8)`. |
| Aisle | `LIFT_AISLE` | Nothing in `x [-1.5, 1.5]`, `z [4.5, 9.5]`. |

The route to the executive desk runs around the Core through the 5.6 m side strip. No `Desk`, no Interior_Agent.

**Amenity_Floor (Plate_1, wall line half 13.5, diagonal limit 21.56).** (Removed: level 26 is the Game Room on Plate_0, `amenityZones()` and `gameRoom.ts` in `interior/`: chess, darts, retro, bowling, drawing, sports and a bar. The table below is the plan.)

| Zone | Rectangle | Contents | Approach |
| --- | --- | --- | --- |
| `cafeteria` | `x [-8, 8]`, `z [-12.6, -5.6]` | 3 `kitchenCounter` at `(-2, -12)`, `(0, -12)`, `(2, -12)`; 3 `diningTable` at `(-5.2, -8.8)`, `(0, -8.8)`, `(5.2, -8.8)`; 4 chairs per table at `x +- 0.45`, `z +- 0.85` from the table (12 chairs) | `(0, -6.4)` |
| `meetingA` | `x [-13.3, -6.65]`, `z [-4.85, -0.15]` | `meetingTable` `(-10.2, -2.5)`, 6 chairs at `x -11.0, -10.2, -9.4`, `z -3.35` and `-1.65` | `(-7.4, -2.5)` |
| `meetingB` | `x [-13.3, -6.65]`, `z [0.15, 4.85]` | Mirror of room A: table `(-10.2, 2.5)`, 6 chairs | `(-7.4, 2.5)` |
| `gameRoom` | `x [6.9, 13.3]`, `z [-5, 5]` | `gameTable` (a table-tennis table) `(10.1, 0)`; `sofa` `(10.1, -3.6)` and 2 `armchair` at `x 9.25, 10.95`, `z 3.55`, all facing the table, a `sideTable` between the armchairs, a `rugAlt` under each group; `tallPlant` at `(12.75, ±4.1)` (superseded the 4 arcade cabinets, see `hq-interior-redesign` Requirement 8.3) | `(7.9, 0)` |
| `common` | the rest | Plants at `(6, 10)`, `(-6, 10)`, `(9, 7)`, `(-9, 7)` | none |

Partition walls (`kind: "wall"`, `partition: true`, height 2.7 m, 0.15 m thick): end walls at `z = -5` and `z = 5`, a cross wall at `z = 0` (all `x [-13.4, -6.425]`), and a door wall at `x = -6.5` in three pieces `z [-5.075, -3.3]`, `z [-1.7, 1.7]` and `z [3.3, 5.075]`, which leaves a 1.6 m doorway in each room (above the 1.4 m minimum). The corridor between the door wall and the Core is 1.93 m wide.

The "meeting rooms" zone of Requirement 11.1 is the two zone entries `meetingA` and `meetingB` (both of type `meetingRoom`).

### Triangle budgets

*(Not built: there is no per-floor 12,000 budget check. Per-type budgets are `FURNITURE_TRIANGLES` in `interior/furniture.ts`, well above 200 for most types.)*

| Floor | Furniture | Shell | Dressing (halloween) | Total |
| --- | --- | --- | --- | --- |
| CEO_Office | desk 200, chair 150, monitor 80, wall screen 100, 2 sofas 400, coffee table 100, 4 plants 800 = 1,830 | 2,000 | 1 pumpkin + 8 cobwebs = 192 | about 4,000 |
| Amenity_Floor | 3 counters 300, 3 tables 300, 24 chairs 3,600, 2 meeting tables 200, game table 200, 4 cabinets 800, sofa 200, 4 plants 800 = 6,400 | 2,000 | 8 cobwebs = 128 | about 8,500 |

Both are under the 12,000 limit of Requirement 8.9.

## Data Models

```ts
export type DollhouseView = { yaw: number; pitch: number; radius: number };       // radians, radians, metres
export type FollowPose = { valid: boolean; pivot: Vector3; yaw: number; pitch: number; dist: number };
export type BlendRecord = { t: number; duration: number; fromPivot: Vector3; fromRig: Rig; fromLook: Vector3 };

export type Plate = { index: 0 | 1 | 2; half: number; diag: number; chamfer: number; radius: number; y0: number; y1: number };

export type ScreenRow = { name: string; department: OfficeDepartment; status: AgentStatus; statusText: "Busy" | "Idle" };
export type ScreenView = { rows: ScreenRow[]; more: number; empty: boolean };

export type Theme = "default" | "halloween";
export type DressingProp = { kind: "pumpkin" | "cobweb"; x: number; y: number; z: number; yaw: number };

// interiorSession (mutable mirror, additions)
//   dollhouse: boolean   ride: boolean
// localStorage
//   polly.interior.amenity.v1 = "on" | "off"
//   polly.interior.theme.v1   = "default" | "halloween"
```

## Error Handling

| Situation | Behaviour |
| --- | --- |
| `plateFor`, `rowStart` or `layoutFor` with a level that is not an integer in 0..27 | `RangeError`. All callers pass a valid level. |
| `validateSpecialLayout` finds a violation in development | `console.error` with the level and the message list. The layout is still used. |
| `checkHqTiers` returns messages in development | `console.warn` for each, naming the differing value. |
| `localStorage` blocked, throws on write, or holds a bad value (theme or amenity) | The value from the other sources is used (`default` theme, Amenity on). The store keeps working in memory and ignores write errors. |
| `?theme=` has any other value, repeats, or has different letter case | Ignored. The stored value or `default` applies. The parameter is never written to storage. |
| World request during a Ride | Ignored. No state change, no `send`. The HUD World radio is disabled meanwhile. |
| Ride start while in the Dollhouse | Cannot happen (the tablet is hidden). `startRide` also refuses. |
| `FOCUS_EVENT` in the Dollhouse | Existing `Explorer` code sets the mode to `"explore"`. |
| Interior error boundary fires in the Dollhouse | The runtime exits the interior, sets the mode to `"explore"`, and places the player at `findSpawn()`. The rig sees `interiorSession.active === false` and snaps (no blend). The cut plane goes to `CUT_OFF` on the next frame. |
| `followPose` invalid when a blend out starts | The blend completes at once and the follow camera takes over. |
| Roster changes while the Wall_Screen is mounted | The texture redraws within the same frame batch. With no agents the screen shows "No agents". With more than 24 it shows 24 rows and "+N more". |
| Canvas 2D context unavailable | The Wall_Screen plane stays blank. No error is thrown. |
| Pointer capture or `matchMedia` unavailable (plain browser) | Dragging falls back to window listeners; Reduce Motion is treated as off. |
| Theme changes while a floor is mounted | The floor remounts with the new theme. The player position, level, mode and tablet state are kept (they live in stores, not in the floor). |
| Amenity_Setting turned off on the Amenity_Floor | The floor and its entry stay until the player leaves by a Ride, then both go. A Ride to level 26 that already started completes. |
| Interior mounts while `localClippingEnabled` is false | Not possible: `onCreated` sets it before any frame. If the plane were ignored, the Dollhouse would show the whole tower and nothing else would break. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection: slab rows, tier fit and clear height (1.2 to 1.5) are one property over levels. The First_Spec Property 3 (fixed shell) is extended to levels 0 to 27, which covers 1.7, 4.9 and 8.6. Entry order, labels, the Amenity listing rule and the New badge rule (2.7 to 2.9, 3.1 to 3.3, 3.6) are views of one `tabletEntries` property, and the Floor_Keys (3.8 to 3.14) are one `tabletKey` property. The mode-store requirements (5.3 to 5.5, 5.8, 5.10, 17.3) are one model-based property; the state machine (5.7, 5.9, 6.11, 6.13, 6.16) is another. The cut plane facts (6.2 to 6.5) share one property. The special-layout validity criteria (8.3 to 8.5, 9.6, 11.1, 11.5, 11.7) share one validator, tested for acceptance and for fault detection. The triangle limits (8.8, 8.9, 14.6) are one budget property. Fixed content of the two layouts (counts of tables, chairs, cabinets, sofas, the screen wall) are example tests because the layouts are single hand-authored values. Rendering, timing, wiring and GPU resource criteria are covered by the example, smoke and manual checks in the Testing Strategy.

### Property 1: Special slabs sit on the facade grid and inside their plate

For any integer level `L` in `1 .. 27`: `floorY(L, 0) - HQ_GRID.slab - HQ_GRID.lobbyH` is an integer multiple of `HQ_GRID.floorH` (the slab is on the facade grid); `ceilingY(L, 0) - floorY(L, 0)` is `floorH - slab` within 0.01 m; the floor surface is at or above `plateFor(L).y0` and the ceiling is at or below `plateFor(L).y1` (minus the 5 m crown for level 27, so at or below 185.0 m); levels 1 to 25 give the same `floorY` and `ceilingY` as `7 + (L - 1) * floorH + slab` and `7 + L * floorH`; and for levels 26 and 27 the row start is the lowest row start at or above `plateFor(L).y0` (with a 1e-6 tolerance).

**Validates: Requirements 1.2, 1.3, 1.4, 1.5**

### Property 2: plateFor returns the right plate

For any integer level in `0 .. 27`, `plateFor` returns Plate_0 for 0 to 25, Plate_1 for 26 and Plate_2 for 27; every plate satisfies `diag = 2 * half - chamfer` and `radius = hypot(half, half - chamfer)`; Plate_0 equals `GLASS_HALF` and `GLASS_DIAG`; for any other number (negative, above 27, non-integer, `NaN`) it throws `RangeError`.

**Validates: Requirements 1.6**

### Property 3: The shell, the Core and the lift are the same on every level

For any level in `0 .. 27` and any integer seed, `layoutFor(level, seed)` has `liftLobby`, the Core blockers and the cabin walls equal to the constants in `dimensions.ts` (the same values as `lobbyLayout()`); for level 26 or 27 it returns a value deeply equal to `specialLayout(level)` whatever the seed, and `layoutFloor` is not called; for any other level it throws `RangeError`.

**Validates: Requirements 1.7, 4.9, 8.6**

### Property 4: Walkability and the camera ray follow the plate of the level

For any level in `0 .. 27`, any seed and any point `(x, z)` in the Plate_0 bounding box plus the entrance corridor, `isInteriorWalkable(x, z, level, seed)` equals an oracle built only from `plateFor(level)` and `layout.walkable` (inside the shrunken plate octagon or an extension, outside every blocker grown by 0.4 m); for level 26 or 27 no point outside that plate's octagon is walkable. For any layout, any walkable origin at head height and any unit direction, the point at `interiorCast` distance lies inside the octagon of the plate of the layout's level (tolerance 1e-6).

**Validates: Requirements 1.8**

### Property 5: The HQ tier check names exactly the values that differ

For any drawn HQ description, `checkHqTiers` returns `[]` when every tier boundary, width and the crown height equal the expected values within 1e-6, and for any single value changed by a non-zero delta larger than 1e-6 it returns exactly one message that names that value.

**Validates: Requirements 1.9**

### Property 6: Special layouts are valid, and the validator catches faults

For any level in `{26, 27}` and any seed, `specialLayout(level)` equals itself on repeated calls, has an empty `desks` list, and `validateSpecialLayout` returns no violation: every footprint lies inside the plate octagon inset by `WALL_INSET`, outside the Core, and overlaps no other footprint; `LIFT_AISLE` is free of footprints; every zone `approach` point and the Executive_Desk approach point are reached from the centre of the Lift_Lobby by a 0.1 m flood fill with blockers grown by 0.42 m; named zones overlap neither each other, the Core nor the Lift_Lobby; and partition walls are `kind: "wall"` blockers with a positive height. For any single fault injected into a valid layout (a footprint moved into the Core, a footprint moved outside the octagon, two footprints made to overlap, a blocker added across a doorway, a footprint added to the aisle), `validateSpecialLayout` returns a non-empty list.

**Validates: Requirements 8.1, 8.3, 8.4, 8.5, 9.6, 11.1, 11.5, 11.7**

### Property 7: The tablet lists the floors in order, with the Amenity rule and no badge on special floors

For any `top` in `1 .. 25`, any set of badge levels (which may include 26 and 27), any current level in `{0 .. top, 26, 27}`, any Amenity_Setting value and any labels, `tabletEntries` returns levels `[27, 26 (only when the setting is on or the current level is 26), top .. 1, 0]` in that order; exactly one entry is current; every accessible name contains the level number and the label, the entries of 26 and 27 also contain "key F" and "key P", and a current entry contains "current floor"; `isNew` is true exactly for levels in `1 .. top` that are in the badge set and never for 26 or 27; `key` is the digit for levels 0 to 9 and null for levels 10 to 25. Selecting level 26 when it is not listed and the current level is not 26 is ignored.

**Validates: Requirements 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.6**

### Property 8: Floor keys select the right entry and are handled correctly

For any entry list, any key code, any modifier flags and any `editableFocus` flag, `tabletKey` returns a select action for level 27 exactly when the code is `KeyP`, no modifier is held and no editable element has focus; a select action for level 26 exactly when the code is `KeyF`, level 26 is listed, no modifier is held and no editable element has focus; `handled` is true exactly for those cases (and the First_Spec cases for digits, Enter and Escape); an unlisted `KeyF` gives `null` with `handled` false; a digit key selects only an entry whose level equals that digit, so levels 10 to 27 are never selected by a digit; selecting the current level gives a "dismiss" decision and any other level gives a "ride" decision.

**Validates: Requirements 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14**

### Property 9: The ride counter steps once per entry

For any ordered entry list and any two different levels `from` and `to` in it, `ridePath(entries, from, to)` is the entries strictly between them in the direction of travel followed by `to`, never contains a level that is not an entry, and has no repeats; `tickTimes(n)` for `n = path.length` has `n` strictly increasing, evenly spaced values inside `(0.5, 2.5)`; the counter shows `from` before the first tick, the next path element after each tick, and `to` after the last; the phases occur in the order closing, travel, opening, done over 3.0 s; with Reduce Motion the ticks and phases are unchanged and the door takes only the values 0 and 1. For the full entry list `[top .. 1, 0]` the path equals the First_Spec counter sequence `from ± 1, ..., to`.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4**

### Property 10: The Dollhouse state machine keeps its invariants

For any starting state and any sequence of events from `worldRequest`, `exploreRequest`, `focus`, `enter`, `exit`, `rideStart`, `rideEnd` and `errorExit`, after every step: `isDollhouse` equals `interiorActive && mode === "world"`; `ride` implies `interiorActive` and `mode === "explore"`; a `worldRequest` leaves the state unchanged exactly when `interiorActive && ride`; `rideStart` changes the state only when `interiorActive`, the mode is `"explore"` and no ride runs; `enter` and `exit` change nothing while the mode is `"world"`, and `exit` changes nothing during a ride; `errorExit` gives `(explore, outdoors, no ride)`; and with `interiorActive` false and no ride the machine matches the original `modeStore` transitions.

**Validates: Requirements 5.7, 5.9, 6.11, 6.13, 6.16**

### Property 11: The mode store follows the Ride_Gate model

For any sequence of world requests, explore requests, `toggle()` calls, `setAvailability` calls and changes of `(interiorActive, ride)`, a `createModeStore` built with the gate `worldBlocked = interiorActive && ride` has the same mode as a reference model after every step; `send` is called with exactly `{ type: "office.mode", mode }` once for every change of mode and never otherwise (never for a gated request, never for a repeated request); `setAvailability("failed")` sets the mode to `"world"` even when the gate is closed; and for runs with `interiorActive` false the sequence of modes and sent messages equals that of the store without a gate.

**Validates: Requirements 5.3, 5.4, 5.5, 5.8, 5.10, 17.3**

### Property 12: The tablet reducer follows the cabin zone and the Dollhouse

For any sequence of events from `enterZone`, `leaveZone`, `dismiss`, `rideStart`, `rideDone`, `dollhouseOn`, `dollhouseOff` and movement-key events, the reducer matches a reference model: `shown` is true exactly when the player is in the zone, has not dismissed since entering, no ride is running and the Dollhouse is off; `dollhouseOn` and `dollhouseOff` never change `dismissed`; `rideStart` is refused while the Dollhouse is on; `leaveZone` clears `dismissed`; movement events never change `shown`.

**Validates: Requirements 6.10, 6.11, 6.12**

### Property 13: The cut plane keeps exactly the geometry at and below the current ceiling

For any level in `0 .. 27`, any `baseY` and any point height `y`, with `plane = cutConstant(dollhouse, level, baseY)` as a Three.js plane of normal `(0, -1, 0)`: when `dollhouse` is true the point is kept exactly when `y <= baseY + ceilingY(level, 0)` (plus 1e-6); when `dollhouse` is false every point with `y` in `[-100, 400]` is kept (the HQ is rendered unchanged); the ceiling plate is visible exactly when `dollhouse` is false; and `cutConstant(true, level, baseY)` never exceeds the next level's floor surface.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5**

### Property 14: clampDollhouseView keeps the camera in bounds and is idempotent

(Not built.)

For any view (any finite `yaw`, any `pitch` and `radius` including extreme and non-finite values) and any level in `0 .. 27`, the result has `pitch` in `[15°, 70°]` and `radius` in `[plateFor(level).radius + 1.5, 60]`; `clampDollhouseView(clampDollhouseView(v, l), l)` equals `clampDollhouseView(v, l)`; a view already inside the bounds is returned unchanged (including its `yaw`); and the yaw of the result equals the yaw of the input.

**Validates: Requirements 7.3, 7.4**

### Property 15: The Dollhouse pose has the view's radius and pitch and looks at the target

(Not built.)

For any clamped view, level and HQ position, `dollhousePose` puts the camera at horizontal distance `radius` from the HQ axis on the bearing given by `yaw`, at height `radius * tan(pitch)` above the target, and the target is the HQ axis at `floorY(level) + 1.5`; the horizontal distance is at least `plateFor(level).radius + 1.5`, so the camera is outside the plate's glass; `rigFrom(target, position)` returns the view's yaw and pitch (round trip); and `initialView(followYaw, level)` has the follow yaw, a pitch of 40° and a radius of `2.0 * plateRadius`, each passed through the clamp. A drag or wheel update followed by the clamp always yields a view inside the bounds.

**Validates: Requirements 7.2, 7.5, 7.6**

### Property 16: The blend is continuous, reaches its target and starts from the current pose

(Not built: the Dollhouse uses the explore flight.)

For any two rigs and pivots and any `k` in `[0, 1]`, the blend at `k = 0` equals the captured start pose and at `k = 1` equals the target pose (tolerance 1e-9); the smoothstep is non-decreasing with `smoothstep(0) = 0` and `smoothstep(1) = 1`; for any chain of interrupted blends, the pose in the first frame of a new blend equals the pose at the moment of interruption; with a duration of 0 (Reduce Motion) the pose after the first frame equals the target.

**Validates: Requirements 7.7, 7.8, 7.10**

### Property 17: The camera guard keeps the Dollhouse camera clear of other towers and the ground

(Not built.)

For any camera position, any list of lot circles (which never includes the HQ) and any ground function, `guardCamera` returns a point that is outside every circle whose `top` is above the point's height, has `y >= groundAt(x, z) + 1.6`, equals the input when the input already satisfies both, and is idempotent.

**Validates: Requirements 7.3**

### Property 18: The Wall_Screen rows list the roster in order up to the capacity

(Removed: `screenRows` replaced by `dashboardModel.ts`, `ceo-office-pass`.)

For any roster of 0 to 60 agents with any names, departments and statuses, `screenRows(roster, 24)` returns the first `min(n, 24)` agents in roster order, each row carrying that agent's name and department and the text `"Busy"` for busy and `"Idle"` for idle; `more` equals `max(0, n - 24)`; `empty` is true exactly when `n = 0`; and calling it twice with equal arguments gives deeply equal results without changing the roster.

**Validates: Requirements 10.1, 10.2, 10.3, 10.5, 10.6, 10.9**

### Property 19: Theme resolution follows the param, then storage, then the default

(Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.)

For any query string and any stored value, `resolveTheme` returns the first `theme` parameter when it is exactly `"default"` or `"halloween"`; otherwise the stored value when it is exactly one of those two strings; otherwise `"default"`; it never throws; and the result is always a `Theme`.

**Validates: Requirements 12.2, 12.3, 12.8, 12.10**

### Property 20: Stored settings round-trip, bad data never breaks them, and the URL is never persisted

(The Theme part was removed with the themes; the Amenity part is built in `settings.storage.test.ts`.)

For any `Theme`, `parseTheme(serialize(t))` equals `t`; for any `boolean`, `parseAmenity(serializeAmenity(b))` equals `b`; for any value of any type, both parsers return without throwing and return `null` unless the value is one of the valid strings; `parseAmenity(null)` combined with the store default is on. For any query string and any storage fake (including one whose `getItem` or `setItem` throws), creating a theme store never calls `setItem`, `set` calls `setItem` once per call, and the store keeps returning the last value set.

**Validates: Requirements 2.1, 2.5, 2.6, 12.4, 12.5**

### Property 21: Every theme maps every role, and the halloween shell is darker and purple

(Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.)

For any theme and any role, `paletteFor(theme)[role]` is defined with components in `[0, 1]`; for the roles that exist in the First_Spec, `paletteFor("default")` equals `defaultPalette()` of the First_Spec; for any of `floor`, `wall`, `ceiling` and `core`, the luminance in `halloween` is lower than in `default` and the circular hue distance to `brand.purple` (measured with the same `getHSL` call) is at most 30°.

**Validates: Requirements 13.1, 13.2, 13.3, 13.5, 13.6**

### Property 22: The Dressing selector is deterministic and follows the layout

(Removed: themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/`.)

For any layout (lobby, `layoutFloor(seed, level)` or either special layout) and any theme: with `default` the result is empty; with `halloween` the pumpkin count equals the number of placements of type `desk`, `executiveDesk` or `receptionDesk`, each pumpkin lies inside the footprint of its placement at `y = placement.height`, the cobweb count is exactly 8, the cobwebs sit on the 8 vertices of the plate octagon at `y = clearHeight(level)` with a yaw that turns toward the plate centre; two calls with equal arguments return deeply equal results; and the selector does not change a deeply frozen input layout.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.8**

### Property 23: Triangle budgets hold for every floor and theme

(Not built: no triangle budget test.)

For any layout (lobby, `layoutFloor(seed, level)` or either special layout) and any theme: each furniture type's geometry has at most 200 triangles; the pumpkin geometry has at most 64 and the cobweb at most 16; the Dressing_Layer of the floor has at most 900 triangles; the shell of every plate has at most 2,000; and the total of shell, furniture (counts times per-type triangles) and Dressing_Layer is at most 12,000.

**Validates: Requirements 8.8, 8.9, 14.6**

### Property 24: Floors remount only when they must, and theme caches stay bounded

(The theme cache part was removed with the themes; `floorKey` has no theme. Not built as a test.)

For any level, seed and theme, `floorKey` differs from the key of another `(level, seed, theme)` exactly when the level or theme differs, or the level is not special and the seed differs; for any sequence of 20 or more theme values, a per-theme cache (`kitFor`, `paletteFor`, the dressing material cache) runs its builder at most once per distinct theme and returns the same object on every later request, so the number of cached geometries and materials after the second distinct theme equals the number after any longer sequence.

**Validates: Requirements 6.14, 15.2, 15.3, 15.4**

### Property 25: Shell posts line up with the panels, and the Big_Window has none

For any plate, `panelPosts(plate)` has one post per panel boundary of each edge with `max(1, round(edgeLength / 1.8))` panels, every post lies on the wall line, and the post list is deterministic; with `skipSpan` on the back edge, no post lies strictly inside the span, the two end posts of that edge remain, and the span between the end posts is at least 6.0 m for Plate_2.

**Validates: Requirements 9.2**

### Property 26: Special floors never take desks or pins

For any roster and any sequence of joins, leaves and seed changes, every assigned Desk_Id names a level in `1 .. 25`; no level in `{26, 27}` is in `newFloors` or in `activeFloors`; and `pinLevelFor(level)` equals `level` for levels 1 to 25 and `0` for levels 0, 26 and 27.

**Validates: Requirements 3.5, 3.7**

## Testing Strategy

**Tools.** `vitest` and `fast-check` are already in `web/package.json`. Tests live next to the code in `web/src/office/interior/__tests__/`, run in the Node environment (no DOM, which also proves Requirement 17.1), and are included by `tsc --noEmit`. `palette.ts`, `cutPlane.ts` and `dollhouseRig.ts` import `three`, which loads in Node, so Properties 13 and 21 run there. `mode.ts` imports `input.ts` and the Bridge, which touch `window`; the model test (Property 11) uses `createModeStore` with injected dependencies and loads `mode.ts` through a stubbed `window` if the import needs one, as the First_Spec Property 20 test did.

**Property tests.** Each of the 26 properties is one `fast-check` test with at least 100 runs (`numRuns: 100`). Each test carries the tag `Feature: hq-ceo-office-dollhouse-amenity, Property N: <title>`. Generators:

- Levels: `fc.integer({ min: 0, max: 27 })` for shell properties, `fc.constantFrom(26, 27)` for special-layout properties. Seeds: `fc.integer({ min: 0, max: 9999 })`.
- Entry lists: `top` in `1 .. 25`, current from `fc.constantFrom` over the valid set, `fc.boolean()` for the Amenity_Setting.
- Event sequences: `fc.array(fc.constantFrom(...events), { maxLength: 60 })`, with the reference model written separately from the implementation.
- Views: `fc.record({ yaw: fc.double({ noNaN: true, min: -50, max: 50 }), pitch: fc.oneof(fc.double(), fc.constantFrom(NaN, Infinity)), radius: ... })`.
- Storage: `fc.anything()` and `fc.jsonValue()` for parsers, a fake with `getItem`/`setItem` that can throw, `fc.string()` for query strings (with a bias toward `theme=` fragments).
- Rosters: up to 60 agents with random departments and statuses.
- Layout faults for Property 6: a small set of mutation functions chosen with `fc.constantFrom`.

**Updates to First_Spec tests** (Requirement 17.3 and 17.4): Property 20 (mode lock) is replaced by Property 11 above and its test file `mode.lock.test.ts` is deleted. Properties 14, 17 and 18 and their files become Properties 9, 7 and 8 here (the First_Spec files are edited to call the new signatures). Properties 3, 9 and 12 run over levels 0 to 27. Property 16 gains the Dollhouse events (Property 12 here). Properties 22 and 24 (assignment) get one extra assertion for level bounds (Property 26 here).

**Unit and example tests.** Few and specific: `PLATES[0]` equals `GLASS_HALF` and `GLASS_DIAG`; the three radii equal 19.72, 15.83 and 11.94 to two decimals; floor and ceiling of levels 26 and 27 equal 112.71 and 116.28, 161.28 and 164.84 to two decimals; the fixed content of both layouts (one executive desk and chair, a sofa and a coffee table, one screen wall; at least 3 dining tables and 12 cafeteria chairs, 2 meeting rooms with a table and 6 chairs and a 1.6 m doorway each, a game table, 4 cabinets and a sofa); `layoutFloor` is not called for 26 or 27 (spy); the throwing-storage stores; `FOCUS_EVENT` in the Dollhouse sets the mode to explore (calls the `Explorer` handler with a fake store); Wall_Screen subscribes once on mount and unsubscribes on unmount, and redraws once per roster change (fake roster and canvas); a ride started toward level 26 completes after the Amenity_Setting is turned off.

**Smoke tests.** The scan test of the First_Spec (task 17.4) covers the new files: no `#hex`, `rgb(`, `rgba(` or `hsl(` literal in `interior/**`, `WallScreen.tsx`, `DressingLayer.tsx` and `tablet.css`; only `palette.ts` imports `shared/brand.ts`; `specialFloors.ts`, `specialLayout.ts`, `dollhouseState.ts`, `dollhouseCamera.ts`, `screenRows.ts`, `themes.ts`, `amenity.ts`, `dressing.ts`, `panelPosts.ts` and `floorKey.ts` import no `react`, `three`, `@react-three/*` or `window`; `mode.ts` contains no `lockExplore`, `isLocked` or `useModeLocked`; none of the new files import `shared/bridge` except `mode.ts` and the Hud. `pnpm typecheck` passes; `make web-build` output contains no marker string of `DevPanel.tsx`.

**Integration and manual checks** (in `make web-dev`, then in the app with `make run`), added to the First_Spec list:

1. Dollhouse from the Lobby, an Office_Floor, the Amenity_Floor and the CEO_Office: ceiling and everything above vanish, the cut edge is clean at the top of the current floor's glass, upper tiers and spire are gone, and C returns with the upper geometry back in the next frame.
2. 20 Dollhouse switches and 20 Theme changes: `window.__interior.counts()` before and after the first switch and after the twentieth. Geometries, textures, programs, scene materials and scene geometries must not grow after the first switch (first theme change builds the second theme's caches).
3. Dollhouse camera: drag, scroll and pinch stay within the bounds, the camera never enters another tower, the blend has no jump, interrupting a blend with C is smooth, Reduce Motion gives an instant switch.
4. Wall_Screen: change an agent's status, add and remove agents in the Dev_Panel, and watch the screen update. With more than 24 agents "+N more" appears.
5. `?theme=halloween` in a plain browser, with and without stored settings.
6. Visual: the interior lit only by the hemisphere and fill light in the Dollhouse (decision 4), the near wall hiding the floor strip at 15°, fins cut open at the top (D5), the horizon ring where the city detail cull ends (decision 5).
7. Frame rate for the three views of Requirement 16.5 with the halloween theme on.
8. World request during a Ride: the radio is disabled, `C` does nothing, and no `office.mode` is sent (watch the console in a browser).

## Decisions to Confirm

These are choices the design made that the requirements did not settle. Each has a default that the design uses.

| # | Decision | Default in this design | Alternative |
| --- | --- | --- | --- |
| 1 | Cut height | At the ceiling underside of the current floor. The ceiling plate is hidden by visibility, the exterior is clipped by the plane. | Cut a little lower so a strip of the ceiling shows. |
| 2 | Amenity row | Row 26, as the requirement says. Row 25 (108.2 to 112.2 m) stays vacant and crosses the tier line. | Row 25 would put the Amenity_Floor's ceiling above the 110.2 m tier line, so it cannot use Plate_1. Not recommended. |
| 3 | Near-wall occlusion | The glass is opaque, so the near wall hides a strip of floor behind it (4.2 m at 40°, 13 m at 15°). Accepted. | Add a cutaway that drops the near half of the current floor's glass. Needs clip planes in the glass shader and is not designed here. |
| 4 | Dollhouse lighting | The frozen sun shadow covers the interior, so only the hemisphere and fill lights light it. Fill stays 0.8 and 0.5 as Requirement 13.8 says. | Add a Dollhouse-only fill boost. Contradicts 13.8 unless that criterion is amended. |
| 5 | City detail cull in the Dollhouse | Unchanged (110 m from the player). Culled trees and tower details show as a ring at the horizon from a high camera. | Widen the cull distance while the Dollhouse is active. |
| 6 | HUD in the Dollhouse | World radio keeps its label. The controls card shows orbit, zoom and "C walk around as you" instead of the pan hint. | Leave the card unchanged. |
| 7 | Edits to First_Spec files that already exist | `types.ts`, `geom.ts`, `dimensions.ts`, `palette.ts` get the additive edits listed under "Changes to existing files". They keep Plate_0 behaviour. | Duplicate the functions under new names (more code, no edits). |
| 8 | Halloween colours | Pumpkin orange is `pink.lerp(yellow, 0.62)`, cobweb is scaled white, stem is dark blue-yellow. No new brand token. | Add an orange brand token (needs Swift, CSS and TS in sync, rule 2 of the project). |
| 9 | Layout coordinates | The two layouts in this document, with assumed footprints for First_Spec types. | Re-tune after the First_Spec kit lands. The validator reports any clash. |
| 10 | Dressing budget | 900 triangles holds only up to 12 desks (896). | Lower the pumpkin to 48 triangles for headroom. |
| 11 | Dollhouse radius meaning | Horizontal distance, so the camera at 60 m and 70° is 165 m above the target. | Cap the camera height or use spherical distance. |
| 12 | Storage format | Raw strings `"on"`, `"off"`, `"default"`, `"halloween"`. | JSON values. |
| 13 | Where the ride gate lives | `mode.ts` imports `interiorSession` from `interiorStore.ts` and `interiorStore.ts` never imports `mode.ts`. | A separate leaf file `interior/session.ts` for the mutable mirror. |
| 14 | Blend in | The ceiling and upper tiers vanish in the same frame as the world request while the camera still starts inside. | Animate the cut upward during the blend. Not in the requirements. |

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Amenity_Floor on Plate_1, row 26 -> the Game Room on Plate_0, row 24 (the office plate's top storey); `plateFor(26)` is Plate_0. `web/src/office/interior/specialFloors.ts`
- Floor surface = row start + `spandrel` -> row start + `grid.slab`. `web/src/office/interior/dimensions.ts`
- Amenity floor content (cafeteria, two meeting rooms, game table, arcade cabinets) -> the Game Room zones (chess, darts, retro, bowling, drawing, sports, a bar). `web/src/office/interior/specialLayout.ts`, `web/src/office/interior/gameRoom.ts`
- CEO office layout (Big_Window on the back face, desk at `(0, -7.4)` facing it, an L of two sofas) -> desk at `(0, 6.7)` facing the lift, the Big_Window on the whole front face, assistant's desk, lounge facing the media wall, meeting room, coffee bar, library. `web/src/office/interior/specialLayout.ts`
- Tablet order `[27, 26, top .. 1, 0]` -> `[27, 26, 28, office floors highest first, 0]`; special names have no level number ("CEO Office, key P"); digits follow the number shown on each button. `web/src/office/interior/tabletEntries.ts`, `web/src/office/interior/tabletKeys.ts`
- Floor_Label "Amenity" -> "Game Room". `web/src/office/interior/specialFloors.ts`
- Lift counter shows the level number -> `levelMark`: "CEO", "Games", "L" or the floor number. `web/src/office/interior/liftCounter.ts`
- Dollhouse camera rig (`dollhouseCamera.ts`, `dollhouseRig.ts`, `clampDollhouseView`, 0.8 s smoothstep blend, camera guard) -> not built; the explore flight goes out to the scene's `OrbitControls` with `DOLLHOUSE` limits (distance 12 to 85 m, polar 8° to 72°, target within 4 m of `dollhouseCenter`). `web/src/office/interior/dollhouse.ts`, `web/src/office/OfficeScene.tsx`, `web/src/office/explore/Explorer.tsx`
- Dollhouse start view pitch 40°, radius 2 x Plate_Radius -> pitch 54°, distance 44 m; orbit target 1.5 m -> 0.8 m above the floor centre. `web/src/office/interior/dollhouse.ts`
- Reduce Motion instant switch for the Dollhouse -> not built. `web/src/office/explore/Explorer.tsx`
- Furniture kit: six types at 200 triangles each -> four types (`executiveDesk`, `wallScreen`, `coffeeTable`, `diningTable`) with budgets in `FURNITURE_TRIANGLES`; no `gameTable` or `arcadeCabinet`. `web/src/office/interior/furniture.ts`
- Per-floor 12,000 triangle budget and its test -> not built. `web/src/office/interior/furniture.ts`
- Wall_Screen roster list (`screenRows`, `rosterStore`) -> the agents dashboard from `hubStore` (`ceo-office-pass`). `web/src/office/interior/WallScreen.tsx`, `web/src/office/interior/dashboardModel.ts`
- Theme store, per-theme palettes, `?theme=` and the Halloween Dressing_Layer -> removed; seasonal decor for the CEO office only (`?season=`, key `polly.ceo.season.v1`). `web/src/office/interior/seasons/season.ts`, `web/src/office/interior/seasons/seasonStore.ts`
- `floorKey(level, seed, theme)` -> `floorKey(level, seed)`. `web/src/office/interior/floorKey.ts`
- Fill light 0.8 / 0.5 by theme -> ambient 0.24 and key 0.7, one palette. `web/src/office/interior/InteriorFill.tsx`
- `palette.ts` the only interior file importing `shared/brand.ts` -> also `screens.ts`, `liftCounter.ts`, `wallScreenCanvas.ts`, `LobbyDecor.tsx`. `web/src/office/interior/`
- Scan test for the new files -> not built. `web/src/office/interior/__tests__/`
- Mode store gate property test (Property 11) -> built. `web/src/office/explore/__tests__/mode.dollhouse.test.ts`

