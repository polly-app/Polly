// The hand-authored special floors of the HQ: the Game Room (level 26, Plate_1; ids say "amenity"), the CEO
// office (level 27, Plate_2) and the Meeting floor (level 28, Plate_0, in meetingFloor.ts), and the
// validator that checks them. Pure: no React, Three.js or browser imports. No seed: equal
// arguments give equal layouts.
//
// Coordinates are HQ-local metres, +z toward the plaza. `rot` is quarter turns about +y, and a
// piece faces its local +z (rot 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x). Sizes come from
// `FURNITURE_SIZE`, the single source of footprints.

import { displayOn, featureBlockers, featureWall } from "./featureWalls";
import { boundsOf } from "./footprint";
import { DARTBOARD, FURNITURE_SIZE, furnitureBlockers, GAME_SCREENS, OCHE, place, type Rot } from "./furniture";
import { DRAW_CORNER_RECT, GAME_ROOM_PLAN, gameRoomLayout, gameRoomPieces, gameRoomPrompts, gameRoomScreens } from "./gameRoom";
import { growRect, insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "./geom";
import { liftFrame } from "./liftFrame";
import { meetingLayout, tucksUnder, validateMeetingLayout } from "./meetingFloor";
import { wallLineCorners } from "./panelPosts";
import { clearHeight, columnBlockers, coreBlockers } from "./shell";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, MEETING_LEVEL, plateFor, PLATES, type SpecialLevel } from "./specialFloors";
import type { Blocker, CellId, Feature, FloorLayout, Placement, Rect, SpecialZoneId } from "./types";

/** Height and thickness of the interior glass partitions of the Game Room. */
export const PARTITION_HEIGHT = 2.7;
export const PARTITION_THICKNESS = 0.1;
/** The line (x) of the chess and darts rooms' door wall, and the narrowest doorway the validator accepts. */
export const DOOR_LINE_X = -6.5;
export const MIN_DOORWAY = 1.4;
/** Blockers are grown by this much when checking reachability (body margin plus a little slack). */
export const REACH_MARGIN = 0.42;
/** Grid step of the reachability flood fill. */
const REACH_STEP = 0.1;
/** Smallest Big_Window span of the CEO office, in metres. */
export const MIN_WINDOW_SPAN = 6.0;

type Zone = FloorLayout["zones"][number];

const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

/**
 * The Big_Window of the CEO office: the whole front face of Plate_2 (toward the plaza and the
 * city), between its two end posts. The back face holds the Core.
 */
export function bigWindowSpan(): { x0: number; x1: number; z: number } {
  const [, , , , a, b] = wallLineCorners(PLATES[2]);
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z: a[1] };
}

// --- CEO office (level 27) -------------------------------------------------------------------

/**
 * The CEO suite, zoned so that no stretch of floor is left bare. Out of the lift (back face): the
 * assistant's desk on one side of the aisle and a waiting bench on the other. Across the room the
 * CEO sits at the L-desk facing the lift, with a library wall of bookcases and a credenza in front
 * of the Big_Window behind. West: a large lounge (two leather sofas face to face on a big rug,
 * a lounge chair, side tables, lamps) facing the media wall, and a reading nook by the window.
 * East: a glass-walled meeting room (its north wall painted deep green, with the display), a
 * coffee bar with stools by the window, and a credenza that divides the meeting room from the
 * library corner. Bookcases line both side faces of the Core, each side with a reading chair.
 * Plants only where they frame something: the desk and the lift.
 */
function ceoFurniture(): Placement[] {
  const p = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => place(type, x, z, rot, cell, yaw);
  const Q = Math.PI / 2;
  const out: Placement[] = [
    // Executive desk, the CEO facing -z (the room and the lift) with the window behind.
    p("rug", 0, 5.4, 0, "executive"),
    p("executiveDesk", 0, 6.7, 2, "executive"),
    p("executiveChair", 0, 7.17, 2, "executive"),
    p("monitor", -0.15, 6.02, 0, "executive"),
    p("guestChair", -0.78, 4.5, 0, "executive", 0.2),
    p("guestChair", 0.78, 4.5, 0, "executive", -0.2),
    // The library wall behind the desk: a low credenza in the middle (the view stays open) between
    // two bookcases, tall plants at the ends.
    p("credenza", 0, 9.6, 2, "executive"),
    p("bookcase", -2.3, 9.62, 2, "executive"),
    p("bookcase", 2.3, 9.62, 2, "executive"),
    p("tallPlant", -3.6, 9.0, 0, "executive"),
    p("tallPlant", 3.6, 9.0, 0, "executive"),
    // Arrival: the assistant's desk east of the aisle, a waiting bench west of it, plants framing the lift.
    p("desk", 3.3, -3.3, 3, "assistant"),
    p("monitor", 3.12, -3.3, 1, "assistant"),
    p("chair", 4.12, -3.3, 3, "assistant"),
    p("sofa", -3.3, -3.3, 1, "assistant"),
    p("tallPlant", -3.3, -5.2, 0, "common"),
    p("tallPlant", 3.3, -5.2, 0, "common"),
    // On the walk from the lift to the desk: a sitting group on a big rug.
    p("rugLarge", 0, 1.4, 0, "common"),
    p("coffeeTable", 0, 1.4, 0, "common"),
    p("armchair", -1.35, 1.4, 1, "common"),
    p("armchair", 1.35, 1.4, 3, "common"),
    // Lounge: two leather sofas face to face on a big rug, a lounge chair closing the group, side
    // tables at the sofa ends, all facing the media wall in front of the west glass.
    p("wallScreen", -10.03, 0, 1, "lounge"),
    p("rugLarge", -6.5, 0, 1, "lounge"),
    p("leatherSofa", -6.4, -1.75, 0, "lounge"),
    p("leatherSofa", -6.4, 1.75, 2, "lounge"),
    p("coffeeTable", -6.4, 0, 1, "lounge"),
    p("loungeChair", -4.15, 0, 3, "lounge", -Q),
    p("sideTable", -7.85, -1.75, 0, "lounge"),
    p("sideTable", -7.85, 1.75, 0, "lounge"),
    // The reading nook by the window.
    p("rugAlt", -5.8, 6.1, 0, "common"),
    p("loungeChair", -6.9, 6.1, 1, "common", Q),
    p("loungeChair", -4.7, 6.1, 3, "common", -Q),
    p("sideTable", -5.8, 6.1, 0, "common"),
    // The glass meeting room on the east side (its walls come from ceoPartitions): the table on
    // the room's centre line, its far end toward the display on the north wall.
    p("rugAlt", 7.45, BOARD_Z, 1, "boardroom"),
    p("meetingTable", 7.45, BOARD_Z, 1, "boardroom"),
    // Coffee bar by the east window: a counter with three stools and a fridge.
    p("kitchenCounter", 6.6, 6.4, 3, "bar"),
    p("fridge", 6.6, 8.15, 3, "bar"),
    // A low credenza dividing the meeting room from the library corner.
    p("credenza", 6.8, -3.4, 0, "common"),
    // The library either side of the Core: two bookcases on each side face, and a reading chair
    // with a side table angled toward them, a stride off the shelves so the corner stays open.
    p("bookcase", -4.23, -8.9, 3, "library"),
    p("bookcase", -4.23, -7.6, 3, "library"),
    p("bookcase", 4.23, -8.9, 1, "library"),
    p("bookcase", 4.23, -7.6, 1, "library"),
    p("loungeChair", -6.4, -7.0, 0, "library", 0.6),
    p("sideTable", -7.4, -7.9, 0, "library"),
    p("loungeChair", 6.4, -7.0, 0, "library", -0.6),
    p("sideTable", 7.4, -7.9, 0, "library"),
  ];
  for (const dz of [-0.8, 0, 0.8]) {
    out.push(p("chair", 6.47, BOARD_Z + dz, 1, "boardroom"));
    out.push(p("chair", 8.43, BOARD_Z + dz, 3, "boardroom"));
  }
  out.push(p("chair", 7.45, BOARD_Z + 1.6, 2, "boardroom"));
  for (const z of [5.6, 6.4, 7.2]) out.push(p("stool", 5.75, z, 1, "bar"));
  return out;
}

/** Centre of the CEO meeting table: 1.6 m clear between its north end and the display. */
const BOARD_Z = 1.1;

/** The CEO meeting room's feature wall: its north glass wall clad deep green, the display on it. */
const ceoFeatures = (): Feature[] => [featureWall(5.05, -1.8, 9.9, -1.8, PARTITION_HEIGHT + 0.02, "accentMeeting"), displayOn(7.45, -1.8, 0, 1)];

/** The glass meeting room: north and south walls to the facade, a west wall with a 1.6 m door. */
function ceoPartitions(): Blocker[] {
  const t = PARTITION_THICKNESS / 2;
  const west = 5.0;
  const east = 9.9;
  return [
    wall(west - t, -1.8 - t, east, -1.8 + t),
    wall(west - t, 3.6 - t, east, 3.6 + t),
    wall(west - t, -1.8 - t, west + t, 1.95),
  ];
}

const ceoZones = (): Zone[] => [
  { cell: "executive", type: "executive", rect: rect(-3.2, 3.6, 3.2, 9.8), approach: [1.9, 3.9] },
  { cell: "lounge", type: "lounge", rect: rect(-10.0, -3.4, -3.6, 3.0), approach: [-4.6, -2.7] },
  { cell: "boardroom", type: "meetingRoom", rect: rect(5.06, -1.74, 9.9, 3.54), approach: [5.6, 2.9] },
  { cell: "library", type: "library", rect: rect(4.0, -10.0, 8.2, -5.9), approach: [5.0, -6.2] },
  { cell: "assistant", type: "arrival", rect: rect(1.6, -4.0, 4.8, -1.6), approach: [2.3, -1.7] },
  { cell: "bar", type: "bar", rect: rect(4.6, 4.8, 7.4, 8.9), approach: [5.0, 4.95] },
];

// --- The Game Room (level 26) ---------------------------------------------------------------

const wall = (x0: number, z0: number, x1: number, z1: number): Blocker => ({
  rect: rect(x0, z0, x1, z1),
  height: PARTITION_HEIGHT,
  kind: "wall",
  partition: true,
  glass: true,
});

/**
 * Two glass rooms on the west side (chess north, darts south): end walls, a cross wall and a door
 * wall with two 1.6 m doorways. Every wall is glass; the cross wall between the rooms is clad as
 * their shared deep green feature wall (amenityFeatures), the dartboard on its south face.
 */
function amenityPartitions(): Blocker[] {
  const t = PARTITION_THICKNESS / 2;
  const west = -13.4;
  const east = DOOR_LINE_X + t;
  return [
    wall(west, -5 - t, east, -5 + t),
    wall(west, 5 - t, east, 5 + t),
    wall(west, -t, east, t),
    wall(DOOR_LINE_X - t, -5 - t, DOOR_LINE_X + t, -3.3),
    wall(DOOR_LINE_X - t, -1.7, DOOR_LINE_X + t, 1.7),
    wall(DOOR_LINE_X - t, 3.3, DOOR_LINE_X + t, 5 + t),
  ];
}

/**
 * The Game Room: four game areas round the snack bar. Out of the lift: the game board on the
 * Core beside the lift, the drawing corner ahead and to the left, the snack bar at the front by
 * the windows, the bowling lane along the east glass, and through the glass doors on the west the
 * chess room (north) and the darts room (south), either side of the green wall. Every number a
 * game reads comes from `GAME_ROOM_PLAN` (gameRoom.ts).
 */
function amenityFurniture(): Placement[] {
  const out: Placement[] = [];
  const add = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => out.push(place(type, x, z, rot, cell, yaw));
  const P = GAME_ROOM_PLAN;
  const at = gameRoomPieces();

  // Snack bar, at the front by the windows: a servery of three counters facing the windows, and
  // three tables with four chairs each.
  for (const x of [-2.6, 0, 2.6]) add("kitchenCounter", x, 5.9, 0, "cafeteria");
  add("fridge", 4.2, 5.92, 0, "cafeteria");
  for (const x of [-5.2, 0, 5.2]) {
    add("diningTable", x, 9.6, 0, "cafeteria");
    add("chair", x - 0.45, 9.6 - 0.85, 0, "cafeteria"); // north side, faces the table (+z)
    add("chair", x + 0.45, 9.6 - 0.85, 0, "cafeteria");
    add("chair", x - 0.45, 9.6 + 0.85, 2, "cafeteria"); // south side, faces -z
    add("chair", x + 0.45, 9.6 + 0.85, 2, "cafeteria");
  }
  add("tallPlant", -7.6, 6.2, 0, "cafeteria");
  add("tallPlant", 7.6, 6.2, 0, "cafeteria");

  // The chess room (north): two tables on a rug each, black's armchair north and white's south
  // across the board, a floor lamp and a side table by each; standing room by the door.
  at.chessTables.forEach(({ x, z }, i) => {
    add("rugAlt", x, z, 1, "chess");
    add("chessTable", x, z, 0, "chess");
    add("armchair", x, z - P.chess.seat, 0, "chess"); // black, faces +z
    add("armchair", x, z + P.chess.seat, 2, "chess"); // white, faces -z
    // The west table's lamp and side table stand by the glass; the east table's by the door's
    // north jamb, so the walk along the green wall to the far table stays open.
    if (i === 0) {
      add("floorLamp", x - 1.15, z - 0.9, 0, "chess");
      add("sideTable", x - 1.15, z + 0.9, 0, "chess");
    } else {
      add("floorLamp", -7.35, -4.45, 0, "chess");
      add("sideTable", -7.6, -3.6, 0, "chess");
    }
  });
  add("tallPlant", -12.85, -4.45, 0, "chess");

  // The darts room (south): the board on the green wall, its score screen beside it, the oche in
  // the floor, and behind the line a high table with two bar stools; a lamp and a plant by the door.
  add("dartboard", at.dartboard.x, at.dartboard.z, 0, "darts");
  add("scoreScreen", at.scoreScreen.x, at.scoreScreen.z, 0, "darts");
  add("oche", at.oche.x, at.oche.z, 0, "darts");
  add("highTable", -9.2, 3.75, 0, "darts");
  add("barStool", -9.85, 3.75, 0, "darts");
  add("barStool", -8.55, 3.75, 0, "darts");
  add("credenza", -11.3, 4.68, 2, "darts");
  add("floorLamp", -7.25, 0.6, 0, "darts");
  add("tallPlant", -12.85, 4.4, 0, "darts");
  add("tallPlant", -7.3, 4.25, 0, "darts");

  // Bowling: the lane along the east glass, the score overhead at the foul line, the ball return
  // and the rack west of the approach, a settee and a small table beside them.
  add("bowlingLane", at.lane.x, at.lane.z, 0, "bowling");
  add("overheadScreen", at.overheadScreen.x, at.overheadScreen.z, 0, "bowling");
  add("ballReturn", at.ballReturn.x, at.ballReturn.z, 0, "bowling");
  add("ballRack", at.ballRack.x, at.ballRack.z, 1, "bowling");
  add("sofa", 8.55, 7.6, 1, "bowling");
  add("sideTable", 8.55, 9.1, 0, "bowling");
  add("tallPlant", 12.8, 6.5, 0, "bowling");

  // The drawing corner: the screen on its stand facing east, a sofa and two armchairs facing it
  // on a big rug round a coffee table, a floor lamp by the sofa.
  const sx = at.screenStand.x;
  const sz = at.screenStand.z;
  add("rugLarge", -3.05, sz, 1, "drawing");
  add("screenStand", sx, sz, 1, "drawing");
  add("sofa", -1.6, sz, 3, "drawing");
  add("coffeeTable", -2.85, sz, 1, "drawing");
  const face = sx + GAME_SCREENS.stand.face;
  for (const dz of [-1.7, 1.7]) {
    const [x, z] = [-3.15, sz + dz];
    add("armchair", x, z, 3, "drawing", Math.atan2(face - x, sz - z));
  }
  add("floorLamp", -1.35, sz + 1.75, 0, "drawing");

  // The game board on the Core's east flank, beside the lift.
  add("gameScreen", at.gameScreen.x, at.gameScreen.z, 0, "common");
  // The concourse between the lift and the lane: two high tables with stools, a plant.
  for (const z of [-0.4, 2.4]) {
    add("highTable", 5.4, z, 0, "common");
    add("barStool", 4.75, z, 0, "common");
    add("barStool", 6.05, z, 0, "common");
  }
  add("tallPlant", 7.3, 4.3, 0, "common");
  // Either side of the Core: a tall plant by the glass.
  for (const s of [-1, 1]) add("tallPlant", s * 7.2, -11.6, 0, "common");
  return out;
}

/** The cross wall between the chess and darts rooms, clad deep green (the dartboard hangs on it). */
const amenityFeatures = (): Feature[] => [featureWall(-13.4, 0, DOOR_LINE_X - PARTITION_THICKNESS / 2, 0, PARTITION_HEIGHT + 0.02, "accentMeeting")];

const amenityZones = (): Zone[] => [
  { cell: "cafeteria", type: "cafeteria", rect: rect(-8, 5.3, 8, 12.6), approach: [0, 7.4] },
  { cell: "chess", type: "chessRoom", rect: rect(-13.3, -4.85, -6.65, -0.15), approach: [-7.4, -2.5] },
  { cell: "darts", type: "dartsRoom", rect: rect(-13.3, 0.15, -6.65, 4.85), approach: [-7.4, 2.5] },
  { cell: "bowling", type: "bowling", rect: rect(8.1, -9.4, 13.3, 10.4), approach: [11.0, 7.0] },
  { cell: "drawing", type: "drawingCorner", rect: { ...DRAW_CORNER_RECT }, approach: [-1.0, -2.4] },
  { cell: "common", type: "open", rect: rect(1.6, -3.4, 7.9, 4.9) },
];

// --- Layouts ---------------------------------------------------------------------------------

/** The layout of a special floor. Throws `RangeError` for any other level. */
export function specialLayout(level: SpecialLevel): FloorLayout {
  if (!isSpecialLevel(level)) throw new RangeError(`specialLayout: level ${level} is not a special level`);
  if (level === MEETING_LEVEL) return meetingLayout();
  const amenity = level === AMENITY_LEVEL;
  const furniture = amenity ? amenityFurniture() : ceoFurniture();
  const features = amenity ? amenityFeatures() : ceoFeatures();
  const lift = liftFrame(level);
  return {
    level,
    seed: 0,
    zones: amenity ? amenityZones() : ceoZones(),
    furniture,
    desks: [],
    walkable: {
      blockers: [
        ...coreBlockers(lift, clearHeight(level)),
        ...columnBlockers(plateFor(level), clearHeight(level)),
        ...(amenity ? amenityPartitions() : ceoPartitions()),
        ...featureBlockers(features),
        ...furnitureBlockers(furniture),
      ],
      extensions: [],
    },
    liftLobby: { ...lift.liftLobby },
    features,
  };
}

// --- Validation ------------------------------------------------------------------------------

const sameRect = (a: Rect, b: Rect): boolean => a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1;
const fmt = (r: Rect): string => `[${r.x0.toFixed(2)}..${r.x1.toFixed(2)}] x [${r.z0.toFixed(2)}..${r.z1.toFixed(2)}]`;

/** Flood fill (4-connected, 0.1 m grid) from `from`; reports for each target whether it was reached. */
function reach(layout: FloorLayout, from: readonly [number, number], targets: readonly (readonly [number, number])[]): boolean[] {
  const plate = plateFor(layout.level);
  const bound = plate.half + 0.2;
  const n = Math.ceil((2 * bound) / REACH_STEP) + 1;
  const at = (i: number) => -bound + i * REACH_STEP;
  const index = (v: number) => Math.round((v + bound) / REACH_STEP);
  const grown = layout.walkable.blockers.map((b) => growRect(boundsOf(b), REACH_MARGIN));
  const free = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) free[i * n + j] = insideOctagon(at(i), at(j), REACH_MARGIN, plate) ? 1 : 0;
  }
  for (const r of grown) {
    const i0 = Math.max(0, Math.floor((r.x0 + bound) / REACH_STEP) - 1);
    const i1 = Math.min(n - 1, Math.ceil((r.x1 + bound) / REACH_STEP) + 1);
    const j0 = Math.max(0, Math.floor((r.z0 + bound) / REACH_STEP) - 1);
    const j1 = Math.min(n - 1, Math.ceil((r.z1 + bound) / REACH_STEP) + 1);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (rectContains(r, at(i), at(j))) free[i * n + j] = 0;
  }
  const seen = new Uint8Array(n * n);
  const start = index(from[0]) * n + index(from[1]);
  if (free[start]) {
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const i = Math.floor(c / n);
      const j = c % n;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const k = ni * n + nj;
        if (free[k] && !seen[k]) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
  }
  return targets.map(([x, z]) => {
    const i = index(x);
    const j = index(z);
    return i >= 0 && j >= 0 && i < n && j < n && seen[i * n + j] === 1;
  });
}

/** The widest free gap on the door line inside a room's z range, in metres. */
export function doorwayWidth(partitions: readonly Blocker[], room: Rect): number {
  const spans = partitions
    .filter((b) => b.rect.x0 <= DOOR_LINE_X && b.rect.x1 >= DOOR_LINE_X)
    .map((b) => [Math.max(b.rect.z0, room.z0), Math.min(b.rect.z1, room.z1)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let widest = 0;
  let cursor = room.z0;
  for (const [a, b] of spans) {
    widest = Math.max(widest, a - cursor);
    cursor = Math.max(cursor, b);
  }
  return Math.max(widest, room.z1 - cursor);
}

/**
 * Violations of a special layout, as readable messages. An empty list means the layout is valid:
 * footprints inside the plate octagon, clear of the Core, of each other and of the lift aisle;
 * every zone approach point reachable from the Lift_Lobby; named zones that do not overlap; the
 * partitions and the content counts of the two floors; and no desks.
 */
export function validateSpecialLayout(layout: FloorLayout): string[] {
  const out: string[] = [];
  if (!isSpecialLevel(layout.level)) return [`level ${layout.level} is not a special level`];
  const level = layout.level;
  const plate = plateFor(level);
  const lift = liftFrame(level);
  const { blockers, extensions } = layout.walkable;

  if (layout.desks.length !== 0) out.push(`desks must be empty, found ${layout.desks.length}`);
  if (extensions.length !== 0) out.push("special floors have no walkable extensions");

  // Footprints. Furniture blockers must mirror the placements' visual footprints, one for one, in
  // order; the nominal footprints must stay inside the plate, clear of the Core, the lift aisle,
  // the partitions and each other.
  const furnitureBlocks = blockers.filter((b) => b.kind === "furniture");
  const expected = furnitureBlockers(layout.furniture);
  if (
    furnitureBlocks.length !== expected.length ||
    furnitureBlocks.some((b, i) => !sameRect(b.rect, expected[i].rect) || (b.angle ?? 0) !== (expected[i].angle ?? 0))
  ) {
    out.push("furniture blockers do not match the placement footprints");
  }
  const partitions = blockers.filter((b) => b.partition);
  const placed = layout.furniture.filter((f) => f.footprint);
  const footprints = placed.map((f) => f.footprint as Rect);
  footprints.forEach((r, i) => {
    const name = `furniture block ${i} ${fmt(r)}`;
    if (!rectInsideOctagon(r, 0, plate)) out.push(`${name} lies outside the plate octagon`);
    if (rectsOverlap(r, lift.core)) out.push(`${name} overlaps the Core`);
    if (rectsOverlap(r, lift.aisle)) out.push(`${name} is in the lift aisle`);
    if (rectsOverlap(r, lift.liftLobby)) out.push(`${name} is in the Lift_Lobby`);
    for (let j = i + 1; j < footprints.length; j++) {
      if (rectsOverlap(r, footprints[j]) && !tucksUnder(placed[i], placed[j])) out.push(`${name} overlaps furniture block ${j}`);
    }
    partitions.forEach((p, k) => {
      if (rectsOverlap(r, p.rect)) out.push(`${name} overlaps partition ${k}`);
    });
  });

  // Partitions.
  partitions.forEach((p, k) => {
    if (p.kind !== "wall") out.push(`partition ${k} is not a wall blocker`);
    if (!(p.height > 0)) out.push(`partition ${k} has no height`);
    if (!p.glass) out.push(`partition ${k} is not glass`);
    if (!rectInsideOctagon(p.rect, 0, plate)) out.push(`partition ${k} lies outside the plate octagon`);
    if (rectsOverlap(p.rect, lift.core)) out.push(`partition ${k} overlaps the Core`);
    if (rectsOverlap(p.rect, lift.aisle)) out.push(`partition ${k} is in the lift aisle`);
  });

  // Zones: no overlaps, outside the Core, with an approach point inside the zone.
  layout.zones.forEach((z, i) => {
    if (rectsOverlap(z.rect, lift.core)) out.push(`zone ${z.cell} overlaps the Core`);
    if (rectsOverlap(z.rect, layout.liftLobby)) out.push(`zone ${z.cell} overlaps the Lift_Lobby`);
    for (let j = i + 1; j < layout.zones.length; j++) {
      if (rectsOverlap(z.rect, layout.zones[j].rect)) out.push(`zones ${z.cell} and ${layout.zones[j].cell} overlap`);
    }
    if (z.cell !== "common" && !z.approach) out.push(`zone ${z.cell} has no approach point`);
    if (z.approach && !rectContains(z.rect, z.approach[0], z.approach[1])) out.push(`zone ${z.cell} approach point is outside the zone`);
  });

  // Reachability of every approach point from the centre of the Lift_Lobby.
  const lobby: [number, number] = [(layout.liftLobby.x0 + layout.liftLobby.x1) / 2, (layout.liftLobby.z0 + layout.liftLobby.z1) / 2];
  const withApproach = layout.zones.filter((z) => z.approach);
  const reached = reach(layout, lobby, withApproach.map((z) => z.approach as [number, number]));
  withApproach.forEach((z, i) => {
    if (!reached[i]) out.push(`zone ${z.cell} approach point (${z.approach![0]}, ${z.approach![1]}) is not reachable from the Lift_Lobby`);
  });

  const count = (type: Placement["type"], cell?: SpecialZoneId) =>
    layout.furniture.filter((f) => f.type === type && (cell === undefined || f.cell === cell)).length;
  const need = (ok: boolean, message: string) => {
    if (!ok) out.push(message);
  };

  if (level === MEETING_LEVEL) {
    out.push(...validateMeetingLayout(layout, (targets) => reach(layout, lobby, targets)));
  } else if (level === CEO_LEVEL) {
    need(count("executiveDesk") === 1, "the CEO office needs exactly one Executive_Desk");
    need(count("executiveChair", "executive") === 1, "the CEO office needs one executive chair");
    need(count("guestChair", "executive") >= 2, "the CEO office needs two guest chairs");
    need(count("sofa") + count("leatherSofa") >= 1, "the CEO office needs a sofa");
    need(count("leatherSofa", "lounge") >= 2 && count("loungeChair") >= 2, "the CEO lounge needs two sofas and the floor two lounge chairs");
    need(count("kitchenCounter", "bar") >= 1 && count("stool", "bar") >= 2, "the CEO office needs a coffee bar with stools");
    need(count("desk", "assistant") >= 1, "the CEO office needs the assistant's desk");
    need(layout.walkable.blockers.filter((b) => b.partition && b.glass).length >= 3, "the CEO meeting room needs its glass walls");
    need(count("bookcase") >= 2 && count("credenza") >= 1, "the CEO office needs bookcases and a credenza");
    need(count("meetingTable") >= 1 && count("chair", "boardroom") >= 6, "the CEO office needs a meeting table for six");
    need(count("coffeeTable") >= 1, "the CEO office needs a coffee table");
    need(count("wallScreen") === 1, "the CEO office needs exactly one screen wall");
    const span = bigWindowSpan();
    need(span.x1 - span.x0 >= MIN_WINDOW_SPAN, `the Big_Window span is ${(span.x1 - span.x0).toFixed(2)} m, under ${MIN_WINDOW_SPAN} m`);
    need(layout.zones.some((z) => z.cell === "executive") && layout.zones.some((z) => z.cell === "lounge"), "the CEO office needs the executive and lounge zones");
  } else {
    out.push(...validateGameRoom(layout, partitions, count, (targets) => reach(layout, lobby, targets)));
  }
  return out;
}

/** The Game Room's own rules: one per game area, the snack bar, the stations and the screens. */
function validateGameRoom(
  layout: FloorLayout,
  partitions: readonly Blocker[],
  count: (type: Placement["type"], cell?: SpecialZoneId) => number,
  reachable: (targets: [number, number][]) => boolean[],
): string[] {
  const out: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok) out.push(message);
  };
  const plate = plateFor(layout.level);
  const lift = liftFrame(layout.level);
  const of = (type: Placement["type"]) => layout.furniture.filter((f) => f.type === type);

  // The snack bar.
  need(count("diningTable", "cafeteria") >= 3, "the snack bar needs at least 3 dining tables");
  need(count("chair", "cafeteria") >= 12, "the snack bar needs at least 12 chairs");

  // The chess and darts rooms: glass rooms with a doorway each.
  for (const cell of ["chess", "darts"] as const) {
    const room = layout.zones.find((z) => z.cell === cell);
    if (!room) {
      out.push(`the Game Room needs the ${cell} room`);
      continue;
    }
    const door = doorwayWidth(partitions, room.rect);
    need(door >= MIN_DOORWAY, `the ${cell} room doorway is ${door.toFixed(2)} m, under ${MIN_DOORWAY} m`);
    const walls = partitions.filter((p) => rectsOverlap(p.rect, growRect(room.rect, 0.3))).length;
    need(walls >= 3, `the ${cell} room is not enclosed by partitions`);
  }

  // Chess: two tables and four armchairs in the chess room.
  need(count("chessTable", "chess") === 2, "the chess room needs 2 chess tables");
  need(count("armchair", "chess") === 4, "the chess room needs 4 armchairs");

  // Darts: one board, the oche 2.37 m (2 cm either way) from its face, two bar stools at least.
  const boards = of("dartboard");
  const oches = of("oche");
  need(boards.length === 1, "the darts room needs 1 dartboard");
  need(oches.length === 1, "the darts room needs 1 oche");
  if (boards.length === 1 && oches.length === 1) {
    // The board hangs by its back face on the green wall's south face; the line is the oche's board-side edge.
    const back = boards[0].z - FURNITURE_SIZE.dartboard.d / 2;
    const boardFace = boards[0].z + DARTBOARD.face;
    const line = oches[0].z - OCHE.depth / 2;
    need(Math.abs(back - GAME_ROOM_PLAN.darts.wallZ) < 1e-6, "the dartboard does not hang on the green wall");
    need(Math.abs(line - boardFace - 2.37) <= 0.02, `the oche is ${(line - boardFace).toFixed(3)} m from the board face, not 2.37 m`);
    need(gameRoomLayout().darts.board.z === boardFace, "the darts station does not match the board");
  }
  need(count("barStool", "darts") >= 2, "the darts room needs at least 2 bar stools");

  // Bowling: the lane inside the octagon with its pit clear of the Core, a return, a rack, a settee.
  const lanes = of("bowlingLane");
  need(lanes.length === 1, "the Game Room needs 1 bowling lane");
  for (const l of lanes) {
    const f = l.footprint as Rect;
    need(rectInsideOctagon(f, 0, plate), `the bowling lane ${fmt(f)} leaves the plate octagon`);
    need(!rectsOverlap(f, growRect(lift.core, 0.3)), "the bowling lane's pit is not clear of the Core");
  }
  need(count("ballReturn", "bowling") === 1, "the bowling lane needs 1 ball return");
  need(count("ballRack", "bowling") === 1, "the bowling lane needs 1 ball rack");
  need(count("sofa", "bowling") >= 1, "the bowling lane needs a settee");

  // Drawing: one screen on its stand and its seats, all inside the drawing corner.
  const R = DRAW_CORNER_RECT;
  const inCorner = (p: Placement) => !!p.footprint && p.footprint.x0 >= R.x0 && p.footprint.x1 <= R.x1 && p.footprint.z0 >= R.z0 && p.footprint.z1 <= R.z1;
  const stands = of("screenStand");
  need(stands.length === 1, "the drawing corner needs 1 screen stand");
  need(stands.every(inCorner), "the drawing corner's screen stand is outside DRAW_CORNER_RECT");
  const seats = layout.furniture.filter((f) => f.cell === "drawing" && (f.type === "sofa" || f.type === "armchair"));
  need(seats.length >= 3, "the drawing corner needs a sofa and two armchairs");
  need(seats.every(inCorner), "a drawing corner seat is outside DRAW_CORNER_RECT");

  // Every station's prompt point can be walked to from the lift.
  const prompts = gameRoomPrompts();
  const reached = reachable(prompts.map(([, x, z]) => [x, z]));
  prompts.forEach(([name, x, z], i) => need(reached[i], `the ${name} station (${x.toFixed(2)}, ${z.toFixed(2)}) is not reachable from the Lift_Lobby`));

  // Every game screen inside the plate and under the ceiling.
  const ceiling = clearHeight(layout.level);
  for (const s of gameRoomScreens()) {
    need(insideOctagon(s.x, s.z, 0, plate), `game screen ${s.id} is outside the plate`);
    need(s.y + s.h / 2 < ceiling && s.y - s.h / 2 > 0, `game screen ${s.id} is not between the floor and the ceiling`);
  }
  need(GAME_SCREENS.overhead.cy + GAME_SCREENS.overhead.h / 2 < FURNITURE_SIZE.overheadScreen.h && FURNITURE_SIZE.overheadScreen.h <= ceiling, "the overhead score screen does not fit under the ceiling");
  return out;
}
