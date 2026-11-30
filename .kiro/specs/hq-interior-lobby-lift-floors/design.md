# Design Document

## Overview

This design lets the player walk through the HQ front entrance into a lobby, ride a lift, and visit generated office floors. All new code is TypeScript under `web/src/office/interior/`, agent behaviour included; `web/src/office/characters/` keeps the avatar code. No native Swift, backend route or `/ws` message is added.

The design keeps the logic that needs testing in pure modules with no React, Three.js or DOM imports (layout, walkability, camera ray test, desk assignment, floor labels, ride timeline, tablet keys, agent behaviour, path finding, detail culling selection). Thin React Three Fiber components render those results. The existing explore code is reused through two narrow hooks: a `World` object passed to `stepPlayer` and a pluggable ray cast for the follow camera. (An earlier version had a third hook, a lock on the world-view mode. It was replaced by the Dollhouse of `hq-ceo-office-dollhouse-amenity`.)

The values the requirements left to design are resolved in the "Resolved values" table. The code differs from the plan in several places; those are listed first because they change what has to be built.

## Findings in the code

These come from reading `world/city.ts`, `world/colliders.ts`, `world/Buildings.tsx`, `world/towerKit.ts`, `world/glass.ts`, `explore/*` and `characters/*`.

| # | Plan or requirement says | Code says | Effect on the design |
| --- | --- | --- | --- |
| F1 | HQ is 34 × 34 m | `HQ_SIZE = 34`, `w = d = 34`, but the lowest tier is `chamfer(34, 34, 7)`: an octagon with 7 m corner cuts. Straight faces are 20 m, diagonal faces 9.9 m, area 1058 m² instead of 1156 m². | The floor shell is an octagon. Corner zone cells lose a triangle of about 6.7 m legs. |
| F2 | 7 m glass lobby | `LOBBY = 7` in `Buildings.tsx` and `const float LOBBY = 7.0` in `glass.ts` are the **height** of a double-height glazed band. It is not a footprint size. | Lobby ceiling is 7.0 m above the forecourt. Office level 1 starts at 7.0 m. |
| F3 | Floor height unspecified | The facade grid is `floorH = 3.7 + r() * 0.5` with `r = mulberry32(31337)`, which is 4.0472 m for the HQ. The spandrel is 0.12 × floorH = 0.486 m. | Office floors are placed on the facade grid so slab edges line up with the spandrel bands seen from outside. |
| F4 | Entrance exists | `buildSite` builds the "vestibule" as a closed glass box (`walls(glass, rect(6.4, 3.3, 0, half + 0.65), 0, 3.4, ...)`) with no opening. It reaches 1 m **inside** the tower (z 16.0 to 19.3, the wall is at z = 17). The tier wall, the 0.55 m granite base course and its top cap are continuous across the front. | The HQ geometry must be changed to create a doorway. This is the one place where outdoor output changes. See F9. |
| F5 | Lobby floor | `buildLobby` emits a closed granite block `0 to 0.55` **with a top cap over the whole footprint**, and a head band block at `6.85 to 7.45` with a cap. The cap at 0.55 m would cover an interior floor. | For the HQ the base course is emitted as walls only (no cap), with the doorway cut. The head band cap sits inside the level 1 slab and is harmless. |
| F6 | Tower collision | `Buildings.tsx` registers the merged `glass` and `solid` meshes with `addCollider`. `movement.ts` probes them with `raycastBuildings` at 0.4 m and 1.3 m. `walkable.ts` rejects `\|lx\| < w/2 + 0.4` and `\|lz\| < d/2 + 0.4` (17.4 m). | The porch (z 17 to 19.3) is **outside** the outdoor footprint test, so the outdoor rules need no exemption. The glass mesh blocks the porch until the doorway is cut. Indoors, movement uses an interior `World` with no ray probes. |
| F7 | Glass seen from inside | `glass.ts` has no `side` setting, so the curtain wall is front-face only and is invisible from inside. | Windows need no pane geometry. The shell only draws mullions and sills. The city, fins and spire stay visible. |
| F8 | Shadows | `<Canvas shadows="soft">` with one 4096² directional light. `Buildings.tsx` already toggles `gl.shadowMap.autoUpdate` around probe renders and restores the previous value. Tier caps and the head band cast shadows over the whole footprint. | Freezing the map while inside is one assignment. The frozen map puts the whole interior in sun shadow, so interior surfaces, agents and the player are shaded consistently. |
| F9 | Requirements 3.4 and 18.6: outdoor output unchanged while inactive | The entrance requires new geometry in `towerKit.ts` and `Buildings.tsx`, so the outdoor view of the HQ front changes (a doorway appears). | Requirements 3.4 and 18.6 need a one-line exception for the HQ entrance geometry. Every other added hook leaves outdoor output unchanged. |
| F10 | `Department` has five values | `appearance.ts` has `Department = ceo \| support \| inbox \| marketing \| research \| design \| engineering`. `Crowd.tsx` demo agents include `engineering`. | The interior defines `OfficeDepartment` as the five product departments and does not import `Crowd`. |
| F11 | Agents change status | Nothing in the code or the requirements says what changes a status. Requirement 17.5 and 17.6 need a trigger. | The Agent_Roster gets a small demo ticker and the Dev_Panel gets per-agent status buttons. |
| F12 | `Character` | `Character.tsx` clones materials with `prepareMaterial` and never disposes them. It sets `castShadow` and `receiveShadow` on every mesh. | Requirement 8.3 needs `Character` to dispose its cloned materials on unmount (see Components). |
| F13 | Mouse look | `attachMouseLook` hides the cursor and disables HUD pointer events while looking, and claims `Escape`. | The tablet calls `releaseMouse(true)` when it opens and `armMouseLook()` when it closes without `Escape`. |
| F14 | Entrance threshold | Requirements define it on the facade. | The threshold is the plane `z = 19.0` in HQ-local coordinates, inside the front opening of the porch. See "Resolved values". |

## Resolved values

| Item | Value | Reason |
| --- | --- | --- |
| Entrance clear width | **4.0 m** (`\|x\| <= 2.0`), clear height 3.4 m | The body radius is 0.32 m and the walkability margin is 0.4 m, so the centre path is 3.2 m wide. That is 5 body widths, enough to pass without sliding and to keep the 5-ray camera bundle (±0.24 m) clear. The porch glass is 6.4 m wide, so 1.2 m sidelights remain on each side. |
| Entrance_Threshold | Plane `z = 19.0`, `\|x\| < 2.0` (HQ-local, +z toward the plaza) | 0.3 m inside the porch front opening. The tower footprint test ends at 17.4 m, so both the outdoor and the interior world accept positions around this plane. |
| Detail_Cull_Distance | **110 m** from the Player_Character | The plaza radius is 50 m and the first ring of lots starts at `INNER = 70` m. 110 m keeps the plaza trees, the plaza and the near lot sites. The player stays within 17 m of the HQ centre, so the cull circle is about 93 to 127 m from the HQ centre. |
| Cull update rule | Recompute when the player has moved more than 5 m since the last pass | Avoids per-frame work. Positions inside the HQ change by at most 34 m. |
| Furniture triangle budget | Per type in `FURNITURE_TRIANGLES` (`furniture.ts`) for the code-built kit pieces, for example desk 1,900, chair 1,950, monitor 800, meeting table 1,900, kitchen counter 1,200, plant 150. Detailed model pieces come from `modelKit.ts`. | Worst case: 12 desks, 12 desk chairs, 12 monitors, 12 meeting chairs, 4 sofas, 4 counters, 12 plants, 2 tables is about 9.8k, plus 1.3k for the shell. |
| Interior_Camera_Settings | distance **3.0 m**, pitch **22°** (outdoor 4.4 m, 11°) | Camera height is 1.55 + 3.0 sin 22° = 2.67 m. Ceiling clear height is 3.56 m, so the 0.24 m bundle plus the 0.3 m gap fit. |
| Camera blend | **0.6 s**, smoothstep on distance and pitch | Requirement 4.5. |
| Ride_Duration | 3.0 s: close 0 to 0.5, travel 0.5 to 2.5, open 2.5 to 3.0 | Requirement 7. |
| Ride camera | distance 1.9 m, pitch 14° | Keeps the player in view inside the 3.0 m cabin. |
| `HQ_SEED_DEFAULT` | 1000 | Any integer. Slider range 0 to 9999. |
| `MAX_LEVEL` | (Removed: office levels have no top; 26, 27 and 28 are named floors and office levels go on at 29, see `officeLevels.ts`) 25 | Floor 25's ceiling is at 108.2 m, below the first setback at 0.58 × 190 = 110.2 m, so every floor uses the same octagon. |
| Lobby choice (Req 8.5) | **Keep mounted and hidden** outdoors, warmed, and shown near the HQ (`Interior.tsx`, `approach.ts`) | Shell and kit geometries and materials are module-level and shared, so a mount only allocates instance buffers. That keeps entry within one frame and makes disposal safe. |
| Modules | `web/src/office/interior/*` (see Components), `agentBehavior.ts` and `InteriorAgents.tsx` included | Requirement 18.3. |

## Architecture

### Coordinate frames and heights

Interior code works in **HQ-local** coordinates: origin at the tower centre, +z toward the plaza (the front), +x to the right when facing -z. `toLocal` and `lotPoint` in `explore/walkable.ts` and `world/city.ts` convert from and to world coordinates using `LOTS[0].ry` (1.2208 rad, so the front faces avenue 0 at 0.35 rad).

The whole interior is a single `<group position={[hq.x, 0, hq.z]} rotation-y={hq.ry}>`, so shell, furniture and agents are authored in local coordinates. The player stays in world coordinates; helpers convert.

Heights above `baseY = LOTS[0].baseY` (4.25 m):

| Level | Floor surface | Ceiling underside | Clear height |
| --- | --- | --- | --- |
| 0 (Lobby) | `baseY + 0.02` | `baseY + 7.0` | 6.98 m |
| n ≥ 1 | `baseY + 7.0 + (n - 1) * 4.0472 + 0.4857` | `baseY + 7.0 + n * 4.0472` | 3.56 m |

The 0.02 m skin keeps the lobby floor above the forecourt paving at `baseY` (no z-fighting) and is below the 0.32 m step limit. Office floors start 0.4857 m above each row start because the facade shader draws an opaque spandrel of that height there.

### Module map

```mermaid
flowchart LR
  subgraph pure[Pure modules, Node-testable]
    layout[layout.ts layoutFloor]
    lobby[lobby.ts lobbyLayout]
    walk[interiorWalkable.ts]
    ray[interiorRay.ts]
    nav[nav.ts findPath]
    assign[assignment.ts]
    label[floorLabel.ts]
    ride[ride.ts]
    tkeys[tabletKeys.ts]
    cross[entrance.ts]
    behave[characters/agentBehavior.ts]
    cull[world/detailCullCore.ts]
  end
  subgraph stores[Stores with useSyncExternalStore]
    istore[interiorStore.ts]
    dstore[deskStore.ts]
    roster[roster.ts]
  end
  subgraph r3f[React and R3F]
    runtime[InteriorRuntime.tsx]
    floor[FloorInterior.tsx]
    kit[FurnitureKit.tsx]
    shell[FloorShell.tsx]
    lift[Lift.tsx]
    agents[characters/InteriorAgents.tsx]
    tablet[Tablet.tsx]
    dev[DevPanel.tsx dev only]
  end
  subgraph existing[Existing explore code]
    explorer[Explorer.tsx]
    mode[mode.ts]
    fcam[followCamera.ts]
    mov[movement.ts stepPlayer]
  end
  layout --> walk
  lobby --> walk
  layout --> ray
  walk --> nav
  nav --> behave
  assign --> dstore
  roster --> dstore
  label --> tablet
  ride --> runtime
  tkeys --> tablet
  cross --> runtime
  istore --> runtime
  dstore --> floor
  floor --> kit
  floor --> shell
  floor --> lift
  floor --> agents
  runtime --> explorer
  runtime --> mode
  walk --> explorer
  ray --> fcam
  explorer --> mov
```

### Per-frame flow

`InteriorRuntime` is mounted inside the Canvas next to `Explorer`. It reads `playerPose` (already exported from `Explorer.tsx`) and keeps its own previous position, so its frame order relative to `Explorer` does not matter.

1. **Threshold.** If Explore_Mode is active and no flight runs, `entranceCrossing(prev, cur, active, level)` returns `"enter"`, `"exit"` or `null`. On `"enter"`: set `active = true`, `level = 0`, freeze shadows, apply the detail cull, start the camera tween to the interior settings. On `"exit"` (only from level 0): reverse all of that.
2. **Cabin zone.** If active and no ride runs, test `(lx, lz)` against `liftFrame(level).cabinZone`. The tablet opens when the player is inside and not dismissed. It closes when the player leaves.
3. **Ride.** If a ride runs, advance its clock by `dt`, sample `rideSample`, drive the door and the counter, swap the level at the start of the travel phase, hold at 2.5 s until the destination is ready, then complete.
4. **Cull.** While active, call `detailCull.update(px, pz)`.

`Explorer.tsx` then reads the shared session on its next frame: which `World` to step (`realWorld` or the interior world), whether input is locked, a pending `place` or `glide` request, and which camera target to tween to.

### Ride sequence

```mermaid
sequenceDiagram
  participant U as User
  participant T as Tablet
  participant S as interiorStore
  participant R as InteriorRuntime
  participant E as Explorer
  participant F as FloorInterior
  U->>T: select floor 5 (click or key 5)
  T->>S: startRide(5)
  S-->>T: tablet hidden
  R->>E: lock input, glide to stand point, camera to ride rig
  Note over R: 0.0 to 0.5 s doors close
  R->>S: setLevel(5) at 0.5 s
  S->>F: unmount level 2, mount level 5
  R->>E: place player at stand point on floor 5
  Note over R: 0.5 to 2.5 s counter ticks, ding per tick
  R->>S: wait here until floor 5 is ready
  Note over R: 2.5 to 3.0 s doors open
  R->>S: complete, clear New badge, dismiss tablet
  R->>E: unlock input, camera to interior settings
```

## Components and Interfaces

### Changes to existing files

Only additions and narrow hooks. Outdoor output is unchanged except the HQ doorway (F9).

| File | Change |
| --- | --- |
| `world/hqGrid.ts` (new) | `HQ_SEED = 31337`, `HQ_GRID = { lobbyH: 7, floorH, spandrel, slab }`, computed by replaying `mulberry32(HQ_SEED)` twice exactly as `buildTower` does. Imports only `noise.ts`, so Node can load it. |
| `world/city.ts` | `seed: HQ_SEED` instead of the literal 31337. |
| `world/towerKit.ts` | `walls(...)` gets an optional last parameter `openings?: WallOpening[]` with `WallOpening = { edge: number; center: number; width: number; top: number }` (`center` is a fraction along the edge, `width` in metres, `top` the opening height). For an opened edge it emits the left piece, the right piece and a header from `top` to `y1` (none when `top >= y1`). `u` stays continuous along the edge. With no openings the output is byte-identical. |
| `world/Buildings.tsx` | For `hq` only: (1) vestibule is `rect(6.4, 2.3, 0, half + 1.15)` (flush with the facade at z = 17) with openings `{edge: 0, center: .5, width: 7, top: 3.4}` (removes the back edge) and `{edge: 2, center: .5, width: 4, top: 3.4}` (front doorway); the roof block becomes `rect(6.8, 2.5, 0, half + 1.25)`; the header bar `k.box(0, 2.3, half + 2.32, 6.4, ...)` is skipped. (2) Tier 0 `walls(...)` gets `{edge: 4, center: .5, width: 4, top: 3.4}` (edge 4 is the +z face of `chamfer`). (3) `buildLobby` emits the base course as `walls(...)` only, with the same opening on edge 4. (4) A dev-only warning if the drawn `floorH` or `spandrel` differ from `HQ_GRID`. (5) Each non-HQ lot's `solid` and `lights` meshes register with `detailCull`. |
| `world/Trees.tsx`, `world/Vegetation.tsx` | One call to `useDetailCull(ref, items, radius)` in the instance components. |
| `world/Roads.tsx` | Each road mesh registers with `detailCull.registerObject` using its bounding sphere. |
| `world/detailCull.ts` (new) | Registry plus `useDetailCull`. Wraps `detailCullCore.ts`. |
| `explore/mode.ts`, `explore/Hud.tsx` | No change in this spec. A request for the world view inside the HQ is the Dollhouse, defined in `hq-ceo-office-dollhouse-amenity`. |
| `explore/followCamera.ts` | `clearDistance(from, d, maxDist, world?)` and `shoulderPivot(head, yaw, out, cast?)` take an optional `RayWorld = { cast(ox, oy, oz, dx, dy, dz, maxDist): number; terrain: boolean; towers: boolean }`. Default is the current behaviour (BVH cast, tower prisms, terrain march). |
| `explore/Explorer.tsx` | (a) `const world = interiorSession.active ? interiorWorld : realWorld` passed to `stepPlayer`. (b) `input = NO_INPUT` while `playerControl.locked`. (c) Consume `playerControl.place` (teleport) and `playerControl.glide` (move to a point over a given time). (d) Camera rig tween between outdoor, interior and ride targets; `clearDistance` uses the interior `RayWorld` while active. (e) `onFocus` resets to `interiorRig(yaw)` when active. (f) Mouse look is inactive while `playerControl.locked`. Export `playerControl`. |
| `explore/walkable.ts`, `explore/movement.ts`, `explore/input.ts` | No change. |
| `characters/Character.tsx` | Add a cleanup effect that disposes the materials cloned in `rig` (not textures; the glTF cache owns them). |
| `OfficeScene.tsx` | Mount `<InteriorRuntime/>`, `<Interior/>` and an always-present `<InteriorFill/>` ambient light (intensity 0 outdoors) inside `IslandWorld`. Mount `<Tablet/>` after `<Hud/>`. Mount `<DevPanel/>` only in dev. |
| `web/package.json` | Dev dependencies `vitest` and `fast-check`; script `"test": "vitest --run"`. |

### New modules under `web/src/office/interior/`

**`dimensions.ts`** (pure). All numbers in the tables above: `GLASS_HALF = 17`, `GLASS_DIAG = 27`, `WALL_INSET = 0.1`, `BODY_RADIUS = 0.3` (`BODY_MARGIN` is a deprecated alias), `CELL_LINES = [-16.9, -4.5, 4.5, 16.9]`, `ENTRANCE`, `ENTRANCE_THRESHOLD_Z = 19.0`, `FLOOR_H`, `LOBBY_H`, `floorY(level, baseY)`, `ceilingY(level, baseY)`, `INTERIOR_CAM`, `RIDE_CAM`, `HQ_SEED_DEFAULT`, `DETAIL_CULL_DISTANCE`.

**`layout.ts`** (pure). `layoutFloor(seed: number, level: number): FloorLayout`. Throws `RangeError` for a level that is not an office level (`isOfficeLevel`) or a seed that is not an integer. The generator is `mulberry32(Math.imul(seed, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b))`. `layoutFor(level, seed)` calls `layoutFloor(seed + level, level)`, so one seed gives the whole building.

Algorithm:

1. Cells `c{col}{row}`, col 0 = -x, row 2 = +z (front). The 9 cell rectangles come from `CELL_LINES` and are the same for every seed and level. The Core sits in the back cell `c10` (`liftFrame.ts`); the centre cell `c11` is the Commons. A 1.8 m ring corridor runs round the centre square (`RING = 6.3` from the tower centre) and 2 m corridors run out to the glass between the cells, so every module is reached the same way whatever the seed picks.
2. Every module is written once in a **cell frame**: `u` across the cell, `v` outward from the tower centre. A cell's frame is the HQ-local frame turned by `q` quarter turns about the tower centre (`x = c u + s v`, `z = -s u + c v`), and a placement's `rot` gains `q`. The four edge cells (`c12`, `c21`, `c10`, `c01` with `q = 0..3`) share one design box `u in [-4.3, 4.3]`, `v in [6.3, 16.3]`; the four corner cells (`c22`, `c20`, `c00`, `c02`) share the box `[6.3, 13.0]^2`, which clears the chamfer.
3. `c10` (back middle, in front of the lift doors) is always the **arrival** area: the aisle `|x| < 1.6` stays clear from the doors to the ring corridor with a rug in it, and either a sofa or a pair of armchairs on each side, framed by two tall plants. `c11` gets a seeded Commons (a lounge, a communal table or a coffee island).
4. The other seven cells get, shuffled with the generator: two **work areas** on two of the three outer edge cells (`c21`, `c12`, `c01`), the **kitchen**, a glass **meeting** room, and three different picks from lounge, focus booths, library corner or a second meeting room.
5. Work area: one pod of two rows of desks back to back, 2 desks per row (4 seats), parallel to the glass. Each desk has a chair 0.82 m behind its centre and a monitor 0.18 m ahead facing the chair. Beside it a space wall with a screen, and by the window a talk nook (two armchairs across a low table); a floor seats 8 (`DESKS_PER_FLOOR`).
6. Kitchen: counters and a fridge along the glass, an island with stools, dining tables with chairs. Meeting: a freestanding glass room (framed glass walls, `partition` and `glass` blockers 2.6 m high) with its door toward the Core, a table for eight and a whiteboard. Lounge, focus and library: sofas, armchairs, coffee tables, rugs, booths, shelves and plants.
7. Desks are numbered through the pods nearest the lift first (`c01, c21, c12`), `L{level}-D{nn}` from 1.
8. **Spots** for idle agents: every sofa seat, armchair, meeting and dining chair (`sit`, with its seat height) and the kitchen counters (`stand`). Each gets an approach point: the first of in front, either side or behind that is walkable and reachable from the lift; a spot with none is dropped.
9. `walkable.blockers` are the Core pieces, the glass walls and every furniture footprint, in generation order.

Reachability (for spot approaches and validation) rasterises the blockers onto a 0.2 m grid once and flood-fills from the lift alcove, so a floor builds in about 2 ms. `validateOfficeLayout(layout)` returns a list of violations (outside the floor, over the Core or the arrival aisle, overlapping footprints, zone counts, two desk pods and 8 desks, two talk nooks, the Commons, unique ids, every desk approach and spot reachable). It is the oracle for the layout properties and runs as a development assertion through `layouts.validateLayout`.

**`lobby.ts`** (pure). `lobbyLayout(): FloorLayout` with `level: 0`: one reception desk at `(-9, 10.5)`, a waiting lounge facing a media wall, a clear walkway to the lift, a reading lounge and a coffee point in front of bookshelves, two window lounges either side of the Core, planters and tall plants, no partition wall, the Core, and `walkable.extensions` for the entrance corridor `x in [-2.4, 2.4]`, `z in [16.0, 20.3]` with jamb blockers at `\|x\| in [2.0, 3.2]` on the facade line `z = 17` and on the porch front line `z = 19.3`.

**`interiorWalkable.ts`** (pure). `isInteriorWalkable(x, z, level, seed, radius = BODY_RADIUS): boolean`. Inside the wall octagon (inset 0.1 m) shrunk by `radius`, or inside an extension rectangle, and at least `radius` from every blocker (a round body, so blocker corners are rounded). Layouts come from a memo keyed `(seed, level)`; this is not an observable side effect. `nearestWalkable(x, z, level, seed)` spirals outward on a 0.25 m grid up to 10 m and falls back to the Lift_Lobby centre.

**`interiorRay.ts`** (pure). `interiorCast(layout, ox, oy, oz, dx, dy, dz, maxDist): number` returns the distance to the first of: wall octagon (vertical planes), floor plane, ceiling plane, or any blocker box (`rect` extruded to `height`). Slab tests only, no Three.js. `interiorRayWorld(level, seed)` adapts it to `RayWorld` and transforms world rays into HQ-local space.

**`entrance.ts`** (pure). `entranceCrossing(prev, cur, active, level): "enter" | "exit" | null` where `prev` and `cur` are HQ-local `[x, z]`. `"enter"` when `!active`, the segment crosses `z = 19.0` toward -z and the crossing point has `\|x\| < 2.0`. `"exit"` when `active`, `level === 0`, and the segment crosses toward +z at `\|x\| < 2.0`.

**`nav.ts`** (pure). `findPath(layout, from, to): [number, number][] | null`: the floor is rasterised once per layout into a 0.25 m grid (wall octagon and every blocker grown by `NAV_MARGIN = 0.32`, a little under the player's 0.4 m). A* with eight neighbours, no corner cutting and an octile heuristic, then the path is pulled tight with grid line of sight (`clearLine`), so agents walk straight across open floor and turn at corners. The first point is `from` and the last is `to`.

**`ride.ts`** (pure).

```ts
export const RIDE = { duration: 3.0, close: 0.5, travelEnd: 2.5 } as const;
/** The levels the counter shows after `from`, ending at `to`: the listed entries between them, then `to`. */
export function ridePath(entryLevels: readonly number[], from: number, to: number, rank?: (level: number) => number): number[];
export const tickTimes = (steps: number): number[] =>
  Array.from({ length: steps }, (_, i) => 0.5 + (2.0 * (i + 0.5)) / steps);
export type RideSample = {
  phase: "closing" | "travel" | "opening" | "done";
  door: number;        // 0 closed .. 1 open
  counter: number;     // level shown
  ticks: number;       // ticks passed so far
};
export function rideSample(from: number, path: readonly number[], t: number, reduceMotion: boolean): RideSample;
/** Advances a ride clock. Holds at 2.5 s while `ready` is false. */
export function rideAdvance(t: number, dt: number, ready: boolean): number;
```

With `reduceMotion`, `door` is 0 for `t < 2.5` and 1 afterwards (instant close and open); phases and ticks are unchanged.

**`tabletKeys.ts`** (pure). `tabletKey(ev, entries, editableFocus): { action: TabletAction | null; handled: boolean }` where `TabletAction = { kind: "select"; level: number } | { kind: "close" }`, matched by `KeyboardEvent.code`. Digits `0` to `9` select the entry whose shown number (`key`) is that digit, or give no action when none exists or an editable element has focus. `Escape` closes.

**`tabletState.ts`** (pure). Reducer for `{ inZone, dismissed, ride, shown }` with events `enterZone`, `leaveZone`, `dismiss`, `rideStart`, `rideDone`. Rule: `shown = inZone && !dismissed && !ride`; `dismissed` is set by `dismiss` and `rideDone`, and cleared by `leaveZone`.

**`assignment.ts`** (pure). See Data Models for types.

```ts
export function assignDesks(
  prev: DeskState, roster: readonly AgentSpec[],
  layoutOf: (level: number) => FloorLayout, pinLevel: number,
  teamSeats?: Readonly<Record<string, DeskId>>,
): DeskState;
export function activeFloors(state: DeskState, pinLevel: number): number[]; // floor 1, every used level, the pin; lowest first
export const clearBadge: (state: DeskState, level: number) => DeskState;
```

`assignDesks` runs, in order:

1. **Normalise.** Drop entries for agents not in the roster. Drop entries whose Desk_Id does not parse, is not on an office level, or is not in `layoutOf(level).desks`. Team agents sit at their `teamSeats` first, and an agent's own `desk` (from its backend record) comes before an earlier assignment. For duplicates keep the earlier agent in roster order.
2. **Place unassigned agents** in roster order, using the rule in Requirement 14.1:
   a. Among Active_Floors from the lowest, among desk pod cells (in cell order) that already hold an agent of the same department, the free desk with the lowest ordinal.
   b. Else the free desk with the lowest ordinal on the lowest Active_Floor that has one.
   c. Else the lowest ordinal desk on the lowest office level nobody uses (`lowestFreeOffice`); mark the floor in `newFloors`. There is no top floor.
3. **Prune.** Remove from `newFloors` every level that is no longer an Active_Floor.

`pinLevel` is the player's current office level (0 if none, `pinLevelFor`); it keeps a floor the player stands on (Requirement 15.8) and the store re-runs when it changes.

**`floorLabel.ts`** (pure). `floorLabel(level, roster, assignment, names?, floors?): string`. Level 0 gives `"Lobby"` and a special floor its name. A team's floor gives the team's name (`names`); every other office floor is "Open office", then "Open office 2" and on, counted among the Open office floors that exist.

**`roster.ts`**. `OfficeDepartment`, `AgentSpec = { id, name, department, harness, status }`, `DEMO_ROSTER`, 8 sample agents for tests (ids `agent-ava` to `agent-hal`; departments: support ×2, marketing ×2, research ×2, inbox, design; four busy, four idle); the live roster starts empty and is filled from the backend (`agents/rosterSync.ts`). `rosterStore` with `add`, `replace`, `upsert`, `remove`, `removeLast`, `setStatus`, and a ticker that flips one random agent's status every 20 to 40 s while `document.hidden` is false (F11).

**`deskStore.ts`**. Store with `get`, `subscribe`, `useDeskState()` using `useSyncExternalStore`, following `characters/store.ts`. State `DeskState` is read from `localStorage["polly.interior.desks.v1"]` through `parseDeskState` (pure, total, in `deskStore.ts`; there is no separate `deskState.ts`) and written synchronously on every change inside `try/catch`. It subscribes to `rosterStore`, `interiorStore.seed` and `interiorStore.level` and re-runs `assignDesks` on each change. `clearBadge(level)`.

**`interiorStore.ts`**. `{ active, level, seed, ride: { from, to } | null, tablet: TabletState, ready: Record<number, boolean> }` with `get`, `subscribe`, `useInterior()`, and actions `enter`, `exit`, `setLevel`, `startRide`, `finishRide`, `markReady`, `setSeed`. A separate mutable `interiorSession = { active, level, seed, cameraTarget }` mirrors the fields the per-frame code reads, to avoid allocations.

**`palette.ts`**. The module that maps interior surface roles to colours (`paletteFor()`), with the material colours as hex values and the brand colours as accents. The office is off-white walls and ceiling, warm oak, black metal, and one accent colour per kind of room on a single feature wall. (Removed: the Halloween mapping and `setPalette`; the Themes were removed, and seasons dress the CEO office only.)

**`floorTextures.ts`**. Floor finishes from photographed CC0 texture sets (Poly Haven, ambientCG) as KTX2: honed Carrara for the lobby, light oak for the office floors, smoked oak herringbone for the CEO office, and the patches of `floorZones.ts`. The floor caps' UVs are HQ-local metres, so each texture repeats every `tile` metres.

**`FloorShade.tsx`**. Baked contact shadows: a transparent plane just above the floor and rugs with a canvas of soft patches under every piece of furniture and along the foot of the walls, the Core and the glass, drawn from the layout once per mount (the sun is blocked by the tower and the interior lights cast no shadows).

**`furnitureKit.ts`**. Every type built from parts grouped by surface (oak, metal, fabric, ...), one merged `BufferGeometry` per surface with UVs in metres and a shared material per surface (`surfaces.ts`); types with a detailed model come from `modelKit.ts`. Geometries and materials are module-level and never disposed. `buildInstanceGroups(layout): { type; matrices: number[][] }[]` is pure and groups placements by type.

**`FurnitureKit.tsx`**. Renders one `<instancedMesh>` per entry of `buildInstanceGroups`, sets matrices in a layout effect and calls `dispose()` on unmount (instance buffers only).

**`FloorShell.tsx`**. Shared geometries built once: floor plate and ceiling plate (octagon caps), Core blocks, cabin walls, and an instanced mullion post every 1.8 m along the glass line (matches `panelW = 1.8` for the HQ), 0.12 m sills. No glass pane (F7). The lobby variant uses the 7 m ceiling and adds the porch jambs.

**`Lift.tsx`**. Cabin trim, two door leaves that slide into the jambs (`door` from `interiorSession`), and the floor counter (`▲ 3`): lit digits on black glass from a canvas texture (`liftCounter.ts`), on depth-tested display faces over the doors outside and inside, on a hall station beside the doors and on the cabin's displays, so the player and the walls hide it like any other surface. Calls `ding()` on each tick.

**`ding.ts`**. Lazily creates one `AudioContext` on the first call (always inside a user gesture: a tablet click or key), plays a 0.12 s decaying 880 Hz tone, and swallows every error including a suspended or blocked context.

**`Interior.tsx`** (with `FloorInterior` inside it). Outdoors only the lobby is mounted, hidden and warmed. `FloorInterior key={floorKey(level, seed)}` mounts shell, kit, lift and `<InteriorAgents/>`; visited floors stay mounted and hidden within the Floor_Cache budget (`floorCache.ts`, from `office-performance-and-feel`). A `ReadyProbe` sits in the same `<Suspense>` boundary as the agents and calls `markReady(level)` from an effect, so it only runs after the agents have loaded. An error boundary around the agents also calls `markReady`, and a 5 s timer does too, so a failed model load cannot hold the doors shut.

**`InteriorRuntime.tsx`**. The per-frame logic above. Also: `useEffect` on `active` sets `gl.shadowMap.autoUpdate = !active` and, when leaving, `gl.shadowMap.needsUpdate = true`; enables the fill light; calls `detailCull.apply/restore`.

**`InteriorFill.tsx`**. A warm `<ambientLight>` and a soft `<directionalLight>` from almost straight above (no shadows), both always mounted, intensities tweened between 0 (outdoors) and 0.24 and 0.7 inside with the camera blend. The light count never changes, so no material recompiles on entry. `FloorShell` adds linear light fixtures in rows 2.4 m apart (`shellFinish.ts`).

**`Tablet.tsx`** and **`tablet.css`**. Rendered after `<Hud/>`. Shows when `tablet.shown`. Lists one `<button>` per entry (highest first, Lobby last). Accessible name `Floor 3, Open office`, plus `, new` and `, current floor` when they apply. The current floor also shows the text "You are here" and a filled marker. A "New" badge shows on flagged floors. It is drawn as a brushed stainless lift panel: a black glass display in lit amber and a chrome push button per floor, with its own colour variables (`--steel`, `--engrave`, `--lit`) set as hex values in `tablet.css`. On open it calls `releaseMouse(true)`; on close without `Escape` it calls `armMouseLook()`. A capture-phase `keydown` handler on `window` runs `tabletKey`, calls `preventDefault()` for the digit, `Enter` and `Escape` keys it handles, and also blocks `Space` on a focused tablet button so a jump cannot activate it. Buttons call `blur()` after a pointer click.

**`DevPanel.tsx`** (dev only). Loaded with `const DevPanel = import.meta.env.DEV ? lazy(() => import("./DevPanel")) : null`, so the production build drops it. Seed slider 0 to 9999, add and remove agent buttons, per-agent status buttons. Inputs are normal `<input>` elements, so `isEditable` in `input.ts` already makes explore ignore movement keys for them (Requirement 12.8). It also exposes `window.__interior` with `renderer.info.memory` counts for the resource check.

### Agents

The agent modules live in `interior/` with the rest of the HQ; `characters/` keeps the avatar code they use.

**`agentBehavior.ts`** (pure). `AgentBrain`, one per agent on the mounted floor, with `pose { x, z, yaw, y }` (y is the seat height when seated) and `clip`. Phases: `rest` (sitting or standing at a target until a time), `rise` (0.7 s from a seat to its approach), `walk` (along a `findPath` path at 0.98 m/s, turning at 5.5 rad/s) and `settle` (0.7 s from the approach into the seat or onto the spot). Targets: the agent's desk, a spot of the layout, or a colleague's desk approach (standing, talking). A busy agent rests at its desk indefinitely; turning busy sends it back within 3 s. In the app every agent is kept busy at its desk in every state (`bodyFor` in `agents/stateBody.ts`), so the idle wandering below is not used. An idle agent picks a free spot (60 %), a colleague to visit (22 %) or its own desk for a while. Seats and visits are claimed through a per-floor `createClaims()` so two agents never share one. Brains start in place (busy at the desk, idle somewhere around the floor) without walking, seeded by `mulberry32(hash(id:level))`.

**`InteriorAgents.tsx`**. For each roster agent whose Desk_Id is on this level, a `<Character>` driven by its brain: the group is moved every frame without a re-render, React only hears about clip changes, and a seated agent is lowered or raised from the sit clip's 0.47 m seat to the actual seat. Name tags show the harness colour, the name and Working or Idle. The lobby gets a receptionist behind the desk who waves when the player comes within 5.5 m. The agents sit in the same `<Suspense>` as the `ReadyProbe`, behind an error boundary that marks the floor ready, so a failed load never holds the lift doors. `Character` frees its cloned materials on unmount.

**`roster.ts`** gains `startStatusTicker()`, which flips one random agent between busy and idle every 20 to 40 s while the page is visible.

### Lobby, directory and dressing

**`LobbyDecor.tsx`**. A bulkhead over the lift alcove carrying the Polly wordmark with a brass edge and a light strip. The lobby layout (`lobby.ts`) has a welcome rug, the directory kiosk, planters along the glass, tall plants either side of the lift, the reception, a waiting lounge and reading corners in front of bookshelves.

**`Directory.tsx`**. The kiosk's screen: the whole building as the tablet lists it, with each floor's departments, head count and busy count (`floorSummary` and `floorDetail` in `floorLabel.ts`), redrawn on a canvas only when the roster, the desks or the floor list change.

**`dressing.ts`** (pure) and **`DressingLayer.tsx`**. (Removed: deleted with the Themes.) Halloween only: a pumpkin on every desk, executive desk and reception counter, a bigger one beside every tall plant, and cobwebs in the ceiling corners of the curtain wall and the Core, as two instanced meshes.

### World objects passed to existing code

```ts
// interior/interiorWorld.ts
export const interiorWorld: World = {
  isWalkable: (x, z) => { const [lx, lz] = toLocal(x, z); return isInteriorWalkable(lx, lz, interiorSession.level, interiorSession.seed); },
  groundHeight: () => floorY(interiorSession.level, HQ.baseY),
  // no `blocked`: furniture and walls are already in isWalkable
};
```

`stepPlayer(s, input, dt, yaw, interiorWorld)` then needs no change. The step rise is always 0, so the 0.32 m step rule never triggers.

### Detail culling

`world/detailCullCore.ts` (pure): `selectVisible(centers: Float32Array, n: number, px, pz, dist, radius): Uint32Array` returns the indices to keep (those with `max(0, hypot(x - px, z - pz) - radius) <= dist`). `world/detailCull.ts` holds the registry:

- `registerObject(object, x, z, radius)` toggles `object.visible`.
- `registerInstances(mesh, xz, radius)` keeps a master copy of `instanceMatrix` and `instanceColor` on first apply, writes the kept instances to the front of the buffers, sets `mesh.count`, and flags the attributes for upload. `restore()` copies the master back, sets `count = N` and shows every object.
- `apply(px, pz)`, `update(px, pz)` (5 m rule), `restore()`.

Terrain, water, sky, the HQ and every lot's glass shell are never registered, so the skyline and ground stay visible. For non-HQ lots only the `solid` and `lights` meshes (street furniture, roofs, fins) are registered. All sit inside `DETAIL_CULL_DISTANCE = 110`.

### Prewarm

The lobby stays mounted, hidden and warmed while outdoors, and is shown near the HQ (`Interior.tsx`, `approach.ts`), so the walk-in builds nothing. This compiles the shader programs for the kit material, the shell material and `Character` materials before the first entry. If `compileAsync` skips hidden objects on some three.js versions, the manual performance check in the Testing Strategy catches a first-entry hitch.

## Data Models

```ts
export type Rect = { x0: number; z0: number; x1: number; z1: number };         // HQ-local metres
export type GridCellId = "c00" | "c10" | "c20" | "c01" | "c11" | "c21" | "c02" | "c12" | "c22";
export type CellId = GridCellId | SpecialZoneId;                                // special floors name their zones
export type ZoneType = "open" | "kitchen" | "meeting" | "deskPod" | /* lounge, focus, library, arrival, commons, special types: types.ts */ string;
export type FurnitureType =
  | "desk" | "chair" | "monitor" | "meetingTable" | "sofa" | "kitchenCounter" | "plant" | "receptionDesk" | /* and many more: types.ts */ string;
export type DeskId = `L${number}-D${string}`;                                     // "L3-D07"

export type Placement = {
  type: FurnitureType;
  x: number; z: number;
  rot: 0 | 1 | 2 | 3;            // quarter turns about +y; yaw = rot * PI / 2
  cell: CellId;
  footprint: Rect | null;        // null for items that sit on another item (monitor)
  height: number;
};

export type Desk = {
  id: DeskId; ordinal: number; cell: CellId;
  x: number; z: number; rot: 0 | 1 | 2 | 3;
  seat: [number, number];        // chair centre
  approach: [number, number];    // 0.9 m behind the chair
  facing: number;                // yaw of a seated person, radians
};

export type Blocker = { rect: Rect; height: number; kind: "wall" | "core" | "furniture"; partition?: true; glass?: true; angle?: number };
export type WalkableData = { blockers: Blocker[]; extensions: Rect[] };

export type FloorLayout = {       // the Layout_Result
  level: number; seed: number;
  zones: { cell: CellId; type: ZoneType; rect: Rect }[];   // always 9 on an office floor
  furniture: Placement[];
  desks: Desk[];
  walkable: WalkableData;
  liftLobby: Rect;
};
```

**Core, lift and entrance numbers** (HQ-local, metres):

| Item | Value |
| --- | --- |
| Core | (Plate_0, from `liftFrame(level)`) `x in [-4.0, 4.0]`, `z in [-16.9, -12.5]` against the back face, solid except the cabin and the recess |
| Lift_Lobby (recess and apron) | `x in [-2.5, 2.5]`, `z in [-13.4, -10.9]`, open toward +z |
| Cabin interior | `x in [-1.5, 1.5]`, `z in [-16.6, -13.6]`, 3.0 × 3.0 m |
| Cabin front wall | `z in [-13.6, -13.4]`, door opening `x in [-0.9, 0.9]` |
| Lift_Cabin_Zone | `x in [-1.0, 1.0]`, `z in [-16.1, -14.1]` |
| Ride stand point | `(0, -14.6)`, facing +z (world yaw `hq.ry`) |
| Door leaves | slide in x from closed (`\|x\| <= 0.9`) into the jambs |
| Porch | `x in [-3.2, 3.2]`, `z in [17.0, 19.3]`, glass sides and 1.2 m sidelights |
| Entrance opening | `\|x\| <= 2.0`, `y <= 3.4`, in the porch front (`z = 19.3`) and in the facade (`z = 17`) |

**Desk pod island** (pod-local, before the quarter turn): row A desks at `x = ±0.805`, `z = -0.405`, chairs 0.82 m behind, facing +z; row B desks at `x = ±0.805`, `z = +0.405`, chairs 0.82 m behind, facing -z; approach points 0.9 m beyond each chair. Desk 1.6 × 0.8 m, chair 0.55 × 0.55 m. Every pod has four desks.

**Desk_Id** is `L{level}-D{ordinal}` with the ordinal zero-padded to two digits, counted from 1, ordered by pod (`c01`, `c21`, `c12`) and then by position inside the island. This makes the id stable for a given `(seed, level)`.

```ts
export type AgentStatus = "busy" | "idle";
export type OfficeDepartment = "support" | "inbox" | "marketing" | "research" | "design";
export type AgentSpec = { id: string; name: string; department: OfficeDepartment; harness: Harness; status: AgentStatus };

export type DeskState = {
  assignment: Record<string, DeskId>;   // agent id -> desk
  newFloors: number[];                  // levels with a New badge
};

// localStorage["polly.interior.desks.v1"] = { assignment: {...}, newFloors: [...] }
```

`parseDeskState(raw: unknown): DeskState` is total. It takes the stored string or a parsed value, keeps every assignment whose Desk_Id parses and every badge on an office level, and drops the rest; anything else returns the empty state.

## Error Handling

| Situation | Behaviour |
| --- | --- |
| `layoutFloor` with `level < 1` or a non-integer | `RangeError`. All callers pass `level >= 1`. |
| `validateLayout` finds a violation in development | `console.error` with the seed and level; the layout is still used. A violation would be a bug in the generator, found by the property tests. |
| `localStorage` unavailable, throws on write, or holds corrupt data | In-memory state keeps working. `parseDeskState` returns the empty state and every agent is assigned by the normal rule. Write errors are swallowed. |
| Audio blocked or unavailable | `ding()` catches everything. The ride continues silently. |
| Avatar model fails to load | The agents error boundary renders nothing and calls `markReady`. The floor shows furniture without agents. |
| Destination floor not ready at 2.5 s | The ride clock holds at 2.5 s with the doors closed (`rideAdvance(t, dt, ready = false)`) until `ready[level]`. A 5 s timer in `FloorInterior` marks it ready. |
| The interior throws while mounted | An error boundary around `<Interior/>` logs the error, calls `interiorStore.exit()`, and places the player at `findSpawn()` outdoors, so the player is never stuck. |
| Roster add when no desk can be found | The agent stays unassigned; it is not rendered; the Dev_Panel shows a "Building full" note. (There is no top floor, so a new floor normally opens.) |
| Seed change leaves the player on a non-walkable point | The runtime places the player at `nearestWalkable` (Requirement 12.4). |
| Tablet open while the mode is flying or the window loses focus | `exploreInput.reset()` already clears held keys on blur; the tablet stays as it is. |
| Plain browser (no native bridge) | Nothing in the interior uses the bridge except the existing `send`, which logs. Reduced motion uses `matchMedia`, which exists in browsers. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection: 9.3 and 8.4 share one determinism property. 10.1 to 10.4 and 9.6 share one zone-rules property. 5.2 to 5.5, 5.8 and 7.10 are all views of one tablet reducer, so they share one model-based property. 6.4, 6.5, 6.9 and 6.10 are all behaviours of `tabletKey`. 7.1, 7.2, 7.4, 7.7 and 7.12 are facets of the ride timeline. 7.11 and 15.4 are the same badge rule. 14.3 to 14.7, 12.5 and 13.5 share one assignment-invariant property, while 14.1 and 14.2 stay separate because they compare against an oracle. 1.3, 1.8 and 10.8 share one walkability property. Criteria that are layout, rendering, timing or build facts are covered by the example, smoke and integration checks in the Testing Strategy.

### Property 1: Layout is deterministic

For any integers `seed` and `level >= 1`, two calls `layoutFloor(seed, level)` return values that are deeply equal, and `buildInstanceGroups` applied to each gives equal groups and matrices.

**Validates: Requirements 9.3, 8.4**

### Property 2: Invalid arguments throw RangeError

For any integer `level < 1` and any non-integer `level` or `seed`, `layoutFloor` throws a `RangeError`.

**Validates: Requirements 9.10**

### Property 3: The shell, the cells and the lift never change

For any integers `seed` and `level >= 1`, the 9 zone rectangles, the Core blockers, the cabin and recess rectangles and `liftLobby` equal the numbers of `liftFrame(level)` and `CELL_RECTS`, and they equal the same data in `lobbyLayout()`.

**Validates: Requirements 9.5, 5.1**

### Property 4: Zone rules hold

For any integers `seed` and `level >= 1`, the layout has exactly 9 zones with 9 distinct cell ids and one zone type each; the zone of `c10` is `arrival` and holds the `liftLobby`; the zone of `c11` is `commons`; exactly one zone is `kitchen`; at least one zone is `meeting`; the number of `deskPod` zones is 2.

**Validates: Requirements 9.6, 10.1, 10.2, 10.3, 10.4**

### Property 5: Desks are well formed

For any integers `seed` and `level >= 1`, `desks.length` is 8, ordinals are `1 .. n` in order, every Desk_Id equals `L{level}-D{ordinal padded to 2}`, ids are unique, and every desk has a seat, an approach point, a facing and a cell that contains its seat.

**Validates: Requirements 9.7, 9.8, 9.9**

### Property 6: Furniture placement is valid

For any integers `seed` and `level >= 1`, every footprint lies inside the wall octagon (inset 0.1 m), does not intersect the Core rectangles, and does not overlap any other footprint; every placement's position lies in the cell it names; the total triangle count of all placements, using the per-type counts of the kit, is at most 12,000.

**Validates: Requirements 10.5, 9.6, 11.5**

### Property 7: Every desk and zone is reachable

For any integers `seed` and `level >= 1`, a flood fill from the centre of `liftLobby` over a 0.1 m grid, with every blocker grown by 0.42 m (collision width 0.64 m plus 0.2 m, halved) and the wall octagon shrunk by the same amount, reaches every desk approach point and the usable centre of every zone cell.

**Validates: Requirements 10.6**

### Property 8: Layouts vary with the seed

For any office `level`, the set `{ layoutFloor(s, level) : s in 0..99 }` contains more than one distinct value.

**Validates: Requirements 10.7**

### Property 9: Walkability equals the layout data

For any integers `seed` and `level` in `0 .. MAX_LEVEL`, and any point `(x, z)` in the bounding box of the shell plus the entrance corridor, `isInteriorWalkable(x, z, level, seed)` is true exactly when an independent oracle built only from `layout.walkable` says the point is inside the shrunken octagon or an extension rectangle and outside every blocker grown by 0.4 m. Equal arguments give equal results.

**Validates: Requirements 1.3, 1.8, 10.8**

### Property 10: The player never leaves the walkable area

For any sequence of up to 10,000 steps from the lobby side of the entrance, with any forward and right input, run flag, jump press, camera yaw and `dt` in `[1/240, 0.1]`, stepping with `stepPlayer(..., interiorWorld)` at level 0 gives positions that all satisfy `isInteriorWalkable(x, z, 0, seed, 0)`, and every grounded state has `|y - floorY(0)| <= 0.01`.

**Validates: Requirements 1.9, 1.7**

### Property 11: Crossing the threshold toggles the interior exactly once

For any pair of HQ-local points `prev` and `cur`, any `active` flag and any level, `entranceCrossing` returns `"enter"` exactly when `!active`, the segment crosses `z = 19.0` toward -z and the crossing has `|x| < 2.0`; it returns `"exit"` exactly when `active`, `level === 0`, the segment crosses toward +z and `|x| < 2.0`; otherwise `null`. Over any walk that stays in the doorway, the sequence of results alternates between `"enter"` and `"exit"`.

**Validates: Requirements 1.1, 1.2**

### Property 12: The interior camera stays on the near side of every collider

For any layout, any origin inside the walkable area at head height, any unit direction and any `maxDist`, `interiorCast` returns a value in `[0, maxDist]`; the point at that distance lies on or inside the first blocker, wall or plane that the ray meets in a brute-force reference test; and the camera distance derived from it (`max(hit - 0.3, 0)`) is at least 0.2 m shorter than the hit when a hit occurs and leaves no blocker or wall between the origin and the camera point.

**Validates: Requirements 4.2, 4.3, 4.4**

### Property 13: The ride camera keeps the player in view

For the stand point `liftFrame(level).rideStand` (`(0, -14.6)` on Plate_0), facing +z, the ride rig and any pitch in `[minPitch, maxPitch]`, the interior clear distance is at least 0.9 m and the camera point lies inside the cabin rectangle.

**Validates: Requirements 4.6**

### Property 14: The ride timeline is the same shape for every trip

(Replaced by Property 9 of `hq-ceo-office-dollhouse-amenity`, which covers the special floors.)

For any levels `from != to` in `0 .. MAX_LEVEL` and any `reduceMotion` flag: the ride lasts 3.0 s; `tickTimes` has `|to - from|` strictly increasing, evenly spaced values inside `(0.5, 2.5)`; the counter starts at `from`, changes by exactly one level at each tick in the direction of `to`, and equals `to` after the last tick; the phases occur in the order closing, travel, opening, done; the door value is 0 throughout `[0.5, 2.5]`, and is 1 only at or after 3.0; with `reduceMotion` the ticks and phases are unchanged and the door takes only the values 0 and 1.

**Validates: Requirements 7.1, 7.2, 7.4, 7.7, 7.12**

### Property 15: The ride waits for the destination

For any readiness time `r >= 0` and any sequence of frame times, `rideAdvance` never moves the clock past 2.5 s while the destination is not ready, and the clock reaches 3.0 s no earlier than `max(3.0, r + 0.5)`.

**Validates: Requirements 7.8**

### Property 16: The tablet follows the cabin zone

For any sequence of events from `enterZone`, `leaveZone`, `dismiss`, `rideStart`, `rideDone`, and movement-key events, the reducer matches a reference model: `shown` is true exactly when the player is in the zone, has not dismissed since entering, and no ride is running; `dismiss` and `rideDone` set the dismissed flag; `leaveZone` clears it; movement events never change `shown`; while a ride is running `shown` is false and `startRide` is refused.

**Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.8, 7.10**

### Property 17: The tablet lists the floors correctly

(Replaced by Property 7 of `hq-ceo-office-dollhouse-amenity`, which covers the special floors.)

For any `top` in `1 .. MAX_LEVEL`, any pin level, any set of badge levels, any current level in `0 .. top` and any roster and assignment, the entries are `[top .. 1, 0]` in strictly descending order, exactly one entry is current and its accessible name contains "current floor", every accessible name contains the floor number and the floor label, and an entry is marked new exactly when its level is in `newFloors`.

**Validates: Requirements 6.1, 6.2, 6.3, 5.7**

### Property 18: Tablet keys select the right floor and are handled correctly

(Replaced by Property 8 of `hq-ceo-office-dollhouse-amenity`, which covers the special floors.)

For any entry list, any key event and any `editableFocus` flag, `tabletKey` returns a select action for level `d` exactly when the key is the digit `d`, an entry with level `d` exists, `editableFocus` is false and no modifier is held; returns a close action for `Escape`; returns `null` for a digit with no entry and for every key when `editableFocus` is true; and its `handled` flag is true exactly for the digits that select, `Enter` on an entry and `Escape`.

**Validates: Requirements 6.4, 6.5, 6.9, 6.10**

### Property 19: Selecting a floor starts a ride or does nothing, and arrival clears the badge

For any current level `a` and selected level `b`, the decision is "dismiss only" when `a == b` and "start ride" otherwise. For any `DeskState` and level `l`, `finishRide(l)` removes `l` from `newFloors` and leaves every other level unchanged.

**Validates: Requirements 6.7, 6.8, 7.11, 15.4**

### Property 20: Replaced by Property 11 of `hq-ceo-office-dollhouse-amenity`

The explore lock was removed. Whether the mode store accepts a world request, and what it sends, is Property 11 of `hq-ceo-office-dollhouse-amenity` (the Ride_Gate model). This property keeps its number so that the numbering of the other properties does not change.

**Validates: Requirements 2.1, 2.2, 2.4**

### Property 21: Detail culling keeps exactly the near instances and restores everything

For any instance set with positions, matrices and colours, any player position, distance and radius, `selectVisible` returns exactly the indices with `max(0, hypot(dx, dz) - radius) <= dist`, kept instances keep their matrices and colours, `apply` followed by `restore` returns the buffers and `count` to their original values, and applying twice equals applying once.

**Validates: Requirements 3.3, 3.4, 3.5**

### Property 22: Desk assignment keeps its invariants

For any roster, any starting state (valid, partly invalid, duplicated or empty), any sequence of joins, leaves and seed changes (a different `layoutOf`), after every step: no two agents share a Desk_Id; every Desk_Id exists in its level's layout; every agent that was in the roster before and after the step, and whose desk still exists, has the same desk as before; and `assignDesks` called twice with equal inputs returns equal states.

**Validates: Requirements 14.3, 14.4, 14.5, 14.6, 14.7, 13.5, 12.5**

### Property 23: A new agent gets the desk the placement rule names

For any valid state, roster and new agent, the assigned Desk_Id equals the one chosen by a brute-force oracle: the lowest-ordinal free desk in the lowest-level desk pod that already holds the same department; otherwise the lowest-ordinal free desk on the lowest Active_Floor with one; otherwise the lowest-ordinal desk on the lowest office level nobody uses.

**Validates: Requirements 14.1, 14.2**

### Property 24: Floors appear and disappear with the occupants

For any sequence of joins and leaves and any pin level: `activeFloors` is level 1, every level someone sits on and the pin level, lowest first; level 1 is always present; a floor with no occupant is removed unless it is level 1 or the pin level; a new floor is added exactly when every desk on every Active_Floor is taken, it is the lowest office level nobody uses, and it is in `newFloors`; when a floor is removed it is not in `newFloors`.

**Validates: Requirements 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9**

### Property 25: Desk state survives storage and bad data never breaks it

For any valid `DeskState`, `parseDeskState(JSON.parse(JSON.stringify(serialize(s))))` equals `s`. For any arbitrary JSON value, `parseDeskState` does not throw and returns a state that passes validation; for a storage object whose `getItem` or `setItem` throws, the store keeps working in memory.

**Validates: Requirements 13.4, 13.6**

### Property 26: Floor labels follow the occupants

(Removed: the labels are team names or "Open office N", see `floorLabel.ts`.) For any roster and assignment and any office level, `floorLabel` equals the department with the most occupants on that level, ties broken by `support, inbox, marketing, research, design`, or `"Vacant"` with no occupant; `floorLabel(0, ...)` equals `"Lobby"`.

**Validates: Requirements 16.1, 16.2, 16.3, 16.4**

### Property 27: Instancing and mounts are bounded by the layout

For any layout, `buildInstanceGroups` returns one group per distinct furniture type present, no type appears twice, and the instance counts add up to the number of placements.

**Validates: Requirements 11.2, 11.3**

### Property 28: Agents only walk where the floor is walkable

For any layout, any agent, any sequence of status changes and frame times, every position of an agent in a walking phase satisfies `isInteriorWalkable` at margin 0.4; every point of every path returned by `findPath` satisfies it; per-step displacement is at most `WALK_SPEED * dt` plus a small epsilon; and the clip is `walk` while moving.

**Validates: Requirements 17.7, 17.3**

### Property 29: Agents sit when busy and wander when idle

(The wandering half is not used in the app: every agent is kept busy at its desk, `agents/stateBody.ts`.) For any desk and any layout: a busy agent that is seated stays at the seat with `yaw = desk.facing` and clip `sit`; an idle agent leaves the seat and is in a walking phase within 1 s of simulated time; every pause between walks lasts 2 to 8 s with clip `idle` or `talk`; an agent that turns busy ends seated at the seat with clip `sit`, after passing through the approach point; an agent with no desk behaves as idle.

**Validates: Requirements 17.2, 17.4, 17.5, 17.6, 17.10**

### Property 30: Mounting a floor places agents the same way every time

For any agent id, level, status and layout, `initialAgent` called twice returns equal states; a busy agent starts at its seat; an idle agent starts at a walkable point; and the set of rendered agents on a level equals the agents whose Desk_Id has that level.

**Validates: Requirements 17.8, 17.1**

### Property 31: Seed input and recovery positions are always valid

For any number, `clampSeed` returns an integer in `0..9999`. For any point and any layout, `nearestWalkable` returns a point that passes `isInteriorWalkable`.

**Validates: Requirements 12.3, 12.4**

### Property 32: The wall builder is unchanged without openings

For any convex polygon, heights, panel width and attribute function, `walls(...)` with no `openings` argument writes the same vertices, normals, attributes and indices as the original implementation; with an opening of `top >= y1` and a width at least the edge length, the result equals the original with that edge removed.

**Validates: Requirements 18.6**

## Testing Strategy

**Tools.** The repository has no test runner. Add `vitest` and `fast-check` as dev dependencies of `web` and a script `"test": "vitest --run"`. Tests live next to the code in `web/src/office/interior/__tests__/`, `web/src/office/characters/__tests__/` and `web/src/office/world/__tests__/`, run in the Node environment (no DOM, which also proves Requirement 18.5), and are included by `tsc --noEmit`. Pure modules never read `import.meta.env`; the few tests that load `world/city.ts` or `explore/movement.ts` rely on vitest's Vite environment.

**Property tests.** Each of the 32 properties is one `fast-check` test with at least 100 runs (`numRuns: 100`; Properties 7, 10 and 28 use 100 runs of shorter walks plus one long run). Each test carries the tag `Feature: hq-interior-lobby-lift-floors, Property N: <title>`. (Built: only Properties 10, 11, 15, 16, 21, 26 and 32 have their own tagged test; Properties 1 to 8 are cases of `layout.floor.test.ts`, 9 is in `special.walkable.test.ts`, 22 to 25 are examples in `deskStore.test.ts` and `desk.levels.test.ts`, 27 is in `furnitureKit.test.ts`, 28 and 29 are in `agents.test.ts`, and 14, 17 and 18 are the dollhouse spec's Properties 9, 7 and 8. Properties 12, 13, 19, 30 and 31 have no test of their own.) Generators:

- `seed`: `fc.integer({ min: 0, max: 9999 })` plus the level offset; `level`: an office level (1 to 25, and 29 on).
- Desk assignment: sequences of `join(department)` and `leave(index)` over a roster of up to 60 agents, so several floors fill.
- Agent steps: `dt` in `[1/120, 0.1]`, status flips at random steps.
- Storage: `fc.anything()` and `fc.jsonValue()` for `parseDeskState`.

Property 10 builds a `World` from `interiorWorld` with the session fields set directly. If importing `explore/movement.ts` pulls in too much of `city.ts` for the Node run, the test copies the `World` contract and imports `stepPlayer` only; the property statement does not change.

**Unit and example tests.** Few and specific: entrance geometry (4.0 m gap at every `z` from 16 to 20.3, and `insideTowerFootprint` true at `z = 17`, false at `z = 19`), `lobbyLayout` contents, `INTERIOR_CAM` against `CAM`, the eight kit types and the triangle count of each geometry against its budget, `HQ_GRID` against a replay of `mulberry32(31337)` and `LOTS[0]` (`w = d = 34`), `layoutOf(level)` uses `HQ_Seed + level`, the roster shape, the throwing-`localStorage` store, and the throwing `AudioContext`.

**Smoke tests.** A scan test that fails on any `#hex`, `rgb(`, `rgba(` or `hsl(` in `interior/**`, `characters/InteriorAgents.tsx`, `tablet.css`; a scan that only `palette.ts` imports `brand.ts`; a scan that the pure modules import no `react`, `three` or `@react-three/*`; `pnpm typecheck`; `make web-build`, then a search of `web/dist` for a marker string that exists only in `DevPanel.tsx`.

**Integration and manual checks** (run in `make web-dev` in a browser, then in the app with `make run`). These cover what cannot run in Node:

1. Walk in through the doorway, ride to level 1, to the top level and back, walk out. Check the camera never pops, the doors close and open, the counter steps and dings.
2. With the Dev_Panel add agents until a new floor appears and a "New" badge shows; remove them and watch the floor go; change the seed and watch the floor remount.
3. Resource check: `window.__interior.counts()` (reads `renderer.info.memory`). Take the counts after the first ride, run 20 rides between random floors, and compare geometries, textures and programs.
4. Shadow and cull check: while inside, `renderer.shadowMap.autoUpdate` is false and the draw call count is lower than outdoors; after leaving, both return to the outdoor numbers.
5. Performance: with one full floor and its agents visible, record frames for 60 s on the reference Mac. The average must be at least 30 fps with no 1 s interval below 20 fps. If it is not, the first levers are the cull distance, the `Character` count per floor, and the shadow resolution of the character meshes (already frozen).
6. First entry hitch: enter the lobby for the first time after load and confirm there is no visible stall (prewarm).
7. Visual pass on lighting. The interior sits in frozen sun shadow plus the hemisphere light and the ambient fill, so adjust `Palette.fill` and the fill intensity if it looks flat. Tune the `SEAT_OFFSET` constant so seated avatars sit on the chair.
8. Reduce Motion on and off in macOS accessibility settings.
9. Keyboard only: `Tab` into the tablet, `Enter`, digit keys, `Escape`; confirm `Space` does not trigger a focused tablet button.

**Not tested by property.** The tablet markup and CSS, the lift visuals, the fill light and door animation, and the HUD change are covered by the manual checks above because they are rendering, not logic.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Core in the centre of the plate (`x, z in [-4.5, 4.5]`) -> against the back face of each plate, from `liftFrame(level)` (by `hq-interior-redesign`); `CORE`, `LIFT_LOBBY`, `LIFT_CABIN_ZONE` left `dimensions.ts`. `web/src/office/interior/liftFrame.ts`
- 8 Zone_Cells -> 9: the back cell `c10` holds the Core and the arrival lounge, the centre `c11` is the Commons. `web/src/office/interior/types.ts`, `web/src/office/interior/layout.ts`
- Three desk pods, 12 to 18 desks -> two pods of four on two of the edge cells, 8 desks (`DESKS_PER_FLOOR`), desk order `c01`, `c21`, `c12`, ordinals from 1. `web/src/office/interior/layout.ts`
- Arrival in `c12` with an aisle to the glass -> arrival in `c10` with a 3.2 m aisle to the ring corridor. `web/src/office/interior/layout.ts`
- `MAX_LEVEL = 25`, levels 1 to 25 -> no top floor; 26, 27 and 28 are named floors and office levels go on at 29. `web/src/office/interior/officeLevels.ts`
- Lobby with a reception at `(-9.2, 11.0)`, two sofas and a back partition -> reception at `(-9, 10.5)`, waiting, reading and window lounges, a coffee point, no partition. `web/src/office/interior/lobby.ts`
- Walkability margin 0.4 m square -> round body of `BODY_RADIUS = 0.3`. `web/src/office/interior/interiorWalkable.ts`, `web/src/office/interior/dimensions.ts`
- One floor mounted, lobby unmounted on exit, a prewarm mount -> Floor_Cache keeps visited floors hidden; the lobby stays mounted, hidden and warmed outdoors. `web/src/office/interior/Interior.tsx`, `web/src/office/interior/floorCache.ts`
- Eight demo agents at start -> the roster starts empty and fills from the backend; `DEMO_ROSTER` is for tests. `web/src/office/interior/roster.ts`
- Active floors `1 .. top`, new floor at `top + 1`, middle floors kept -> floor 1, every used level and the player's floor; a new floor is the lowest free level; empty floors go. `web/src/office/interior/assignment.ts`, `web/src/office/interior/deskStore.ts`
- `deskState.ts` with a `{ v: 1, ... }` record -> parsing in `deskStore.ts`, stored as `{ assignment, newFloors }`. `web/src/office/interior/deskStore.ts`
- Floor labels by majority department or "Vacant" -> team names or "Open office N". `web/src/office/interior/floorLabel.ts`
- Digit keys select the level -> they select the entry whose shown number is the digit; the counter steps through listed entries (`ridePath`). `web/src/office/interior/tabletKeys.ts`, `web/src/office/interior/tabletEntries.ts`, `web/src/office/interior/ride.ts`
- Tablet in `--polly-*` colours -> a stainless lift panel with its own colours. `web/src/office/interior/tablet.css`
- Idle agents wander, pause 2 to 8 s -> every agent stays at its desk in every state; the brain still has the wandering code. `web/src/office/agents/stateBody.ts`, `web/src/office/interior/InteriorAgents.tsx`
- `characters/agentBehavior.ts` and `characters/InteriorAgents.tsx` -> `interior/agentBehavior.ts` (`AgentBrain`) and `interior/InteriorAgents.tsx`; nav grid 0.25 m, margin 0.32 m. `web/src/office/interior/agentBehavior.ts`, `web/src/office/interior/nav.ts`
- Palette built only from brand tokens, with a Halloween theme and `setPalette` -> hex material colours with brand accents, no themes; `dressing.ts` removed. `web/src/office/interior/palette.ts`
- Procedural floor textures, vertex-coloured kit with one material -> CC0 photo textures (KTX2), kit merged per surface with shared surface materials, model pieces from `modelKit.ts`. `web/src/office/interior/floorTextures.ts`, `web/src/office/interior/furnitureKit.ts`
- Triangle budget 200 per type and 12,000 a floor -> per-type budgets in `FURNITURE_TRIANGLES`. `web/src/office/interior/furniture.ts`
- Fill light 0.3 / 0.9 and ceiling panels on a 3.6 m grid -> 0.24 / 0.7 and linear lights 2.4 m apart. `web/src/office/interior/InteriorFill.tsx`, `web/src/office/interior/shellFinish.ts`
- One tagged test file per property -> grouped test files; Properties 12, 13, 19, 30, 31 have no own test; the 19.x assignment property tests are examples. `web/src/office/interior/__tests__/`

