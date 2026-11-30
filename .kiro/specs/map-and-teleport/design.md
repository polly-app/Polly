# Design Document: map-and-teleport

## Overview

A `MapTab` component fills the tablet's `map` slot. It reads agents, teams, asks and floors from stores that already exist, projects their world positions onto a flat map (the island, or a floor's plan), lists every place and person in a sidebar, and asks the explore code to move the player. A pure module decides dot positions, spread, order and landing spot. Nothing runs per frame while the map is closed.

## Findings from the code (task 1)

What the code really does, read before building. Every later section follows these.

### Player position and facing

- The player lives in a ref inside `explore/Explorer.tsx` (`createPlayer` from `movement.ts`). Each frame it is copied to the exported `playerPose { x, y, z }` (world coordinates). The facing (`yaw`, forward is `(sin yaw, cos yaw)`) was not exported.
- Setting the pose from outside already exists: `playerControl.place = { x, z, yaw }` (world coordinates). Explorer consumes it on the next frame, puts the player on the ground of the current world, stops any glide, turns the camera rig to the same yaw and snaps the follow camera (no sweep across the room). `playerControl.locked` stops keyboard and mouse look.
- `place` does no collision test: "the caller picked a free point". So the landing spot must be checked by the caller.
- **Added (the only change to the player code):** `playerPose.yaw`, written in the same place as x, y, z. The map needs it for the player marker's direction.
- Safe spots. Inside the HQ, `interior/interiorWalkable.ts` `isInteriorWalkable(x, z, level, seed, radius)` is a pure test against the floor's layout (wall octagon, every wall, core and furniture blocker, body radius 0.3 m), and `nearestWalkable` finds the closest free point. Outdoors, `explore/walkable.ts` `isWalkable` (on land, not in a tower) and `findSpawn()` (a checked plaza spot in front of the HQ doors). `slide.ts` only slides a moving body along obstacles; it is not needed for a placement.

### Floors and readiness

- `interior/interiorStore.ts` holds `active` (inside the HQ), `level` (0 lobby, 1 to 25 offices, 26 Amenity, 27 CEO office, 28 Meeting floor, 29 and up offices; `officeLevels.ts`), `ride`, `pending` and `ready` (level to boolean). `interiorSession` mirrors it for per-frame code.
- A floor is mounted by `Interior.tsx` when the Floor_Cache (`floorCache.ts`) lists it: the current floor, the lobby, cached floors and the `pending` one. Outdoors only the lobby is mounted (hidden, warmed).
- Readiness is `destinationReady.ts` through `rideGate.ts`: each mounted `FloorInterior` reports `interiorStore.markReady(level)` once it is mounted, its programs are compiled, its textures uploaded and its colliders built (with a 5 s fallback so nothing hangs). A lift ride holds its doors shut until `interiorStore.get().ready[to]` is true. That flag is the check the teleport waits on.
- Moving between floors today is only the lift ride (`startRide`, `InteriorRuntime.stepRide`, 3 s, needs the player in the cabin). Entering and leaving is only the doorway crossing (`entrance.ts`). There was no way to warm a floor or change floor without a ride, and nothing warmed a floor while the player is outdoors.
- **Added (small, next to the existing code):**
  - `interiorStore.prepare(level | null)`: sets `pending` outside a ride, so the Floor_Cache mounts that floor hidden and warms it exactly as a ride does.
  - `interiorStore.arrive(level)`: inside, on `level`, nothing pending, in one commit. Refused during a ride.
  - `Interior.tsx`, outdoors branch: the `pending` floor is mounted hidden next to the lobby, and the cache keeps the lobby when the player arrives straight on another floor.
- The doorway check in `InteriorRuntime` does not fight a teleport: `entranceCrossing` returns "enter" only while not active and "exit" only on level 0 from inside, so calling `arrive` or `exit` before the placement leaves nothing for it to toggle.
- Leaving a floor by teleport clears its New badge the way a ride does (`deskStore.clearBadge`).

### Where agents really are

- Desk: `deskStore` (`assignment`: agent id to `L{level}-D{nn}`) plus `layoutFor(level, seed).desks` gives each agent's seat, facing and approach point in HQ-local metres. This is pure data in memory for every floor, mounted or not.
- The Chief of Staff is not in the desk store: it sits at `CHIEF_SEAT` on level 27 (`hub/office/chiefSeat.ts`).
- Agents stay at their desks. `agents/stateBody.ts`: every state has `atDesk: true` (since `work-floors-and-talk`); needs you and stuck stand at the desk to wave or take a call. The live pose is in an `AgentBrain` held in a React ref in `InteriorAgents.tsx`, and only for mounted floors. It was not readable from outside.
- **Added:** `interior/agentPoses.ts`, a plain `Map` of agent id to `{ level, brain }`, filled where `InteriorAgents` creates and disposes brains. The map reads `brain.pose` (a few times a second, only while open); the teleport reads it once, after the floor is ready, so the player lands facing where the agent stands now. For a floor that is not mounted the dot is at the desk, which is where a non-idle agent is anyway.
- Nobody on staff is outdoors. The plaza crowd is gone; the island part of the map shows places and the player, and every agent dot is on a floor of the HQ.
- An agent can be in the tablet's data and have no desk in the building (the demo's "hire" adds one to the tablet only). That is the "has no place" case.

### Agents, teams and asks: which store

- `hub/hubStore.ts` (`data.agents`, `data.approvals`, `data.activity`) is the tablet's list and the source of Needs you. `interior/roster.ts` is who is drawn in the building. `teams/teamsStore.ts` has teams, their people and their state. In the demo the team people are in the roster and the teams store but not in the hub store, so the map takes the union by id.
- Needs you order: `hubState.ts` keeps `approvals` sorted by `createdAt` ascending (seconds). The tablet selection is `hubUi.needsIndex` into that list.

### World extents

- `world/island.ts`: `ISLAND_RADIUS` 260 with a noisy coast (up to about 300 m from the centre), `PLAZA_RADIUS` 50, `ROADS` (ring, three avenues, two beach roads, driveways) as point lists, `groundHeight` and `forestAmount`. `world/city.ts`: `LOTS` (the HQ is `LOTS[0]` at the origin, 15 towers around it) with position, rotation and footprint.
- The map uses one linear transform from the square `[-320, 320]` metres to the drawing. The coast, sand line, woods, roads and lots are computed once from these functions when the map first opens, not drawn by hand, so the map matches the island.
- The HQ has three plates (`specialFloors.ts` `PLATES`): 34 m for levels 0 to 25, 27.2 m for 26, 20.4 m for 27. The floor stack uses the same proportions.

### Keys

`mapKeys.ts` is pure like `hubKeys.ts`: input is `{ code, modified, alt, editable, open, tab, prompt }`, output is an action: `next_need` (G), `open_map` and `close_map` (M), `move` and `go` (arrows and Enter on the Map tab), and `prompt_allow`, `prompt_deny`, `prompt_open` (Y, N, Enter while the arrival prompt shows and the tablet is closed). `Hub.tsx`'s key handler calls `mapKeyDown` first (one added line), so the keys work with the tablet open or closed. They are ignored in text fields and with modifiers. A test checks every key the map handles against `hubKey` in the same state.

On arrival the tablet is not forced open. A small prompt names the agent and its ask, with Y to allow, N to deny and Enter to open the item in Needs you (a question always opens there, since it takes typed text). If the tablet was already open when G was pressed, it stays open and moves to that item in Needs you instead.

## Performance

- `MapTab` mounts only when the slot is shown. It subscribes to stores with selectors and unsubscribes on unmount.
- No `useFrame`, no extra render target. The map is SVG, so hover and focus come free.
- Player position updates the player marker at a low rate (about 10 per second, only while the map is open).
- `buildMap` is memoised on its inputs. Dot count is small (up to 40).
- The next-need key handler is one listener and does no work until pressed.

### Measured (task 6.4)

The office's own benchmark (perf overlay, `?perf`), headless Chromium with Metal GPU, 1440 x 900, 60 Hz, demo data, map closed. Two runs each; `main` at b339f11 against this branch.

| | idle on plaza | outdoor | walk-in | ride 1 | ride 26 | ride 27 |
| --- | --- | --- | --- | --- | --- | --- |
| main, fps / p95 ms / calls | 60 / 16.8-17.5 / 113 | 60 / 17.2-17.6 / 182 | 60 / 17.5-17.6 / 211 | 59-60 / 17.6 / 188-191 | 60 / 17.4-17.6 / 159 | 59 / 17.6 / 159 |
| branch, fps / p95 ms / calls | 60 / 16.9-17.7 / 113-115 | 60 / 17.2-17.5 / 182 | 60 / 17.5 / 211 | 59-60 / 17.4-17.5 / 191-192 | 60 / 16.8-17.2 / 159 | 58-60 / 16.8-17.6 / 159 |

Triangles and texture memory are the same per segment (1.71M outdoor, 1.87M walk-in, 1753 to 1929 MB). Program counts do not grow. The longest frames on rides (100 to 360 ms, both builds) are the existing floor-mount hitch and vary run to run. With the map open on the plaza: 60 fps, p95 17.5 ms. A teleport to a floor that is not mounted takes about 550 ms from the click to the player standing there; on a mounted floor about 190 ms (the dust lead).

## Web files

| File | Job |
| --- | --- |
| `map/mapModel.ts` | Pure: projection, places, floor rows, dots, spread, team markers, state signs. |
| `map/nextNeed.ts` | Pure: order and wrap. |
| `map/landingSpot.ts` | Pure: free spot and facing. |
| `map/mapKeys.ts` | Pure: key to action. |
| `map/mapSources.ts` | Reads the stores into the model's plain inputs (agents, seats, floors, asks). |
| `map/islandArt.ts` | The island drawing's shapes, computed once from the world data. |
| `map/mapUi.ts` | Small store: "going there", notices, the arrival prompt, dust bursts. |
| `map/teleport.ts` | Orchestrates the move. |
| `map/nextNeedAction.ts` | The G key: pick the next ask, teleport, show it. |
| `map/mapKeyDown.ts` | The one function `Hub.tsx` calls for the map's keys. |
| `map/MapTab.tsx` | The tab: a big map (the island or a floor's plan) and a sidebar, dots, hover card, focus. |
| `map/IslandMap.tsx`, `FloorPlan.tsx`, `StateSign.tsx`, `AgentDot.tsx` | Parts of the tab: the island, one floor's plan, the state signs, one person's dot. |
| `map/MapSide.tsx`, `MapBar.tsx`, `MapViewport.tsx` | The sidebar (search, places, people), the bar under the map with Go, and the pan and zoom window. |
| `map/directory.ts`, `map/spots.ts`, `map/mapNav.ts` | Every place and person the map can go to, the island spots, and the tab's arrow and Enter handler. |
| `map/MapOverlay.tsx` | Outside the tablet: the "going there" pill, notices, the arrival prompt. |
| `map/MapScene.tsx`, `DustEffect.tsx` | In the canvas: dust bursts, mounted only while one plays. |
| `map/map.css` | Styles with `var(--pf-*)` and `var(--polly-*)`. |
| `map/index.ts` | Exports; `registerHubSlot("map", MapTab)`. |

`hub/Hub.tsx` is not edited for the tab, as the slot rules say. Only the key handler gets the next-need action.

## Error handling

| Case | Result |
| --- | --- |
| Agent offline or no place | Dot dimmed, click shows why. |
| Floor not ready | "Going there", then a plain message on timeout. |
| No free spot | Wider ring, then desk approach spot, then a message. |
| Nothing needs the user | "Nothing needs you right now". |
| No backend | Demo data from `hub/fake/`. |

## Testing

- Pure tests: projection corners, spread stability and cap, state signs, order and wrap, landing spot with walls, a full ring, and no free spot.
- Key tests: ignored in text fields, with modifiers, and clash check against `hubKeys`.
- Component test: dots match a store snapshot and update on a change.
- Manual: frame rate with the map closed matches before this change.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Floors as a list or stack beside the island (`FloorStack.tsx`) -> a sidebar of buildings and their floors, and a plan of the picked floor (`web/src/office/map/MapSide.tsx`, `web/src/office/map/FloorPlan.tsx`).
- Team group marker drawn at its floor -> worked out in the model but not drawn by the tab (`web/src/office/map/mapModel.ts` `TeamMarker`; no use in `web/src/office/map/*.tsx`).
- A click on a dot or place teleports -> a click picks it and the bar offers Go; a double click or Enter goes; quick trips go in one click (`web/src/office/map/MapBar.tsx`, `web/src/office/map/MapTab.tsx`).
- Tab to a dot -> dots are not tab stops; arrows move between dots and floors (`web/src/office/map/AgentDot.tsx`, `web/src/office/map/mapNav.ts`, `web/src/office/map/mapKeys.ts`).
- `MapOverlay.tsx` registers the slot -> `map/index.ts` does (`web/src/office/map/index.ts`).
- Findings: levels 0 to 27 -> 28 is the Meeting floor and offices go on from 29 (`web/src/office/interior/officeLevels.ts`).
- Findings: idle agents wander their floor -> every state stays at the desk (`web/src/office/agents/stateBody.ts`).
