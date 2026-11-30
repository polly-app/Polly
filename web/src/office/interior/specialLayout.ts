// The hand-authored special floors of the HQ: the Game Room (level 26, Plate_1; ids say "amenity"), the CEO
// office (level 27, Plate_2) and the Meeting floor (level 28, Plate_0, in meetingFloor.ts), and the
// validator that checks them. Pure: no React, Three.js or browser imports. No seed: equal
// arguments give equal layouts.
//
// Coordinates are HQ-local metres, +z toward the plaza. `rot` is quarter turns about +y, and a
// piece faces its local +z (rot 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x). Sizes come from
// `FURNITURE_SIZE`, the single source of footprints.

import { displayOn, FEATURE_T, featureBlockers, featureWall } from "./featureWalls";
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

/** A glass partition wall of the special floors, as a blocker. */
const wall = (x0: number, z0: number, x1: number, z1: number): Blocker => ({
  rect: rect(x0, z0, x1, z1),
  height: PARTITION_HEIGHT,
  kind: "wall",
  partition: true,
  glass: true,
});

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

/** The Game Room is one open floor: no partitions. */
const amenityPartitions = (): Blocker[] => [];

/**
 * The Game Room, open plan on Plate_0. Out of the lift: the bowling lanes along the east glass,
 * their pins at the back by the Core and their approach toward the front, the bowlers' settees
 * beside it and the ball return behind it; the game board on the Core's east face, the arcade
 * cabinets along the back glass beside it, the pool table and the foosball table between the
 * Core and the lanes; the darts board on the Core's west face with a high table for whoever waits;
 * the chess lounge and the drawing corner's big screen along the west glass; a lounge in the
 * middle; the snack bar at the front by the windows. Two plants, in the front corners. Every
 * number a game reads comes from `GAME_ROOM_PLAN` (gameRoom.ts).
 */
function amenityFurniture(): Placement[] {
  const out: Placement[] = [];
  const add = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => out.push(place(type, x, z, rot, cell, yaw));
  const P = GAME_ROOM_PLAN;
  const at = gameRoomPieces();

  // Bowling: the lane pair, a score screen over each approach, the ball return behind the pair;
  // behind the approaches a diner booth and a settee, the shoe rack and a bag by the front glass.
  add("bowlingLane", at.lane.x, at.lane.z, 0, "bowling");
  for (const s of at.overheadScreens) add("overheadScreen", s.x, s.z, 0, "bowling");
  add("ballReturn", at.ballReturn.x, at.ballReturn.z, 0, "bowling");
  add("dinerBooth", 8.45, 10.2, 0, "bowling");
  // The curved leather booth in the corner, open toward the lanes and the approach.
  add("cornerBooth", 8.9, 14.2, 1, "bowling");
  add("shoeRack", 8.9, 16.15, 2, "bowling");
  add("sportsBag", 10.1, 15.7, 0, "bowling", 0.4);
  add("plantPalm", 10.6, 14.9, 0, "bowling");

  // Darts: a black brick wall facing the lift; the board in its cabinet, the score screen beside
  // it, the oche in the floor, a spot on the board, a high table and stools behind the line.
  const d = at.dartboard;
  add("dartsWall", at.dartsWall.x, at.dartsWall.z, 1, "darts");
  add("dartCabinet", P.darts.wallX, d.z, 1, "darts");
  add("dartboard", d.x, d.z, 1, "darts");
  add("scoreScreen", at.scoreScreen.x, at.scoreScreen.z, 1, "darts");
  add("oche", at.oche.x, at.oche.z, 1, "darts");
  add("trackSpot", at.oche.line - 0.9, d.z, 3, "darts");
  add("highTable", at.oche.line + 1.9, d.z + 1.35, 0, "darts");
  add("barStool", at.oche.line + 1.9, d.z + 0.7, 0, "darts");
  add("barStool", at.oche.line + 1.9, d.z + 2.0, 2, "darts");
  add("pendantLight", at.oche.line + 1.9, d.z + 1.35, 0, "darts");

  // The chess library along the west glass, behind the darts wall: two tables with Chesterfields
  // (black north, white south) under a brass pendant, bookcases against the darts wall's back,
  // side tables with a banker's lamp and a globe, brass floor lamps, the trophies on the low bookcase.
  at.chessTables.forEach(({ x, z }) => {
    add("rugAlt", x, z, 1, "chess");
    add("chessTable", x, z, 0, "chess");
    add("pendantLight", x, z, 0, "chess");
    add("chesterfield", x, z - P.chess.seat, 0, "chess"); // black, faces +z
    add("chesterfield", x, z + P.chess.seat, 2, "chess"); // white, faces -z
  });
  // Against the wall's back (west) face, facing west: centred on their footprints.
  const back = P.darts.wallX - FURNITURE_SIZE.dartsWall.d - 0.01;
  add("bookcaseTall", back - FURNITURE_SIZE.bookcaseTall.d / 2, -10.2, 3, "chess");
  add("bookcaseSmall", back - FURNITURE_SIZE.bookcaseSmall.d / 2, -8.95, 3, "chess");
  add("trophy", back - FURNITURE_SIZE.bookcaseSmall.d / 2, -8.95, 3, "chess");
  add("bookcaseTall", back - FURNITURE_SIZE.bookcaseTall.d / 2, -7.7, 3, "chess");
  add("antiqueSideTable", -15.95, -5.6, 1, "chess");
  add("bankersLamp", -15.95, -5.6, 1, "chess");
  add("antiqueSideTable", -12.4, -9.3, 0, "chess");
  add("globe", -12.4, -9.3, 0, "chess");
  add("brassFloorLamp", -16.0, -7.4, 0, "chess");
  add("brassFloorLamp", -16.0, -3.7, 0, "chess");

  // The retro corner in the north-west pocket by the Core: the claw machine, two pinball machines
  // and the jukebox, under track spots.
  add("clawMachine", -10.3, -15.0, 0, "retro");
  for (const x of P.retro.pinballX) add("pinball", x, P.retro.pinballZ, 0, "retro");
  add("jukebox", -5.4, -15.9, 0, "retro");
  add("beanBag", -5.1, -14.1, 0, "retro", 2.6);
  for (const x of [-10.3, -8.05, -5.4]) add("trackSpot", x, -14.3, 2, "retro");
  add("plantBanana", -11.6, -13.0, 0, "retro");

  // The drawing corner: the big screen on its stand facing east, a sofa facing it across a coffee
  // table and two armchairs turned to it, on a big rug; the drawing table and the chalkboard.
  const sx = at.screenStand.x;
  const sz = at.screenStand.z;
  add("rugLarge", -12.6, sz, 1, "drawing");
  add("screenStand", sx, sz, 1, "drawing");
  add("sofa", -10.3, sz, 3, "drawing");
  add("coffeeTable", -11.55, sz, 1, "drawing");
  const face = sx + GAME_SCREENS.stand.face;
  for (const dz of [-2.0, 2.0]) {
    const [x, z] = [-12.7, sz + dz];
    add("accentChair", x, z, 3, "drawing", Math.atan2(face - x, sz - z));
  }
  add("paintBrushes", -11.55, sz + 0.25, 0, "drawing", 0.6);
  add("pouf", -11.6, 1.75, 0, "drawing");
  add("pouf", -11.0, 8.2, 0, "drawing");
  add("easel", -12.9, 8.55, 0, "drawing", Math.PI * 0.82);
  add("drawingTable", -14.6, 8.1, 0, "drawing", Math.PI / 2);
  add("chalkboard", -13.6, 1.75, 0, "drawing", 0.25);
  add("plantMonstera", -15.6, 1.8, 0, "drawing");

  // The arcade along the back glass beside the Core, the game board on the Core's east face.
  add("gameScreen", at.gameScreen.x, at.gameScreen.z, 1, "gameRoom");
  for (const x of P.arcade.x) add("arcade", x, P.arcade.z, 0, "gameRoom");
  for (const x of [5.75, 7.65]) add("trackSpot", x, -15.1, 0, "gameRoom");

  // Billiards between the Core and the lanes: the pool table under its long lamp, foosball beside.
  add("poolTable", 6.3, -7.6, 0, "gameRoom");
  add("poolLight", 6.3, -7.6, 1, "gameRoom");
  add("foosball", 6.3, -2.4, 0, "gameRoom");
  add("pendantLight", 6.3, -2.4, 0, "gameRoom");
  add("plantFern", 4.6, -11.2, 0, "gameRoom");

  // Table sports west of the walk: table tennis and air hockey on the rubber floor; the neon sign
  // hung over the walk.
  add("pingPong", -4.6, -3.6, 0, "sports");
  add("airHockey", -4.6, 2.0, 0, "sports");
  add("neonSign", P.sign.x, P.sign.z, 0, "common");

  // The lounge in the middle: the sectional and bean bags round a coffee table on a big rug.
  add("rugLarge", 1.2, 6.6, 0, "common");
  add("sectionalSofa", 1.6, 6.9, 2, "common");
  add("beanBag", -1.6, 4.9, 0, "common", 0.7);
  add("beanBag", -1.9, 6.6, 0, "common", 1.4);
  add("plantMonstera", 4.4, 4.6, 0, "common");

  // The bar by the front glass: the back bar on the glass, the counter in front of it with stools,
  // the decanter on the counter and pendants over it; high tables with stools to either side.
  add("backBar", 0, 16.15, 2, "cafeteria");
  add("barBottles", 0, 16.15, 2, "cafeteria");
  add("barCounter", 0, 14.2, 2, "cafeteria");
  for (const x of [-1.65, -0.55, 0.55, 1.65]) add("barStool", x, 13.05, 0, "cafeteria");
  // On the raised bar top (the customer side, 1.08 m); behind it the work top is lower.
  add("decanter", 1.1, 13.78, 2, "cafeteria");
  for (const x of [-1.4, 0, 1.4]) add("pendantLight", x, 14.2, 0, "cafeteria");
  for (const x of [-5.4, 5.0]) {
    const z = 13.2;
    add("highTable", x, z, 0, "cafeteria");
    add("barStool", x - 0.6, z, 1, "cafeteria");
    add("barStool", x + 0.6, z, 3, "cafeteria");
    add("pendantLight", x, z, 0, "cafeteria");
  }
  add("plantFern", -3.4, 16.0, 0, "cafeteria");
  add("plantFern", 3.4, 16.0, 0, "cafeteria");
  add("plantPalm", -13.0, 12.6, 0, "cafeteria");
  return out;
}

/** The Core's side faces clad as feature walls: deep green behind the darts, slate blue behind the game board. */
const amenityFeatures = (): Feature[] => {
  const { core } = liftFrame(AMENITY_LEVEL);
  const h = PARTITION_HEIGHT + 0.02;
  const t = FEATURE_T / 2;
  return [featureWall(core.x0 - t, core.z0, core.x0 - t, core.z1, h, "accentMeeting"), featureWall(core.x1 + t, core.z0, core.x1 + t, core.z1, h, "accentLobby")];
};

const amenityZones = (): Zone[] => [
  { cell: "cafeteria", type: "cafeteria", rect: rect(-9.6, 11.6, 7.4, 16.6), approach: [0, 12.2] },
  { cell: "chess", type: "chessRoom", rect: rect(-16.4, -11.2, -9.0, -3.0), approach: [-12.4, -3.6] },
  { cell: "darts", type: "dartsRoom", rect: rect(-8.9, -11.2, -3.6, -6.8), approach: [-5.4, -8.2] },
  { cell: "retro", type: "gameRoom", rect: rect(-12.0, -16.6, -4.2, -12.6), approach: [-7.4, -13.2] },
  { cell: "bowling", type: "bowling", rect: rect(7.6, -12.9, 14.2, 16.6), approach: [11.2, 12.4] },
  { cell: "drawing", type: "drawingCorner", rect: { ...DRAW_CORNER_RECT }, approach: [-10.0, 2.2] },
  { cell: "gameRoom", type: "gameRoom", rect: rect(4.2, -16.6, 7.5, 0.4), approach: [5.0, -3.0] },
  { cell: "sports", type: "gameRoom", rect: rect(-7.0, -6.4, -2.2, 3.9), approach: [-2.6, -1.0] },
  { cell: "common", type: "open", rect: rect(-3.2, 4.0, 4.8, 9.6) },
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

/** The Game Room's own rules: one area per game, the snack bar, the stations and the screens. */
function validateGameRoom(
  layout: FloorLayout,
  _partitions: readonly Blocker[],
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
  for (const cell of ["cafeteria", "chess", "darts", "bowling", "drawing", "gameRoom"] as const) need(layout.zones.some((z) => z.cell === cell), `the Game Room needs the ${cell} area`);

  // The bar.
  need(count("barCounter", "cafeteria") === 1 && count("backBar", "cafeteria") === 1, "the bar needs its counter and its back bar");
  need(count("barStool", "cafeteria") >= 6, "the bar needs at least 6 stools");

  // Chess: two tables and four armchairs in the chess lounge.
  need(count("chessTable", "chess") === 2, "the chess lounge needs 2 chess tables");
  need(count("chesterfield", "chess") === 4, "the chess lounge needs 4 Chesterfields");

  // Darts: one board, the oche 2.37 m (2 cm either way) from its face.
  const boards = of("dartboard");
  const oches = of("oche");
  need(boards.length === 1, "the Game Room needs 1 dartboard");
  need(oches.length === 1, "the Game Room needs 1 oche");
  if (boards.length === 1 && oches.length === 1) {
    const d = gameRoomLayout().darts;
    const [fx, fz] = [Math.sin(d.board.yaw), Math.cos(d.board.yaw)];
    // The line is the oche's board-side edge; the board's face is DARTBOARD.face in front of its centre.
    const face = [boards[0].x + fx * DARTBOARD.face, boards[0].z + fz * DARTBOARD.face];
    const line = [oches[0].x - fx * OCHE.depth / 2, oches[0].z - fz * OCHE.depth / 2];
    const gap = (line[0] - face[0]) * fx + (line[1] - face[1]) * fz;
    need(Math.abs(gap - 2.37) <= 0.02, `the oche is ${gap.toFixed(3)} m from the board face, not 2.37 m`);
    need(Math.hypot(d.board.x - face[0], d.board.z - face[1]) < 1e-6, "the darts station does not match the board");
  }

  // Bowling: the lane pair inside the octagon with its pits clear of the Core, a return, a settee.
  const lanes = of("bowlingLane");
  need(lanes.length === 1, "the Game Room needs 1 bowling lane pair");
  for (const l of lanes) {
    const f = l.footprint as Rect;
    need(rectInsideOctagon(f, 0, plate), `the bowling lanes ${fmt(f)} leave the plate octagon`);
    need(!rectsOverlap(f, growRect(lift.core, 0.3)), "the bowling lanes' pits are not clear of the Core");
  }
  need(count("ballReturn", "bowling") === 1, "the bowling lanes need 1 ball return");
  need(count("sofa", "bowling") + count("dinerBooth", "bowling") + count("cornerBooth", "bowling") >= 1, "the bowling lanes need somewhere to sit");

  // The games for fun.
  need(count("arcade") >= 2, "the Game Room needs its arcade cabinets");
  need(count("poolTable") === 1, "the Game Room needs a pool table");

  // Drawing: one screen on its stand and its seats, all inside the drawing corner.
  const R = DRAW_CORNER_RECT;
  const inCorner = (p: Placement) => !!p.footprint && p.footprint.x0 >= R.x0 && p.footprint.x1 <= R.x1 && p.footprint.z0 >= R.z0 && p.footprint.z1 <= R.z1;
  const stands = of("screenStand");
  need(stands.length === 1, "the drawing corner needs 1 screen stand");
  need(stands.every(inCorner), "the drawing corner's screen stand is outside DRAW_CORNER_RECT");
  const seats = layout.furniture.filter((f) => f.cell === "drawing" && (f.type === "sofa" || f.type === "armchair" || f.type === "accentChair"));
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
