# Design: Game Room floor

## Overview

Level 26 keeps its plate (`Plate_1`, half 13.6, diag 21.7), its glass partitions, the green cross wall and the cafeteria. `amenityFurniture`, `amenityFeatures` and `amenityZones` in `interior/specialLayout.ts` are rewritten for the four game areas. New pieces go in the kit. A new pure module, `interior/gameRoom.ts`, says where every station, seat and game screen is; the games read only that.

Coordinates: HQ-local metres, +z toward the plaza (front, windows), the Core at the back (z -13.5 to -9.1), the lift aisle x -1.5..1.5 from z -9.1 to -4.1. `rot` is quarter turns; a piece faces its local +z.

## Names

| Where | Today | Now |
| --- | --- | --- |
| `specialFloors.ts` long name | "Amenity" | "Game Room" |
| `specialFloors.ts` short labels (lift counter, stack) | "Amenity" | "Games" (counter), "Game Room" elsewhere it fits |
| Settings toggle (`amenityStore.ts`, its UI) | "Amenity floor" | "Game Room floor" |
| Map, floor stack, directory, tablet entries | "Amenity" | "Game Room" |
| Tests that assert the old words | | updated |

Ids, the setting key and the lightmap names stay.

## Layout (starting numbers; the validator has the last word)

| Area | Zone cell | Rect (x0, z0, x1, z1) | Content |
| --- | --- | --- | --- |
| Chess room | `chess` (was `meetingA`) | -13.3, -4.85, -6.65, -0.15 | two chess tables (x about -11.4 and -8.7, z -2.5), each with two armchairs across the board (north and south), a floor lamp and a side table; a plant |
| Darts room | `darts` (was `meetingB`) | -13.3, 0.15, -6.65, 4.85 | dartboard on the green wall's south face (centre x about -11.0, bull y 1.73), score screen beside it on the wall, oche strip 2.37 m out from the board face, two bar stools and a high table behind the line |
| Bowling | `bowling` (was `gameRoom`) | about 8.2, -9.4, 13.3, 9.4 | lane centre x about 11.0; foul line z about 5.0; head pin z about -7.0; approach z 5.0 to 9.0; pin deck and pit to about z -9.0; ball return and rack west of the approach (x about 9.6); settee and small table west of that |
| Drawing corner | `drawing` (was `common`) | `DRAW_CORNER_RECT` | the 16:9 screen on a stand, sofa and two armchairs on a big rug facing it |
| Snack bar | `cafeteria` | unchanged | unchanged |
| Game board | (feature) | on the Core front face, beside the lift recess (x about 3.3, z -9.1) | wall screen `L26-G1`, facing +z |

Check every number against the octagon (`insideOctagon` with the wall inset), the columns (`columnBlockers`) and the ceiling height (`clearHeight(26)`) before fixing it. If the lane does not fit at 12 m, shorten the lane (not the approach) and say so in the task notes.

The walk from the lift to the snack bar and the lane may pass the drawing corner but should not cut between its screen and its seats. The game-room-server rule that you must stay in the corner 2 s to count as in it makes passing by harmless.

New zone cells (`chess`, `darts`, `bowling`, `drawing`) and zone types go in `interior/types.ts`. Remove `meetingA`, `meetingB` from level 26 (keep the types if other floors use them).

## `interior/gameRoom.ts` (pure, the games' only source of positions)

```ts
/** A fixed screen: centre, the direction it faces (yaw, radians, 0 faces +z), size in metres. */
export type ScreenPose = { id: string; x: number; y: number; z: number; yaw: number; w: number; h: number };
export type SeatPose = { x: number; z: number; yaw: number; seatY: number };

export type ChessStation = {
  id: "chess1" | "chess2";
  /** Board centre on the table top, and the yaw from white's side to black's side. */
  board: { x: number; y: number; z: number; yaw: number; square: number };
  /** [white's chair, black's chair]. */
  seats: [SeatPose, SeatPose];
  /** Stand here to get the join prompt. */
  prompt: { x: number; z: number; r: number };
};

export type GameRoomLayout = {
  chess: [ChessStation, ChessStation];
  darts: {
    /** Board centre (the bull) and the direction it faces. Board radius in metres (outer double 0.170). */
    board: { x: number; y: number; z: number; yaw: number };
    /** The throw line: its centre and the yaw toward the board. */
    oche: { x: number; z: number; yaw: number; halfWidth: number };
    score: ScreenPose; // id "L26-DARTS"
    prompt: { x: number; z: number; r: number };
  };
  bowling: {
    /** Lane frame: the foul line's centre, and the unit vector down the lane (toward the pins). */
    foul: { x: number; z: number };
    down: { x: number; z: number };
    /** Lane length foul line to head pin, in metres (shared `LANE` must match). */
    length: number;
    /** Floor height of the lane top above the floor slab (0 if flush). */
    surfaceY: number;
    approach: { x0: number; z0: number; x1: number; z1: number };
    score: ScreenPose; // id "L26-BOWL"
    ballReturn: { x: number; z: number; yaw: number }; // where the ball comes up and settles
    rack: { x: number; z: number; yaw: number };
    prompt: { x: number; z: number; r: number };
  };
  draw: {
    rect: { x0: number; z0: number; x1: number; z1: number }; // = DRAW_CORNER_RECT
    screen: ScreenPose; // id "L26-DRAW"
  };
  board: ScreenPose; // id "L26-G1", the game board by the lift
};

export function gameRoomLayout(): GameRoomLayout;
```

The values are computed from the same constants `amenityFurniture` uses, so moving a piece moves the station. A test checks each pose sits on its piece (board on its table top, seats on the armchairs, the oche 2.37 m from the board face, `bowling.length === LANE.length`).

## Shared constants this spec reads

`web/src/shared/net/games/bowling/lane.ts` (already in main before this spec starts; owned by `game-room-server`, numbers only):

```ts
export const LANE = { length: 12, width: 1.05, gutter: 0.24, approach: 4, pinSpacing: 0.3048, pinHeight: 0.38, pinRadius: 0.0605, ballRadius: 0.109 };
```

`web/src/shared/net/games/draw/corner.ts`: `DRAW_CORNER_RECT`. This spec may change its numbers to fit the room; nothing else depends on the exact values.

## New kit pieces (`furnitureKit.ts`, `FURNITURE_SIZE`, `FURNITURE_TRIANGLES`)

| Type | Notes |
| --- | --- |
| `chessTable` | low square table, inlaid 8 x 8 board (cream `#efe3c8`-like and walnut from palette entries, no raw hex in code), border, turned legs |
| `floorLamp` | slim stem, fabric shade, emissive (no live light) |
| `dartboard` | round board: 20 segments in black and cream, treble and double rings in brand-safe red and green from the palette, bull, a thin wire spider (merged lines or thin boxes), number ring, a cabinet back disc; mounted by its back face (`mount: "wall"`) |
| `oche` | slim brushed metal strip flush with the floor |
| `barStool`, `highTable` | bar height |
| `bowlingLane` | one piece for the whole lane run: approach, lane boards, gutters, capping, dots, foul line, arrows, pin deck with spots, pit, curtain, masking unit (lit from below by an emissive strip, pattern from brand tokens) |
| `ballReturn` | hooded return with a rack top |
| `ballRack` | rack with five balls in brand colours (purple, blue, lime, yellow, lilac), finger holes |
| `screenStand` | the drawing corner's free-standing 16:9 panel (reuse the Meeting floor S4 build if it exists) |
| `gameScreen` | a slim wall or overhead screen frame with a dark face; the face is a named material slot (`screen`) the games replace with their canvas texture |

Lane looks:
- Boards: 39 strips as one mesh with a seam texture or thin dark lines (a small canvas texture made once is fine), material `MeshStandardMaterial` with low roughness (about 0.18) and the env map for gloss. No `transmission`, no new live lights.
- Approach: same texture, roughness about 0.4.
- Markings: decals at `DECAL_OFFSET` style polygon offset, or geometry 1 mm proud.
- Masking unit glow: emissive strip plus the bake (add a bake fixture in `bake/fixtures.ts` so the pin deck is lit in the lightmap).

Each new piece gets an AO stamp through `pnpm bake:ao` if the stamp tool supports code-built pieces (check `furnitureStamps.json`).

## Validator (`validateSpecialLayout`, level 26 branch)

Replace the meeting-room checks with:
- chess: 2 `chessTable` in `chess`, 4 armchairs in `chess`.
- darts: 1 `dartboard`, 1 `oche` 2.37 m (±2 cm) from the board face, at least 2 `barStool`.
- bowling: 1 `bowlingLane` inside the octagon, its pit clear of the Core, 1 `ballReturn`, 1 `ballRack`, a settee (sofa) in `bowling`.
- drawing: 1 `screenStand` inside `DRAW_CORNER_RECT`, seats inside it.
- cafeteria checks kept.
- every station prompt point reachable from the lift lobby (existing `reach`).
- every game screen pose inside the plate and below the ceiling.

## Bake

`pnpm bake --only amenity` (default and Halloween; 128 samples is fine if 512 takes too long, note which), then `pnpm bake:ao`. Commit `public/lightmaps/amenity-*.webp`, `bake/manifest.json`, `furnitureStamps.json`. `bake.lightmap.test.ts` passes.

## Tests

- `special.layout.test.ts`, `special.content.test.ts`, `special.walkable.test.ts`: new content and validator.
- `gameRoom.test.ts`: poses sit on their pieces; ids; `length === LANE.length`; `draw.rect === DRAW_CORNER_RECT`.
- Kit triangle budgets test covers the new types.
- Label tests use the new names.

## Risks

- The lane may not fit at 12 m with the columns. Then shorten it and update `LANE.length` in the shared file in the same change (the sim reads it).
- A big bake run can take 30 minutes. Use `--samples 128` if needed.
