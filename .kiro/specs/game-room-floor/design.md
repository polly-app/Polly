# Design: Game Room floor

## Overview

Level 26 is drawn on `Plate_0` (34 m across) as one open floor with no partitions (`amenityPartitions` is empty). The Core's side faces are clad as feature walls: deep green on the west, slate blue on the east (`amenityFeatures`). `amenityFurniture` and `amenityZones` in `interior/specialLayout.ts` are rewritten for the game areas. New pieces go in the kit (`gameRoomKit.ts`) or are downloaded models (`modelKit.ts`). A new pure module, `interior/gameRoom.ts`, says where every station, seat and game screen is; the games read only that.

Coordinates: HQ-local metres, +z toward the plaza (front, windows), the Core and the lift at the back (-z, from `liftFrame`). `rot` is quarter turns; a piece faces its local +z.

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
| Chess lounge | `chess` | -16.4, -11.2, -9.0, -3.0 | two chess tables (x -14.0 and -10.8, z -5.6), each with two Chesterfields across the board (black north, white south) on a rug under a pendant; bookcases on the darts wall's back, side tables with a banker's lamp and a globe, brass floor lamps |
| Darts bay | `darts` | -8.9, -11.2, -3.6, -6.8 | a black brick wall with its east face at x -8.6; the dart cabinet and board on it (z -9.75, bull y 1.73, facing east), score screen beside it (z -7.75), oche strip 2.37 m out from the board face, a track spot, a high table with two bar stools and a pendant behind the line |
| Bowling | `bowling` | 7.6, -12.9, 14.2, 16.6 | a lane pair, centre line x 12.2, back edge z -12.72, lanes running toward -z (lane 1, the west one, is played); a score screen over each approach; the ball return behind the approaches (z 13.05); a diner booth, a corner booth, a shoe rack and a sports bag |
| Drawing corner | `drawing` | `DRAW_CORNER_RECT` (-16.4, 1.0, -9.4, 9.2) | the 16:9 screen on a stand at x -15.95, z 5.0 facing east, a sofa across a coffee table and two accent chairs on a big rug facing it; a drawing table, an easel, a chalkboard, poufs |
| Bar | `cafeteria` | -9.6, 11.6, 7.4, 16.6 | back bar with bottles on the front glass, counter with four stools, two high tables with stools, pendants |
| Game board | `gameRoom` | on the Core's east face (z -14.7) | wall screen `L26-G1`, facing east; the arcade cabinets, pool table and foosball in the same zone |

Check every number against the octagon (`insideOctagon` with the wall inset), the columns (`columnBlockers`) and the ceiling height (`clearHeight(26)`) before fixing it. On `Plate_0` the lanes fit at regulation length (18.29 m).

The walk from the lift to the snack bar and the lane may pass the drawing corner but should not cut between its screen and its seats. The game-room-server rule that you must stay in the corner 2 s to count as in it makes passing by harmless.

New zone cells (`chess`, `darts`, `bowling`, `drawing`, `retro`, `sports`) and zone types (`chessRoom`, `dartsRoom`, `bowling`, `drawingCorner`) go in `interior/types.ts`. Remove `meetingA`, `meetingB` from level 26 (keep the types if other floors use them).

## `interior/gameRoom.ts` (pure, the games' only source of positions)

```ts
/** A fixed screen: centre, the direction it faces (yaw, radians, 0 faces +z), size in metres, and how far its top leans back. */
export type ScreenPose = { id: string; x: number; y: number; z: number; yaw: number; w: number; h: number; tilt?: number };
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
    sign: ScreenPose; // id "L26-DARTS-SIGN"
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
    score: ScreenPose; // id "L26-BOWL", over lane 1
    board: ScreenPose; // id "L26-BOWL2", over lane 2: the day's board
    mask: ScreenPose; // id "L26-MASK", the masking unit's picture
    ballReturn: { x: number; z: number; mouthZ: number; y: number; yaw: number }; // where the ball comes out and settles
    other: { x: number; z: number }; // lane 2's foul line: it stands racked
    prompt: { x: number; z: number; r: number };
  };
  draw: {
    rect: { x0: number; z0: number; x1: number; z1: number }; // = DRAW_CORNER_RECT
    screen: ScreenPose; // id "L26-DRAW"
  };
  board: ScreenPose; // id "L26-G1", the game board on the Core's east face
  posters: ScreenPose[]; // the retro corner's posters
  pinballArt: ScreenPose[]; // the pinball backboxes
  arcade: { screen: ScreenPose; marquee?: ScreenPose }[]; // the arcade cabinets' screens
  signs: [ScreenPose, ScreenPose]; // the neon sign over the walk from the lift
};

export function gameRoomLayout(): GameRoomLayout;
```

The values are computed from the same constants `amenityFurniture` uses (`GAME_ROOM_PLAN`, `gameRoomPieces()`), so moving a piece moves the station. A test checks each pose sits on its piece (board on its table top, seats on the Chesterfields, the oche 2.37 m from the board face, `bowling.length === LANE.length`).

## Shared constants this spec reads

`web/src/shared/net/games/bowling/lane.ts` (already in main before this spec starts; owned by `game-room-server`, numbers only):

```ts
export const LANE = { length: 18.29, width: 1.05, gutter: 0.24, approach: 4.57, pinSpacing: 0.3048, pinHeight: 0.38, pinRadius: 0.0605, ballRadius: 0.109 };
```

`web/src/shared/net/games/draw/corner.ts`: `DRAW_CORNER_RECT`. This spec may change its numbers to fit the room; nothing else depends on the exact values.

## New kit pieces (`furnitureKit.ts`, `FURNITURE_SIZE`, `FURNITURE_TRIANGLES`)

| Type | Notes |
| --- | --- |
| `chessTable` | low square table, inlaid 8 x 8 board (cream `#efe3c8`-like and walnut from palette entries, no raw hex in code), border, turned legs |
| `floorLamp` | slim stem, fabric shade, emissive (no live light). Built, not placed: the lounge uses the brass floor lamp model |
| `dartboard` | a downloaded model (`dartboard`), its face repainted to regulation by `paint_dartboard.mjs`, hung in the `dartCabinet` model; mounted by its back face (`mount: "wall"`) |
| `oche` | slim brushed metal strip flush with the floor |
| `barStool`, `highTable` | bar height. The bar stool is a downloaded model (`bar_stool`) |
| `bowlingLane` | one piece for the lane pair: one approach, each lane's boards, gutters (edged with an LED strip), capping and the division between, dots, foul line, arrows, pin deck with spots, pit, curtain, kickbacks, one masking unit across both ends (lit from below by an emissive strip; its picture is the `L26-MASK` screen) |
| `ballReturn` | a downloaded model (`ball_return`) with its rack of balls |
| `ballRack` | rack with five balls in brand colours (purple, blue, lime, yellow, lilac), finger holes. Built, not placed |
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
- the areas `cafeteria`, `chess`, `darts`, `bowling`, `drawing`, `gameRoom` exist.
- chess: 2 `chessTable` in `chess`, 4 `chesterfield` in `chess`.
- darts: 1 `dartboard`, 1 `oche` 2.37 m (±2 cm) from the board face, and the darts station on the board.
- bowling: 1 `bowlingLane` (the pair) inside the octagon, its pits clear of the Core, 1 `ballReturn`, somewhere to sit (`sofa`, `dinerBooth` or `cornerBooth`) in `bowling`.
- drawing: 1 `screenStand` inside `DRAW_CORNER_RECT`, at least 3 seats (sofa, armchair or accent chair) inside it.
- bar: 1 `barCounter` and 1 `backBar`, at least 6 `barStool` in `cafeteria`.
- at least 2 `arcade` and 1 `poolTable`.
- every station prompt point reachable from the lift lobby (existing `reach`).
- every game screen pose inside the plate and below the ceiling, and the overhead score screen under the ceiling.

## Bake

`pnpm bake --only amenity` (128 samples is fine if 512 takes too long, note which), then `pnpm bake:ao`. Commit `public/lightmaps/amenity.webp` (one lightmap, no theme variant), `bake/manifest.json`, `furnitureStamps.json`. `bake.lightmap.test.ts` passes. The floor is lit by its own light pieces (`gameRoomLights` in `bake/fixtures.ts`), not the office grid.

## Tests

- `special.layout.test.ts`, `special.content.test.ts`, `special.walkable.test.ts`: new content and validator.
- `gameRoom.test.ts`: poses sit on their pieces; ids; `length === LANE.length`; `draw.rect === DRAW_CORNER_RECT`.
- Kit triangle budgets test covers the new types.
- Label tests use the new names.

## Risks

- The lane may not fit at 12 m with the columns. Then shorten it and update `LANE.length` in the shared file in the same change (the sim reads it).
- A big bake run can take 30 minutes. Use `--samples 128` if needed.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plate and walls: `Plate_1` with the two glass meeting rooms kept -> `Plate_0`, one open floor, no partitions; the Core's west face clad deep green and its east face slate blue (`web/src/office/interior/specialFloors.ts`, `web/src/office/interior/specialLayout.ts`).
- Settings toggle "Game Room floor" -> the toggle is in the dev panel (`web/src/office/interior/DevPanel.tsx`).
- Chess room in meeting room A, armchairs, a floor lamp -> a chess lounge along the west glass, Chesterfields, a pendant over each table, bookcases, side tables, a globe and brass floor lamps (`web/src/office/interior/specialLayout.ts`).
- Darts on the green wall's south face in meeting room B -> a freestanding black brick wall facing the lift, the board in a dart cabinet, a DARTS sign, a track spot (`web/src/office/interior/gameRoom.ts`, `web/src/office/interior/specialLayout.ts`).
- One 12 m lane with a 4 m approach -> a lane pair at regulation 18.29 m with a 4.57 m approach; lane 1 is played, lane 2 stands racked (`web/src/shared/net/games/bowling/lane.ts`, `web/src/office/interior/gameRoom.ts`).
- Ball return and ball rack beside the approach, a settee -> one downloaded ball return with its rack behind the approaches; the kit's `ballRack` is built but not placed; a diner booth and a corner booth (`web/src/office/interior/modelKit.ts`, `web/src/office/interior/specialLayout.ts`).
- One overhead screen `L26-BOWL` -> `L26-BOWL` over lane 1 and `L26-BOWL2` (the day's board) over lane 2; the masking unit's picture is the screen `L26-MASK` (`web/src/office/interior/gameRoom.ts`, `web/src/office/games/roomArt.ts`).
- Drawing corner in the middle -> by the west glass, screen facing east, with accent chairs, a drawing table, an easel, a chalkboard and poufs; `DRAW_CORNER_RECT` is -16.4, 1.0, -9.4, 9.2 (`web/src/shared/net/games/draw/corner.ts`).
- Cafeteria kept as it is -> a bar along the front glass with a counter, a back bar with bottles, stools and high tables (`web/src/office/interior/specialLayout.ts`).
- Game board on the Core front face by the lift, facing +z -> on the Core's east face, facing east (`web/src/office/interior/gameRoom.ts`).
- `gameRoomLayout()` shape -> adds the darts sign, `L26-BOWL2`, `L26-MASK`, a ball return with mouth and height, lane 2's foul line, posters, pinball art, arcade screens and the neon sign; no `rack`; `ScreenPose` has `tilt` (`web/src/office/interior/gameRoom.ts`).
- All pieces code-built in `furnitureKit.ts` -> the chess table, oche, lane, screens and a few small pieces in `gameRoomKit.ts`; the dartboard, ball return, bar stool and most furniture are downloaded models (`web/src/office/interior/gameRoomKit.ts`, `web/src/office/interior/modelKit.ts`).
- Validator: armchairs, bar stools at the oche, a ball rack and a sofa -> Chesterfields, no stool rule, no rack rule, a sofa or booth for bowling, plus bar, arcade and pool table rules (`web/src/office/interior/specialLayout.ts`).
- Lightmaps `amenity-*.webp` for default and Halloween -> one `amenity.webp` (`web/public/lightmaps/`, `web/src/office/interior/bake/manifest.json`).
