# Design Document: map-and-teleport

## Overview

A `MapTab` component fills the tablet's `map` slot. It reads agents, teams, asks and floors from stores that already exist, projects their world positions onto a flat map, and asks the explore code to move the player. A pure module decides dot positions, spread, order and landing spot. Nothing runs per frame while the map is closed.

**To confirm in implementation (task 1):**

- Player and movement: `explore/Explorer.tsx`, `movement.ts`, `slide.ts`, `walkable.ts`, `followCamera.ts`, `interiorCamera.ts`, `mode.ts`, `input.ts`. How is the player's position and facing stored, and how is it set from outside (a store, a ref, a callback)? What is the safe way to place the player (slide pushes out of obstacles, per `slide.ts`)?
- Floors and readiness: `interior/destinationReady.ts`, `rideGate.ts`, `Lift.tsx`, `liftCounter.ts`, `floorKey.ts`, `floorLabel.ts`. How does the player move between floors today and how is a floor known ready?
- Where agents really are: `interior/InteriorAgents.tsx`, `agentBehavior.ts`, `assignment.ts`, `deskStore.ts`, `approach.ts`, and `office/hub/office/` (Chief). Do agents walk away from desks? Is their live position in a store or only in the 3D scene?
- World extents for the 2D projection: `world/island.ts`, `world/city.ts`, `world/hqGrid.ts`, `world/hqEntrance.ts`, `world/plaza/`.
- Keys: `hub/hubKeys.ts` (matches `KeyboardEvent.code`, handles open, close, tab, need move) and the explorer's own keys. Pick a free key.
- How Needs you orders items (`hub/hubState.ts`, `hub/NeedsYouTab.tsx`, `createdAt` on `Approval`).
- Player effects: is there any existing particle or dust code to reuse.

## Architecture

```mermaid
flowchart LR
  subgraph Data["existing stores"]
    HS[hubStore agents asks] 
    TS[teamStore teams floors]
    DS[deskStore assignment]
    PL[player position]
  end
  subgraph Map["web/src/office/map"]
    MP[mapModel.ts pure] --> MT[MapTab.tsx]
    MP --> MK[mapKeys.ts pure]
    NX[nextNeed.ts pure] --> MK
    LS[landingSpot.ts pure] --> TP[teleport.ts]
    MT --> TP
    MK --> TP
    TP --> FX[DustEffect.tsx]
  end
  HS --> MP
  TS --> MP
  DS --> MP
  PL --> MT
  TP -- set player, wait ready --> EX[explore + lift code]
```

## Data and logic (pure)

```
MapPoint   { x, y }                       // 0..1 on the map
Place      { id, kind: "plaza"|"floor"|"office"|"outdoor", label, level?, point, world }
Dot        { agentId, name, role, state, point, placeId, task, dimmed, needsAt? }
TeamMarker { teamId, name, level, point, count, worstState }
```

- `mapModel.ts`: `buildMap({ agents, teams, asks, floors, desks, positions }) -> { places, dots, teams }`. It maps world coordinates to the map with one linear transform from the island bounds, and floor levels to stack rows.
- Spread: dots in one place go on a small ring or grid sorted by id, so positions are stable and never overlap. Capped, with a "+N" chip beyond what fits.
- State sign: shape per state (circle idle, ring working, filled bell for needs you, triangle stuck, hollow dim offline). Color from tokens.
- `nextNeed.ts`: `orderedNeeds(asks) -> agentId[]` by `createdAt` ascending, deduped by agent. `nextAfter(current, list)` wraps around.
- `landingSpot.ts`: `landNear(agentPose, walkable) -> { position, facing }`. Candidate spots on a ring at 1.2 m from the agent in front-first order. Pick the first that is walkable and not inside an obstacle. Facing points at the agent. Falls back to a wider ring, then to the desk's approach spot (`approach.ts`).

All four are pure and tested.

## Teleport

`teleport.ts` `teleportTo(target)`:

1. Close any blocking hub view first (Requirement 2.9).
2. If the target level differs from the player's, call the same readiness gate the lift uses and wait. Show "Going there" meanwhile. On timeout, show a plain message and stay.
3. Compute the landing with `landNear` or the place's own entry spot.
4. Play dust at the start spot, set the player pose through the explore API found in task 1, play dust at the end spot.
5. Close the map and return control.

If the explore code has no outside API to set the pose, add one small function there and keep the rest as is. Dust is a short instanced sprite burst. It is mounted only while playing and removed after.

## Keys

`mapKeys.ts` is pure like `hubKeys.ts`: input is `{ code, modified, editable, mapOpen, ... }`, output is an action: `open_map`, `close_map`, `next_need`. The next-need key is added to the hub's key handling and works open or closed. It is ignored in text fields and with modifiers. The exact key is chosen in task 1 after checking existing keys, and written here.

On arrival the tablet is not forced open. A small prompt names the agent and its ask, with the same answer keys as Needs you. If the tablet is already open it moves to that item.

## Performance

- `MapTab` mounts only when the slot is shown. It subscribes to stores with selectors and unsubscribes on unmount.
- No `useFrame`, no extra render target. The map is SVG, so hover and focus come free.
- Player position updates the player marker at a low rate (about 10 per second, only while the map is open).
- `buildMap` is memoised on its inputs. Dot count is small (up to 40).
- The next-need key handler is one listener and does no work until pressed.

## Web files

| File | Job |
| --- | --- |
| `map/mapModel.ts` | Pure: projection, places, dots, spread, team markers. |
| `map/nextNeed.ts` | Pure: order and wrap. |
| `map/landingSpot.ts` | Pure: free spot and facing. |
| `map/mapKeys.ts` | Pure: key to action. |
| `map/teleport.ts` | Orchestrates the move. |
| `map/MapTab.tsx` | SVG map, floor stack, hover card, focus ring. |
| `map/DustEffect.tsx` | Dust sprites. |
| `map/map.css` | Styles with `var(--polly-*)`. |
| `map/index.ts` | `registerHubSlot("map", MapTab)`. |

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
