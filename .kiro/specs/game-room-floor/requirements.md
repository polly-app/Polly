# Requirements Document

## Introduction

Part 1 of the Game Room plan (written in `docs/plans/game-room.md`, folded into these specs). HQ level 26, the Amenity floor, becomes the **Game Room**: a chess lounge, a darts bay, a pair of bowling lanes, a drawing corner, the bar and a game board on the Core. This spec builds the floor, its pieces and its fixed screens. The games themselves (rules, server, phone pad, play) are in `game-room-server` and `game-room-play`.

**Out of scope:** game rules, sockets, HUD, moving parts (pins, the bowled ball, darts in the board, the pinsetter's motion), screen content.

**Terms.**
- Station: where a game is joined: a chess table, the darts throw line (oche), the bowling approach, the drawing corner.
- Game screen: a fixed screen on the floor whose picture a later spec draws. Ids `L26-G1` (game board on the Core's east face), `L26-DARTS` (darts score), `L26-BOWL` (bowling score, overhead on lane 1), `L26-BOWL2` (the day's board, overhead on lane 2), `L26-DRAW` (drawing corner).
- Drawing corner: a rect in the shared module (`DRAW_CORNER_RECT`), like the Meeting hall.

## Requirements

### 1. The floor is called Game Room

1. Everywhere a person reads the floor's name SHALL say "Game Room": the tablet's floor list, the map, the floor stack, the lift label, the floor directory, the dev panel toggle ("Game Room floor").
2. The lift counter's short label SHALL be "Games".
3. Internal ids (`AMENITY_LEVEL`, `amenity`, lightmap file names, the stored setting key) SHALL stay.

### 2. Layout

1. Out of the lift, the floor SHALL be one open room on Plate_0 (no partitions), with the game areas round it and the bar at the front.
2. The west side SHALL hold the **chess lounge** along the glass: two chess tables, each with two Chesterfields facing across the board on a rug under a brass pendant, with bookcases, side tables with a banker's lamp and a globe, and brass floor lamps, with room to stand and watch.
3. The **darts bay** SHALL be a freestanding black brick wall west of the walk from the lift, its face toward the lift: a dartboard in a cabinet at regulation height (bull 1.73 m), a slim score screen beside it, a lit DARTS sign above, an oche set in the floor 2.37 m from the board face, a spot on the board, and two bar stools with a high table behind the line.
4. The east side SHALL hold a pair of **bowling lanes** running front to back along the east glass (lane 1, the west one, is played; lane 2 stands racked): players stand at the front (+z, the windows) and bowl toward the back (-z).
5. The **drawing corner** SHALL be by the west glass: a big free-standing screen facing east, with a sofa across a coffee table and two accent chairs on a rug facing it, the screen and seats inside `DRAW_CORNER_RECT`; a drawing table, an easel, a chalkboard and poufs round it.
6. The front SHALL hold the bar along the front glass: a counter, a back bar with bottles on its shelves, bar stools and high tables.
7. A **game board** wall screen SHALL hang on the Core's east face, facing east.
8. The meeting tables, their chairs, the two displays and the old game room seating SHALL be gone. There are no glass partitions. The Core's west face SHALL be clad deep green and its east face slate blue.
9. Every station SHALL be reachable from the lift lobby, and the validator SHALL check one rule per game area (see design).

### 3. The bowling lane looks real

1. Lane: 18.29 m (60 ft) from foul line to head pin, 1.05 m wide, a 0.24 m gutter each side, a 4.57 m approach in front, a pin deck and a pit behind.
2. Surface: light maple in 39 narrow boards with fine seams under a clear gloss (soft reflections of lights down its length); the approach the same wood, a little matte.
3. Markings: two rows of inlaid dots on the approach, a crisp foul line, seven dark arrows in a V about 4.5 m down, and a row of dots just before the arrows.
4. Rounded gutters in a darker material, and a raised capping strip between the lane and the wall.
5. A pale pin deck with ten spot marks (pins are drawn by `game-room-play`).
6. A dark pit with a black curtain; above it one masking unit across both lane ends, lit from below so the deck glows. Its picture is the screen `L26-MASK`: a lane number over each lane, pins and light lines between, on deep violet.
7. A hooded ball return with its rack of balls (a downloaded model) behind the approaches. The kit's ball rack with five balls is built but not placed.
8. A diner booth and a corner booth behind the approaches, with a shoe rack and a sports bag.
9. The overhead score screen `L26-BOWL` hung above lane 1's approach facing the players, and `L26-BOWL2` above lane 2's.

### 4. Chess, darts and drawing pieces look good

1. Chess tables: low tables with an inlaid board (cream and walnut squares, a wood border). Pieces are drawn by `game-room-play`.
2. Dartboard: a downloaded board model with its face repainted to regulation, hung in a downloaded wooden dart cabinet. The oche is a slim metal strip in the floor.
3. The drawing corner screen is a big 16:9 panel on a stand, thin black edge, like the Meeting floor's S4.
4. The chess table, oche, bowling lane, screens and a few small pieces SHALL be code-built in the kit (`gameRoomKit.ts`); the rest are downloaded models (`modelKit.ts`). Sizes are in `FURNITURE_SIZE` and triangle budgets in `FURNITURE_TRIANGLES`; repeated small parts are instanced or merged.
5. Colours SHALL come from brand tokens and the palette, so both themes work, except a few fixed tones in the kit (bottle glass, plant pots, the darts wall's steel) and the models' own textures. No pink.

### 5. Station data for the games

1. A pure module SHALL export where every station, seat and game screen is (`GAME_ROOM`, shape in design), so the games never hard-code positions.
2. `DRAW_CORNER_RECT` SHALL live in the shared module (`web/src/shared/net/games/draw/corner.ts`) and be re-exported by the floor module.

### 6. Bake and budget

1. The Game Room's lightmap (one file, `amenity.webp`) SHALL be re-baked and the floor contact stamps re-made, so the stale-bake test passes.
2. The floor SHALL stay inside the indoor budget (about 100 to 200 draw calls, under 2.8M triangles counted over all passes).
