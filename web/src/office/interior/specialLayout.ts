// The two hand-authored special floors of the HQ: the Amenity floor (level 26, Plate_1) and the
// CEO office (level 27, Plate_2), and the validator that checks them. Pure: no React, Three.js or
// browser imports. No seed: equal arguments give equal layouts.
//
// Coordinates are HQ-local metres, +z toward the plaza. `rot` is quarter turns about +y, and a
// piece faces its local +z (rot 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x). Sizes come from
// `FURNITURE_SIZE`, the single source of footprints.

import { CORE, LIFT_LOBBY } from "./dimensions";
import { furnitureBlockers, place, type Rot } from "./furniture";
import { growRect, insideOctagon, rectContains, rectInsideOctagon, rectsOverlap } from "./geom";
import { wallLineCorners } from "./panelPosts";
import { clearHeight, coreBlockers } from "./shell";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, LIFT_AISLE, plateFor, PLATES, type SpecialLevel } from "./specialFloors";
import type { Blocker, CellId, FloorLayout, Placement, Rect, SpecialZoneId } from "./types";

/** Height and thickness of the interior partition walls of the Amenity floor. */
export const PARTITION_HEIGHT = 2.7;
export const PARTITION_THICKNESS = 0.15;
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

/** The Big_Window of the CEO office: the whole back face of Plate_2, between its two end posts. */
export function bigWindowSpan(): { x0: number; x1: number; z: number } {
  const [a, b] = wallLineCorners(PLATES[2]);
  return { x0: a[0], x1: b[0], z: a[1] };
}

// --- CEO office (level 27) -------------------------------------------------------------------

function ceoFurniture(): Placement[] {
  const p = (type: Placement["type"], x: number, z: number, rot: Rot, cell: CellId) => place(type, x, z, rot, cell);
  return [
    // The CEO sits with the Big_Window and the city behind, facing the room.
    p("executiveDesk", 0, -7.6, 0, "executive"),
    p("executiveChair", 0, -8.07, 0, "executive"),
    p("monitor", 0.15, -6.92, 2, "executive"),
    p("sofa", -5.45, 0, 3, "lounge"),
    p("sofa", -7.6, 2.4, 2, "lounge"),
    p("coffeeTable", -7.6, 0, 1, "lounge"),
    p("wallScreen", -10.03, 0, 1, "lounge"),
    p("plant", 5.2, 8.6, 0, "common"),
    p("plant", -5.2, 8.6, 0, "common"),
    p("plant", 8, -7, 0, "common"),
    p("plant", -8, -7, 0, "common"),
  ];
}

const ceoZones = (): Zone[] => [
  { cell: "executive", type: "executive", rect: rect(-3, -9.6, 3, -5), approach: [0, -5.4] },
  { cell: "lounge", type: "lounge", rect: rect(-10.1, -3.4, -5, 3.4), approach: [-8.2, -1.8] },
];

// --- Amenity floor (level 26) ----------------------------------------------------------------

const wall = (x0: number, z0: number, x1: number, z1: number): Blocker => ({
  rect: rect(x0, z0, x1, z1),
  height: PARTITION_HEIGHT,
  kind: "wall",
  partition: true,
});

/** Two meeting rooms on the west side: end walls, a cross wall and a door wall with two 1.6 m doorways. */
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

  // Cafeteria: a counter line at the back and three tables with four chairs each.
  for (const x of [-2.6, 0, 2.6]) add("kitchenCounter", x, -12, 0, "cafeteria");
  for (const x of [-5.2, 0, 5.2]) {
    add("diningTable", x, -8.8, 0, "cafeteria");
    add("chair", x - 0.45, -8.8 - 0.85, 0, "cafeteria"); // north side, faces the table (+z)
    add("chair", x + 0.45, -8.8 - 0.85, 0, "cafeteria");
    add("chair", x - 0.45, -8.8 + 0.85, 2, "cafeteria"); // south side, faces -z
    add("chair", x + 0.45, -8.8 + 0.85, 2, "cafeteria");
  }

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

  // Common area at the front.
  for (const [x, z] of [[6, 10], [-6, 10], [9, 7], [-9, 7]] as const) add("plant", x, z, 0, "common");
  return out;
}

const amenityZones = (): Zone[] => [
  { cell: "cafeteria", type: "cafeteria", rect: rect(-8, -12.6, 8, -5.6), approach: [0, -6.4] },
  { cell: "meetingA", type: "meetingRoom", rect: rect(-13.3, -4.85, -6.65, -0.15), approach: [-7.4, -2.5] },
  { cell: "meetingB", type: "meetingRoom", rect: rect(-13.3, 0.15, -6.65, 4.85), approach: [-7.4, 2.5] },
  { cell: "gameRoom", type: "gameRoom", rect: rect(6.9, -5, 13.3, 5), approach: [7.9, 0] },
  { cell: "common", type: "open", rect: rect(-10, 5.2, 10, 12.8) },
];

// --- Layouts ---------------------------------------------------------------------------------

/** The layout of a special floor. Throws `RangeError` for any other level. */
export function specialLayout(level: SpecialLevel): FloorLayout {
  if (!isSpecialLevel(level)) throw new RangeError(`specialLayout: level ${level} is not a special level`);
  const amenity = level === AMENITY_LEVEL;
  const furniture = amenity ? amenityFurniture() : ceoFurniture();
  return {
    level,
    seed: 0,
    zones: amenity ? amenityZones() : ceoZones(),
    furniture,
    desks: [],
    walkable: {
      blockers: [...coreBlockers(clearHeight(level)), ...(amenity ? amenityPartitions() : []), ...furnitureBlockers(furniture)],
      extensions: [],
    },
    liftLobby: { ...LIFT_LOBBY },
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
  const grown = layout.walkable.blockers.map((b) => growRect(b.rect, REACH_MARGIN));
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
 * footprints inside the plate octagon, clear of the Core, of each other and of `LIFT_AISLE`;
 * every zone approach point reachable from the Lift_Lobby; named zones that do not overlap; the
 * partitions and the content counts of the two floors; and no desks.
 */
export function validateSpecialLayout(layout: FloorLayout): string[] {
  const out: string[] = [];
  if (!isSpecialLevel(layout.level)) return [`level ${layout.level} is not a special level`];
  const level = layout.level;
  const plate = plateFor(level);
  const { blockers, extensions } = layout.walkable;

  if (layout.desks.length !== 0) out.push(`desks must be empty, found ${layout.desks.length}`);
  if (extensions.length !== 0) out.push("special floors have no walkable extensions");

  // Footprints. Furniture blockers must mirror the placements, one for one, in order.
  const furnitureBlocks = blockers.filter((b) => b.kind === "furniture");
  const withFootprint = layout.furniture.filter((f) => f.footprint);
  if (
    furnitureBlocks.length !== withFootprint.length ||
    furnitureBlocks.some((b, i) => !sameRect(b.rect, withFootprint[i].footprint as Rect))
  ) {
    out.push("furniture blockers do not match the placement footprints");
  }
  const partitions = blockers.filter((b) => b.partition);
  furnitureBlocks.forEach((b, i) => {
    const name = `furniture block ${i} ${fmt(b.rect)}`;
    if (!rectInsideOctagon(b.rect, 0, plate)) out.push(`${name} lies outside the plate octagon`);
    if (rectsOverlap(b.rect, CORE)) out.push(`${name} overlaps the Core`);
    if (rectsOverlap(b.rect, LIFT_AISLE)) out.push(`${name} is in the lift aisle`);
    for (let j = i + 1; j < furnitureBlocks.length; j++) {
      if (rectsOverlap(b.rect, furnitureBlocks[j].rect)) out.push(`${name} overlaps furniture block ${j}`);
    }
    partitions.forEach((p, k) => {
      if (rectsOverlap(b.rect, p.rect)) out.push(`${name} overlaps partition ${k}`);
    });
  });

  // Partitions.
  partitions.forEach((p, k) => {
    if (p.kind !== "wall") out.push(`partition ${k} is not a wall blocker`);
    if (!(p.height > 0)) out.push(`partition ${k} has no height`);
    if (!rectInsideOctagon(p.rect, 0, plate)) out.push(`partition ${k} lies outside the plate octagon`);
    if (rectsOverlap(p.rect, CORE)) out.push(`partition ${k} overlaps the Core`);
    if (rectsOverlap(p.rect, LIFT_AISLE)) out.push(`partition ${k} is in the lift aisle`);
  });

  // Zones: no overlaps, outside the Core, with an approach point inside the zone.
  layout.zones.forEach((z, i) => {
    if (rectsOverlap(z.rect, CORE)) out.push(`zone ${z.cell} overlaps the Core`);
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
    need(count("sofa") >= 1, "the CEO office needs a sofa");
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
