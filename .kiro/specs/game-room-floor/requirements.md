# Requirements Document

## Introduction

Part 1 of the Game Room plan (written in `docs/plans/game-room.md`, folded into these specs). HQ level 26, the Amenity floor, becomes the **Game Room**: a chess room, a darts room, a bowling lane, a drawing corner, the snack bar and a game board by the lift. This spec builds the floor, its pieces and its fixed screens. The games themselves (rules, server, phone pad, play) are in `game-room-server` and `game-room-play`.

**Out of scope:** game rules, sockets, HUD, moving parts (pins, the bowled ball, darts in the board, the pinsetter's motion), screen content.

**Terms.**
- Station: where a game is joined: a chess table, the darts throw line (oche), the bowling approach, the drawing corner.
- Game screen: a fixed screen on the floor whose picture a later spec draws. Ids `L26-G1` (game board by the lift), `L26-DARTS` (darts score), `L26-BOWL` (bowling score, overhead), `L26-DRAW` (drawing corner).
- Drawing corner: a rect in the shared module (`DRAW_CORNER_RECT`), like the Meeting hall.

## Requirements

### 1. The floor is called Game Room

1. Everywhere a person reads the floor's name SHALL say "Game Room": the tablet's floor list, the map, the floor stack, the lift label, the floor directory, the Settings toggle ("Game Room floor").
2. The lift counter's short label SHALL be "Games".
3. Internal ids (`AMENITY_LEVEL`, `amenity`, lightmap file names, the stored setting key) SHALL stay.

### 2. Layout

1. Out of the lift, the floor SHALL read as four game areas round the snack bar.
2. The north glass room (today meeting room A) SHALL be the **chess room**: two chess tables, each with two armchairs facing across the board, a floor lamp and a side table, with room to stand and watch.
3. The south glass room (today meeting room B) SHALL be the **darts room**: a dartboard on the green feature wall's south face at regulation height (bull 1.73 m), a slim score screen beside it, an oche set in the floor 2.37 m from the board face, and bar stools with a high table behind the line.
4. The east side SHALL hold one **bowling lane** running front to back along the east glass: players stand at the front (+z, the windows) and bowl toward the back (-z).
5. The middle SHALL be the **drawing corner**: a big free-standing screen (like the Meeting floor's S4 panel) with a sofa and armchairs on a rug facing it, all inside `DRAW_CORNER_RECT`.
6. The front SHALL keep the cafeteria (snack bar) as it is.
7. A **game board** wall screen SHALL stand by the lift, visible from the lift lobby.
8. The meeting tables, their chairs, the two displays and the old game room seating SHALL be gone. The glass partitions, the green feature wall, the cafeteria and the plants SHALL stay.
9. Every station SHALL be reachable from the lift lobby, and the validator SHALL check one rule per game area (see design).

### 3. The bowling lane looks real

1. Lane: about 12 m from foul line to head pin, 1.05 m wide, a 0.24 m gutter each side, a 4 m approach in front, a pin deck and a pit behind.
2. Surface: light maple in 39 narrow boards with fine seams under a clear gloss (soft reflections of lights down its length); the approach the same wood, a little matte.
3. Markings: two rows of inlaid dots on the approach, a crisp foul line, seven dark arrows in a V about 4.5 m down, and a row of dots just before the arrows.
4. Rounded gutters in a darker material, and a raised capping strip between the lane and the wall.
5. A pale pin deck with ten spot marks (pins are drawn by `game-room-play`).
6. A dark pit with a black curtain; above it a masking panel across the lane end, lit from below so the deck glows, with a quiet pattern in brand colours, no logo.
7. A hooded ball return beside the approach and a ball rack with five balls in brand-token colours with finger holes.
8. A settee and a small table beside the approach.
9. The overhead score screen `L26-BOWL` hung above the approach facing the players.

### 4. Chess, darts and drawing pieces look good

1. Chess tables: low tables with an inlaid board (cream and walnut squares, a wood border). Pieces are drawn by `game-room-play`.
2. Dartboard: a real sisal board look (black and cream segments, red and green rings, a wire spider and number ring) on a round cabinet back. The oche is a slim metal strip in the floor.
3. The drawing corner screen is a big 16:9 panel on a stand, thin black edge, like the Meeting floor's S4.
4. All new pieces SHALL be code-built in the kit (`furnitureKit.ts`), with sizes in `FURNITURE_SIZE` and triangle budgets in `FURNITURE_TRIANGLES`; repeated small parts are instanced or merged.
5. Colours SHALL come from brand tokens and the palette, so both themes work. No pink.

### 5. Station data for the games

1. A pure module SHALL export where every station, seat and game screen is (`GAME_ROOM`, shape in design), so the games never hard-code positions.
2. `DRAW_CORNER_RECT` SHALL live in the shared module (`web/src/shared/net/games/draw/corner.ts`) and be re-exported by the floor module.

### 6. Bake and budget

1. The lightmaps for the Game Room SHALL be re-baked (default and Halloween) and the floor contact stamps re-made, so the stale-bake test passes.
2. The floor SHALL stay inside the indoor budget (about 100 to 200 draw calls, under 2.8M triangles counted over all passes).
