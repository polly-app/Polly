// The two hand-authored special floors of the HQ: the Amenity floor (level 26, Plate_1) and the
// CEO office (level 27, Plate_2), and the validator that checks them. Pure: no React, Three.js or
// browser imports. No seed: equal arguments give equal layouts.
//
// Coordinates are HQ-local metres, +z toward the plaza. `rot` is quarter turns about +y, and a
// piece faces its local +z (rot 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x). Sizes come from
// `FURNITURE_SIZE`, the single source of footprints.

import { boundsOf } from "./footprint";
import { furnitureBlockers, place, type Rot } from "./furniture";
import { growRect, insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "./geom";
import { liftFrame } from "./liftFrame";
import { wallLineCorners } from "./panelPosts";
import { clearHeight, columnBlockers, coreBlockers } from "./shell";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, plateFor, PLATES, type SpecialLevel } from "./specialFloors";
import type { Blocker, CellId, FloorLayout, Placement, Rect, SpecialZoneId } from "./types";

/** Height and thickness of the interior glass partitions of the Amenity floor. */
export const PARTITION_HEIGHT = 2.7;
export const PARTITION_THICKNESS = 0.1;
/** The line (x) of the meeting-room door wall, and the narrowest doorway the validator accepts. */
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
 * The CEO suite. The lift opens on the back face; across the room the CEO sits at the L-desk with
 * the Big_Window and the city behind, facing the lift, two leather guest chairs in front. West: a
 * lounge facing the Wall_Screen (leather sofa, two lounge chairs angled in, a rug, a coffee table,
 * a side table). East: a meeting table for six with a credenza against the glass. Bookcases on
 * both side faces of the Core, a reading chair and a credenza in the back corners, plants.
 */
function ceoFurniture(): Placement[] {
  const p = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => place(type, x, z, rot, cell, yaw);
  const out: Placement[] = [
    // Executive desk, the CEO facing -z (the room and the lift) with the window behind.
    p("rug", 0, 5.4, 0, "executive"),
    p("executiveDesk", 0, 6.7, 2, "executive"),
    p("executiveChair", 0, 7.17, 2, "executive"),
    p("monitor", -0.15, 6.02, 0, "executive"),
    p("guestChair", -0.78, 4.5, 0, "executive", 0.2),
    p("guestChair", 0.78, 4.5, 0, "executive", -0.2),
    p("tallPlant", -5.2, 8.6, 0, "executive"),
    p("tallPlant", 5.2, 8.6, 0, "executive"),
    // The walk from the lift to the desk: a rug, planters either side, plants at the Core.
    p("rug", 0, 1.6, 1, "common"),
    p("planter", -2.4, 1.6, 1, "common"),
    p("planter", 2.4, 1.6, 1, "common"),
    p("tallPlant", -3.3, -5.2, 0, "common"),
    p("tallPlant", 3.3, -5.2, 0, "common"),
    // Lounge, facing the screen wall in front of the west glass.
    p("wallScreen", -10.03, 0, 1, "lounge"),
    p("rug", -7.3, 0, 1, "lounge"),
    p("leatherSofa", -5.6, 0, 3, "lounge"),
    p("coffeeTable", -7.4, 0, 1, "lounge"),
    p("loungeChair", -7.7, -2.15, 0, "lounge", -0.35),
    p("loungeChair", -7.7, 2.15, 2, "lounge", Math.PI + 0.35),
    p("sideTable", -5.6, 1.6, 0, "lounge"),
    p("plant", -9.0, -3.3, 0, "lounge"),
    // Meeting table for six, a credenza against the east glass.
    p("rugAlt", 6.6, 1.0, 1, "boardroom"),
    p("meetingTable", 6.6, 1.0, 1, "boardroom"),
    p("credenza", 9.6, 1.0, 3, "boardroom"),
    p("plant", 9.0, -2.4, 0, "boardroom"),
    // The library either side of the Core.
    p("bookcase", -4.23, -8.9, 3, "library"),
    p("bookcase", -4.23, -7.6, 3, "library"),
    p("bookcase", 4.23, -8.9, 1, "library"),
    p("bookcase", 4.23, -7.6, 1, "library"),
    p("credenza", -5.1, -9.82, 0, "library"),
    p("tallPlant", -7.0, -7.9, 0, "library"),
    p("loungeChair", 6.4, -7.0, 0, "library", -0.6),
    p("sideTable", 7.4, -7.9, 0, "library"),
    p("tallPlant", 5.4, -9.2, 0, "library"),
  ];
  for (const z of [0.2, 1.0, 1.8]) {
    out.push(p("chair", 5.62, z, 1, "boardroom"));
    out.push(p("chair", 7.58, z, 3, "boardroom"));
  }
  out.push(p("chair", 6.6, -0.6, 0, "boardroom"));
  out.push(p("chair", 6.6, 2.6, 2, "boardroom"));
  return out;
}

const ceoZones = (): Zone[] => [
  { cell: "executive", type: "executive", rect: rect(-3.2, 3.6, 3.2, 9.8), approach: [1.9, 3.9] },
  { cell: "lounge", type: "lounge", rect: rect(-10.0, -3.4, -4.6, 3.4), approach: [-4.9, -2.4] },
  { cell: "boardroom", type: "meetingRoom", rect: rect(4.6, -1.4, 9.95, 3.4), approach: [4.95, -1.0] },
  { cell: "library", type: "library", rect: rect(4.0, -10.0, 8.2, -5.9), approach: [5.0, -6.2] },
];

// --- Amenity floor (level 26) ----------------------------------------------------------------

const wall = (x0: number, z0: number, x1: number, z1: number): Blocker => ({
  rect: rect(x0, z0, x1, z1),
  height: PARTITION_HEIGHT,
  kind: "wall",
  partition: true,
  glass: true,
});

/**
 * Two glass meeting rooms on the west side: end walls, a cross wall and a door wall with two
 * 1.6 m doorways. Every wall is glass.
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

function amenityFurniture(): Placement[] {
  const out: Placement[] = [];
  const add = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId) => out.push(place(type, x, z, rot, cell));

  // Cafeteria, at the front by the windows: a servery of three counters facing the windows, and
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

  // Meeting rooms A (north) and B (south, mirrored): one table and six chairs each.
  for (const [cell, zc] of [["meetingA", -2.5], ["meetingB", 2.5]] as const) {
    add("meetingTable", -10.2, zc, 0, cell);
    for (const x of [-11.0, -10.2, -9.4]) {
      add("chair", x, zc - 0.95, 0, cell); // faces +z toward the table
      add("chair", x, zc + 0.95, 2, cell); // faces -z toward the table
    }
  }

  // Game room: a table, four arcade cabinets along the east wall and a sofa.
  add("gameTable", 10, 0, 0, "gameRoom");
  for (const z of [-2.8, -1.6, 1.6, 2.8]) add("arcadeCabinet", 12.8, z, 3, "gameRoom");
  add("sofa", 7.7, -3.4, 1, "gameRoom");

  // The common lounge in the middle, past the lift aisle.
  add("rug", 0, 0.9, 0, "common");
  add("sofa", 0, 2.55, 2, "common");
  add("coffeeTable", 0, 0.9, 0, "common");
  add("armchair", -1.95, 0.7, 1, "common");
  add("armchair", 1.95, 0.7, 3, "common");
  add("tallPlant", -4.6, 3.6, 0, "common");
  add("tallPlant", 4.6, 3.6, 0, "common");
  add("plant", -4.6, -2.6, 0, "common");
  add("plant", 4.6, -2.6, 0, "common");
  // Either side of the Core: planters along its side faces and a tall plant by the glass.
  for (const s of [-1, 1]) {
    add("planter", s * 4.5, -11.3, 1, "common");
    add("tallPlant", s * 7.2, -11.6, 0, "common");
  }
  return out;
}

const amenityZones = (): Zone[] => [
  { cell: "cafeteria", type: "cafeteria", rect: rect(-8, 5.3, 8, 12.6), approach: [0, 7.4] },
  { cell: "meetingA", type: "meetingRoom", rect: rect(-13.3, -4.85, -6.65, -0.15), approach: [-7.4, -2.5] },
  { cell: "meetingB", type: "meetingRoom", rect: rect(-13.3, 0.15, -6.65, 4.85), approach: [-7.4, 2.5] },
  { cell: "gameRoom", type: "gameRoom", rect: rect(6.9, -5, 13.3, 5), approach: [7.9, 0] },
  { cell: "common", type: "open", rect: rect(-5.6, -3.4, 5.6, 4.6) },
];

// --- Layouts ---------------------------------------------------------------------------------

/** The layout of a special floor. Throws `RangeError` for any other level. */
export function specialLayout(level: SpecialLevel): FloorLayout {
  if (!isSpecialLevel(level)) throw new RangeError(`specialLayout: level ${level} is not a special level`);
  const amenity = level === AMENITY_LEVEL;
  const furniture = amenity ? amenityFurniture() : ceoFurniture();
  const lift = liftFrame(level);
  return {
    level,
    seed: 0,
    zones: amenity ? amenityZones() : ceoZones(),
    furniture,
    desks: [],
    walkable: {
      blockers: [...coreBlockers(lift, clearHeight(level)), ...columnBlockers(plateFor(level), clearHeight(level)), ...(amenity ? amenityPartitions() : []), ...furnitureBlockers(furniture)],
      extensions: [],
    },
    liftLobby: { ...lift.liftLobby },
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
  const footprints = layout.furniture.filter((f) => f.footprint).map((f) => f.footprint as Rect);
  footprints.forEach((r, i) => {
    const name = `furniture block ${i} ${fmt(r)}`;
    if (!rectInsideOctagon(r, 0, plate)) out.push(`${name} lies outside the plate octagon`);
    if (rectsOverlap(r, lift.core)) out.push(`${name} overlaps the Core`);
    if (rectsOverlap(r, lift.aisle)) out.push(`${name} is in the lift aisle`);
    if (rectsOverlap(r, lift.liftLobby)) out.push(`${name} is in the Lift_Lobby`);
    for (let j = i + 1; j < footprints.length; j++) {
      if (rectsOverlap(r, footprints[j])) out.push(`${name} overlaps furniture block ${j}`);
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

  if (level === CEO_LEVEL) {
    need(count("executiveDesk") === 1, "the CEO office needs exactly one Executive_Desk");
    need(count("executiveChair", "executive") === 1, "the CEO office needs one executive chair");
    need(count("guestChair", "executive") >= 2, "the CEO office needs two guest chairs");
    need(count("sofa") + count("leatherSofa") >= 1, "the CEO office needs a sofa");
    need(count("loungeChair", "lounge") >= 2, "the CEO lounge needs two lounge chairs");
    need(count("bookcase") >= 2 && count("credenza") >= 1, "the CEO office needs bookcases and a credenza");
    need(count("meetingTable") >= 1 && count("chair", "boardroom") >= 6, "the CEO office needs a meeting table for six");
    need(count("coffeeTable") >= 1, "the CEO office needs a coffee table");
    need(count("wallScreen") === 1, "the CEO office needs exactly one screen wall");
    const span = bigWindowSpan();
    need(span.x1 - span.x0 >= MIN_WINDOW_SPAN, `the Big_Window span is ${(span.x1 - span.x0).toFixed(2)} m, under ${MIN_WINDOW_SPAN} m`);
    need(layout.zones.some((z) => z.cell === "executive") && layout.zones.some((z) => z.cell === "lounge"), "the CEO office needs the executive and lounge zones");
  } else {
    need(count("diningTable", "cafeteria") >= 3, "the cafeteria needs at least 3 dining tables");
    need(count("chair", "cafeteria") >= 12, "the cafeteria needs at least 12 chairs");
    need(count("gameTable") >= 1, "the game room needs a game table");
    need(count("arcadeCabinet") >= 4, "the game room needs at least 4 arcade cabinets");
    need(count("sofa") >= 1, "the Amenity floor needs a sofa");
    const rooms = layout.zones.filter((z) => z.type === "meetingRoom");
    need(rooms.length >= 2, "the Amenity floor needs 2 meeting rooms");
    for (const room of rooms) {
      const cell = room.cell as SpecialZoneId;
      need(count("meetingTable", cell) >= 1, `meeting room ${room.cell} needs a table`);
      need(count("chair", cell) >= 4, `meeting room ${room.cell} needs at least 4 chairs`);
      const door = doorwayWidth(partitions, room.rect);
      need(door >= MIN_DOORWAY, `meeting room ${room.cell} doorway is ${door.toFixed(2)} m, under ${MIN_DOORWAY} m`);
      const walls = partitions.filter((p) => rectsOverlap(p.rect, growRect(room.rect, 0.3))).length;
      need(walls >= 3, `meeting room ${room.cell} is not enclosed by partitions`);
    }
  }
  return out;
}
