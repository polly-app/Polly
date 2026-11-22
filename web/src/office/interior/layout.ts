// The office floors (levels 1 to 25): `layoutFloor(seed, level)` arranges the same furniture kit
// differently on every floor, inside fixed rules, so each floor looks like a new floor of the
// same company. Pure: no React, Three.js or DOM imports.
//
// The fixed part, shared with the lobby: the Core with the lift against the back face (see
// liftFrame.ts), and the 9 cells of the plate. A 1.8 m ring corridor runs round the centre
// square, and 2 m corridors run out to the glass between the cells, so every module is reached
// the same way whatever the seed picks.
//
// The seeded part:
//  - The back cell (c10) holds the Core; in front of the lift doors is the arrival lounge: a clear
//    aisle from the doors to the ring corridor with seating either side, in one of two arrangements.
//  - The centre square (c11) is the Commons: a lounge, a communal table or a coffee island.
//  - Two of the three outer edge cells are the work areas: a pod of four desks each, so a floor
//    seats exactly eight (DESKS_PER_FLOOR), and by the window beyond each pod the talk nook: two
//    armchairs face to face across a low table, where the user sits down with an agent. Beside
//    each pod stands its space wall (spaceScreens.ts): a free-standing accent wall with a big
//    screen facing the pod, a credenza under it.
//  - The other 5 cells get the kitchen, a glass meeting room, and three of lounge, focus pods, a
//    library corner or a second meeting room, shuffled.
//  - Each module picks its own variant: which rug, which seating.
//
// Composition, as in an architect's render: every module is symmetric about its cell's centre
// line where it can be, desks stand in straight pods parallel to the cell's glass, a meeting room
// has its table on its centre line, running from the centred door to the painted feature wall with
// the display on it, a kitchen has a terracotta splashback, and a cell keeps at most one plant.
//
// Every module is written once in a cell frame (u across the cell, v outward from the tower
// centre) and turned into place by quarter turns about the tower centre, so the four edge cells
// share one design and the four corner cells another.

import { mulberry32 } from "../world/noise";
import { BODY_RADIUS } from "./dimensions";
import { isOfficeLevel } from "./officeLevels";
import { FURNITURE_SIZE, furnitureBlockers, place, POD, type Rot } from "./furniture";
import { insideOctagon, rectInsideOctagon, rectsOverlap } from "./geom";
import { boundsOf } from "./footprint";
import { isWalkableIn } from "./interiorWalkable";
import { centreOf, liftFrame } from "./liftFrame";
import { displayOn, FEATURE_T, featureBlockers, featureWall } from "./featureWalls";
import { hangScreen, OFFICE_SCREENS, spaceScreenId } from "./spaceScreens";
import { CELL_IDS, CELL_RECTS, clearHeight, columnBlockers, coreBlockers } from "./shell";
import { PLATES } from "./specialFloors";
import type { Blocker, Desk, DeskId, Feature, FeatureFinish, FloorLayout, FurnitureType, GridCellId, SpaceScreen, Placement, Rect, Spot, TalkNook, ZoneType } from "./types";

type Q = 0 | 1 | 2 | 3;
type Box = { u0: number; u1: number; v0: number; v1: number };
type Rng = () => number;

export type ModuleKind = "desks" | "kitchen" | "meeting" | "lounge" | "focus" | "library" | "arrival" | "commons";

/** Desks on every office floor: two pods of four. A ninth agent opens the next floor. */
export const DESKS_PER_FLOOR = 8;

/** Height of the glass walls of the meeting rooms. */
export const GLASS_WALL_H = 2.6;
const GLASS_T = 0.08;
/** Clearance round an agent's approach point (wider than the body radius: agents path on a 0.25 m grid). */
export const APPROACH_CLEARANCE = 0.4;
/** The ring corridor round the centre square: the outer modules start this far from the tower centre. */
const RING = 6.3;
/** The centre square (the Commons) is |x|, |z| <= 4.5; its pieces keep 0.6 m from its edge. */
const COMMONS_HALF = 3.9;
/** The 2 m corridors between cells: an edge module stays within |u| <= 4.3. */
const EDGE_HALF = 4.3;
/** Furniture stays this far from the glass line. */
const OUTER = 16.3;
/** Corner modules use the square [RING, CORNER_END]^2, which clears the chamfer. */
const CORNER_END = 13.0;

const EDGE_CELLS: readonly [GridCellId, Q][] = [["c12", 0], ["c21", 1], ["c10", 2], ["c01", 3]];
const CORNER_CELLS: readonly [GridCellId, Q][] = [["c22", 0], ["c20", 1], ["c00", 2], ["c02", 3]];
/** The cells that take a seeded module (all but the lift cell and the centre square). */
type ModuleCell = Exclude<GridCellId, "c10" | "c11">;
const MODULE_CELLS: readonly ModuleCell[] = ["c21", "c12", "c01", "c22", "c20", "c00", "c02"];
/** Desk ordinals run through the pods in this cell order: nearest the lift first. */
const DESK_ORDER: readonly GridCellId[] = ["c01", "c21", "c12"];
/** The edge cells a work area (desk pod and talk nook) can take. */
const WORK_CELLS: readonly ModuleCell[] = ["c21", "c12", "c01"];
/** The office floors' lift: they all sit on Plate_0. */
const LIFT = liftFrame(1);

const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;
/** Frame direction of a quarter turn: rot 0 faces +v, 1 faces +u, 2 faces -v, 3 faces -u. */
const FWD: readonly [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

const r4 = (n: number) => (((n % 4) + 4) % 4) as Rot;
const yawOf = (rot: number) => (r4(rot) * Math.PI) / 2;
const pick = <T,>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

/** One cell being filled: collects placements, walls, desks and spots in local coordinates. */
class CellBuilder {
  readonly items: Placement[] = [];
  readonly walls: Blocker[] = [];
  readonly desks: Omit<Desk, "id" | "ordinal">[] = [];
  readonly spots: Omit<Spot, "approach">[] = [];
  /** Two seats face to face (indices into `spots`): the cell's talk nook. */
  readonly nooks: [number, number][] = [];
  readonly features: Feature[] = [];
  /** space screens, numbered once the floor is built (`spaceScreens` of the layout). */
  readonly screens: Omit<SpaceScreen, "id">[] = [];
  type: ZoneType = "open";
  constructor(
    readonly cell: GridCellId,
    readonly q: Q,
  ) {}

  /** Cell frame (u, v) to HQ-local (x, z): a rotation by q quarter turns about the tower centre. */
  at(u: number, v: number): [number, number] {
    const c = COS[this.q];
    const s = SIN[this.q];
    return [c * u + s * v, -s * u + c * v];
  }

  put(type: FurnitureType, u: number, v: number, rot: number): void {
    const [x, z] = this.at(u, v);
    this.items.push(place(type, x, z, r4(rot + this.q), this.cell));
  }

  /** A desk with its chair and monitor; the person sits facing `rot` (frame quarter turns). */
  workstation(u: number, v: number, rot: number): void {
    const [fu, fv] = FWD[r4(rot)];
    this.put("desk", u, v, rot);
    this.put("monitor", u + fu * 0.18, v + fv * 0.18, rot + 2);
    const cu = u - fu * 0.82;
    const cv = v - fv * 0.82;
    this.put("chair", cu, cv, rot);
    const [dx, dz] = this.at(u, v);
    this.desks.push({
      cell: this.cell,
      x: dx,
      z: dz,
      rot: r4(rot + this.q),
      seat: this.at(cu, cv),
      approach: this.at(cu - fu * 0.9, cv - fv * 0.9),
      facing: yawOf(rot + this.q),
    });
  }

  /** A seat facing `rot`: the spot sits `forward` metres in front of the piece's centre. */
  seat(u: number, v: number, rot: number, seatY: number, forward = 0.08): void {
    const [fu, fv] = FWD[r4(rot)];
    const [x, z] = this.at(u + fu * forward, v + fv * forward);
    this.spots.push({ x, z, yaw: yawOf(rot + this.q), pose: "sit", cell: this.cell, seatY });
  }

  stand(u: number, v: number, rot: number): void {
    const [x, z] = this.at(u, v);
    this.spots.push({ x, z, yaw: yawOf(rot + this.q), pose: "stand", cell: this.cell });
  }

  /** A painted feature wall on the frame line (u0, v0)-(u1, v1), cladding the glass wall there if any. */
  feature(u0: number, v0: number, u1: number, v1: number, finish: FeatureFinish, height = GLASS_WALL_H + 0.02): void {
    const [ax, az] = this.at(u0, v0);
    const [bx, bz] = this.at(u1, v1);
    this.features.push(featureWall(ax, az, bx, bz, height, finish));
  }

  /** A display on the feature wall through the frame point (u, v), facing the frame direction `rot`. */
  display(u: number, v: number, rot: number): void {
    const [fu, fv] = FWD[r4(rot)];
    const [x, z] = this.at(u, v);
    const [dx, dz] = this.at(fu, fv);
    this.features.push(displayOn(x, z, dx, dz));
  }

  /**
   * A space screen on the face of a feature wall: the face is at frame point (u, v), the screen
   * faces the frame direction `rot`, `w` x `h` with its centre `y` above the floor; its bezel goes
   * in `features`.
   */
  pageScreen(u: number, v: number, rot: number, w: number, h: number, y: number): void {
    const [x, z] = this.at(u, v);
    const [fu, fv] = FWD[r4(rot)];
    const [dx, dz] = this.at(fu, fv);
    const { screen, bezel } = hangScreen({ x, z }, [Math.round(dx), Math.round(dz)], w, h, y);
    this.screens.push(screen);
    this.features.push(bezel);
  }

  /** A glass wall from (u0, v0) to (u1, v1), axis-aligned in the frame. */
  glass(u0: number, v0: number, u1: number, v1: number): void {
    const [ax, az] = this.at(u0, v0);
    const [bx, bz] = this.at(u1, v1);
    const t = GLASS_T / 2;
    const rect: Rect = { x0: Math.min(ax, bx) - t, z0: Math.min(az, bz) - t, x1: Math.max(ax, bx) + t, z1: Math.max(az, bz) + t };
    this.walls.push({ rect, height: GLASS_WALL_H, kind: "wall", partition: true, glass: true });
  }
}

// --- Modules -----------------------------------------------------------------------------------

/** A sofa (2 seats) facing `rot`, centred at (u, v). */
function sofa(b: CellBuilder, u: number, v: number, rot: number): void {
  b.put("sofa", u, v, rot);
  const [fu, fv] = FWD[r4(rot)];
  // The two seats sit along the sofa's length, which runs across its facing direction.
  const [au, av] = [fv, fu];
  for (const s of [-0.5, 0.5]) b.seat(u + au * s, v + av * s, rot, 0.42, 0.1);
}

/** A high-backed booth sofa facing `rot`, centred at (u, v), with its two seats. */
function booth(b: CellBuilder, u: number, v: number, rot: number): void {
  b.put("booth", u, v, rot);
  const [fu, fv] = FWD[r4(rot)];
  // The seats sit along the booth's length, which runs across its facing direction.
  const [au, av] = [fv, fu];
  for (const s of POD.seats) b.seat(u + au * s, v + av * s, rot, POD.seat.y, POD.seat.z);
}

/**
 * Two booths facing each other across a coffee table, centred at (u, v): a meeting nook for two to
 * four. `along` is the axis they face each other on.
 */
function boothPair(b: CellBuilder, u: number, v: number, along: "u" | "v"): void {
  const gap = 1.25;
  if (along === "v") {
    booth(b, u, v - gap, 0);
    b.put("coffeeTable", u, v, 0);
    booth(b, u, v + gap, 2);
  } else {
    booth(b, u - gap, v, 1);
    b.put("coffeeTable", u, v, 1);
    booth(b, u + gap, v, 3);
  }
}

function armchair(b: CellBuilder, u: number, v: number, rot: number): void {
  b.put("armchair", u, v, rot);
  b.seat(u, v, rot, 0.44);
}

/** A pod of desks: `n` desks per row, two rows back to back, rows along u (`along`) or v. */
function deskPod(b: CellBuilder, cu: number, cv: number, n: 2 | 3, along: "u" | "v"): void {
  // A centimetre between neighbours, so touching desks never count as overlapping.
  for (let i = 0; i < n; i++) {
    const t = (i - (n - 1) / 2) * 1.61;
    if (along === "u") {
      b.workstation(cu + t, cv - 0.405, 0);
      b.workstation(cu + t, cv + 0.405, 2);
    } else {
      b.workstation(cu - 0.405, cv + t, 1);
      b.workstation(cu + 0.405, cv + t, 3);
    }
  }
}

/** A small nook by the window of an edge cell, in v from about 12.6 to OUTER, symmetric about u = 0. */
function windowNook(b: CellBuilder, rng: Rng): void {
  if (rng() < 0.6) {
    // Two armchairs face each other across a low table on a rug.
    b.put("rugAlt", 0, 14.7, 0);
    armchair(b, -1.2, 14.7, 1);
    armchair(b, 1.2, 14.7, 3);
    b.put("coffeeTable", 0, 14.7, 1);
  } else {
    // Two booths facing each other across a low table, side on to the glass.
    boothPair(b, 0, 14.7, "u");
  }
}

/** The one plant of an edge cell: a tall plant in its left corner by the glass. */
const edgePlant = (b: CellBuilder) => b.put("tallPlant", -3.6, 15.75, 0);
/** The one plant of a corner cell: a tall plant against the chamfer, clear of the corridors. */
const cornerPlant = (b: CellBuilder) => b.put("tallPlant", 14.2, 10.6, 0);

/**
 * The talk nook by the window of a work area: two armchairs face to face across a low table on a
 * rug, a little over two metres apart. The user and an agent sit here to talk (office/talk).
 */
function talkNook(b: CellBuilder): void {
  b.put("rugAlt", 0, 14.7, 0);
  const first = b.spots.length;
  armchair(b, -1.2, 14.7, 1);
  armchair(b, 1.2, 14.7, 3);
  b.nooks.push([first, first + 1]);
  b.put("coffeeTable", 0, 14.7, 1);
}

/**
 * The work area's space wall: a free-standing wall in the building's accent along the cell's +u
 * side, the screen on it facing the pod across the open floor, centred on the pod's line `v`; a
 * low credenza under the screen, and two standing places in front of it for agents reading it.
 */
function screenWall(b: CellBuilder, v: number): void {
  const { wallU, wallLength, wallH, w, h, cy, standU, standDv } = OFFICE_SCREENS;
  b.feature(wallU, v - wallLength / 2, wallU, v + wallLength / 2, "accentLobby", wallH);
  const face = wallU - FEATURE_T / 2;
  b.pageScreen(face, v, 3, w, h, cy);
  b.put("credenza", face - FURNITURE_SIZE.credenza.d / 2 - 0.02, v, 3);
  for (const dv of [-standDv, standDv]) b.stand(standU, v + dv, 1);
}

/**
 * A work area (edge cells only): one straight pod of four desks parallel to the glass, the talk
 * nook by the window beyond it, and the space wall beside the pod (the pod sits off the cell's
 * centre line, away from the wall, so the screen has room in front of it).
 */
function desks(b: CellBuilder, box: Box): void {
  b.type = "deskPod";
  const v = box.v0 + 2.6;
  deskPod(b, OFFICE_SCREENS.podShift, v, 2, "u");
  screenWall(b, v);
  talkNook(b);
  edgePlant(b);
}

function meeting(b: CellBuilder, box: Box, edge: boolean): void {
  b.type = "meeting";
  // A freestanding glass room with its door centred on the wall toward the Core. The table runs on
  // the room's centre line from the door to the far wall, the room's painted feature wall, with
  // the display centred on it; chairs evenly along both long sides and one at the door end.
  const room: Box = edge ? { u0: -3.0, u1: 3.0, v0: box.v0 + 0.5, v1: box.v0 + 6.3 } : { u0: box.u0 + 0.3, u1: box.u1 - 0.3, v0: box.v0 + 0.3, v1: box.v1 - 0.3 };
  const door = 1.4;
  const cu = (room.u0 + room.u1) / 2;
  b.glass(room.u0, room.v0, cu - door / 2, room.v0);
  b.glass(cu + door / 2, room.v0, room.u1, room.v0);
  b.glass(room.u0, room.v1, room.u1, room.v1);
  b.glass(room.u0, room.v0, room.u0, room.v1);
  b.glass(room.u1, room.v0, room.u1, room.v1);
  b.feature(room.u0, room.v1, room.u1, room.v1, "accentMeeting");
  b.display(cu, room.v1, 2);
  const cv = room.v1 - 2.75;
  b.put("meetingTable", cu, cv, 1);
  for (const dv of [-0.8, 0, 0.8]) {
    b.put("chair", cu - 0.98, cv + dv, 1);
    b.seat(cu - 0.98, cv + dv, 1, 0.47, 0);
    b.put("chair", cu + 0.98, cv + dv, 3);
    b.seat(cu + 0.98, cv + dv, 3, 0.47, 0);
  }
  b.put("chair", cu, cv - 1.6, 0);
  b.seat(cu, cv - 1.6, 0, 0.47, 0);
  // One plant, in the corner beside the display.
  b.put("tallPlant", room.u0 + 0.6, room.v1 - 0.8, 0);
}

function kitchen(b: CellBuilder, box: Box, edge: boolean): void {
  b.type = "kitchen";
  if (edge) {
    // Counters and the fridge along the glass in front of a terracotta splashback, an island with
    // stools, and two dining tables either side of the centre line.
    const v = OUTER - 0.35;
    b.put("kitchenCounter", -1.2, v, 2);
    b.put("kitchenCounter", 1.2, v, 2);
    b.put("fridge", 2.85, v - 0.02, 2);
    b.feature(-2.55, OUTER + 0.09, 3.3, OUTER + 0.09, "accentKitchen", 2.2);
    b.stand(-1.2, v - 0.85, 0);
    b.stand(0.9, v - 0.85, 0);
    b.put("kitchenCounter", 0, 12.9, 2);
    for (const u of [-0.8, 0, 0.8]) b.put("stool", u, 12.15, 0);
    b.stand(-1.8, 13.4, 1);
    for (const u of [-1.9, 1.9]) {
      const t = box.v0 + 2.6;
      b.put("diningTable", u, t, 0);
      for (const du of [-0.42, 0.42]) {
        b.put("chair", u + du, t - 0.8, 0);
        b.seat(u + du, t - 0.8, 0, 0.47, 0);
        b.put("chair", u + du, t + 0.8, 2);
        b.seat(u + du, t + 0.8, 2, 0.47, 0);
      }
    }
  } else {
    const v = box.v1 - 0.35;
    b.put("kitchenCounter", 7.6, v, 2);
    b.put("kitchenCounter", 10.0, v, 2);
    b.put("fridge", 11.65, v - 0.02, 2);
    b.feature(6.3, box.v1 + 0.1, 12.1, box.v1 + 0.1, "accentKitchen", 2.2);
    b.stand(7.6, v - 0.85, 0);
    b.stand(10.0, v - 0.85, 0);
    const c = 9.4;
    b.put("diningTable", c, 9.0, 0);
    for (const du of [-0.42, 0.42]) {
      b.put("chair", c + du, 8.2, 0);
      b.seat(c + du, 8.2, 0, 0.47, 0);
      b.put("chair", c + du, 9.8, 2);
      b.seat(c + du, 9.8, 2, 0.47, 0);
    }
  }
}

function lounge(b: CellBuilder, box: Box, edge: boolean, rng: Rng): void {
  b.type = "lounge";
  const c: [number, number] = edge ? [0, box.v0 + 4.0] : [(box.u0 + box.u1) / 2, (box.v0 + box.v1) / 2];
  const [u, v] = c;
  b.put(rng() < 0.5 ? "rug" : "rugAlt", u, v + 0.3, 0);
  // A walking gap of 1.25 m between the sofa and the table, so agents reach the sofa seats.
  b.put("coffeeTable", u, v - 0.25, 0);
  sofa(b, u, v + 1.75, 2);
  armchair(b, u - 1.75, v - 0.1, 1);
  armchair(b, u + 1.75, v - 0.1, 3);
  if (edge) {
    windowNook(b, rng);
    edgePlant(b);
  } else {
    cornerPlant(b);
  }
}

function focus(b: CellBuilder, box: Box, edge: boolean): void {
  b.type = "focus";
  if (edge) {
    // A booth nook down each side (two booths facing across a table), the centre left open, and
    // a sofa by the glass on the centre line.
    for (const side of [-1, 1] as const) boothPair(b, side * 3.2, box.v0 + 2.25, "v");
    b.put("rugAlt", 0, 14.3, 1);
    sofa(b, 0, 15.75, 2);
    armchair(b, -1.6, 14.0, 1);
    armchair(b, 1.6, 14.0, 3);
  } else {
    boothPair(b, box.u0 + 2.25, box.v1 - 1.4, "u");
    armchair(b, box.u0 + 1.2, box.v0 + 2.2, 1);
    armchair(b, box.u0 + 1.2, box.v0 + 3.4, 1);
    cornerPlant(b);
  }
}

function library(b: CellBuilder, box: Box, edge: boolean, rng: Rng): void {
  b.type = "library";
  if (edge) {
    for (const u of [-2.85, -0.95, 0.95, 2.85]) b.put("shelf", u, OUTER - 0.35, 2);
    b.put(rng() < 0.5 ? "rug" : "rugAlt", 0, 12.4, 0);
    sofa(b, 0, 13.2, 2);
    armchair(b, -1.9, 11.7, 1);
    armchair(b, 1.9, 11.7, 3);
    b.put("coffeeTable", 0, 11.9, 0);
  } else {
    b.put("shelf", box.u0 + 1.1, box.v1 - 0.35, 2);
    b.put("shelf", box.u0 + 3.0, box.v1 - 0.35, 2);
    b.put("rugAlt", 9.2, 9.4, 0);
    armchair(b, 8.2, 9.2, 1);
    armchair(b, 10.2, 9.2, 3);
    b.put("coffeeTable", 9.2, 9.2, 1);
    cornerPlant(b);
  }
}

/**
 * The arrival lounge in front of the lift doors (cell c10; in its frame v runs from the ring
 * corridor at 6.3 to the Core front at 12.5). The aisle |u| < 1.6 stays clear from the doors to
 * the ring, with a rug in it, and seating faces in from either side, framed by two tall plants.
 */
function arrival(b: CellBuilder, rng: Rng): void {
  b.type = "arrival";
  b.put("rugAlt", 0, 8.4, 1);
  b.put("tallPlant", -3.6, 6.9, 0);
  b.put("tallPlant", 3.6, 6.9, 0);
  if (rng() < 0.5) {
    sofa(b, -3.55, 9.0, 1);
    sofa(b, 3.55, 9.0, 3);
  } else {
    armchair(b, -3.4, 8.3, 1);
    armchair(b, -3.4, 9.6, 1);
    armchair(b, 3.4, 8.3, 3);
    armchair(b, 3.4, 9.6, 3);
  }
}

/**
 * The Commons in the centre square (cell c11, the plain local frame): the first thing seen when
 * the lift doors open. Its pieces stay within |x|, |z| <= 3.9, so the ring corridor stays clear;
 * two tall plants frame it on the far side.
 */
function commons(b: CellBuilder, rng: Rng): void {
  b.type = "commons";
  const c = COMMONS_HALF - 0.45;
  for (const x of [-c, c]) b.put("tallPlant", x, c, 0);
  switch (pick(rng, ["lounge", "table", "coffee"] as const)) {
    case "lounge":
      b.put(rng() < 0.5 ? "rug" : "rugAlt", 0, 0, 1);
      b.put("coffeeTable", 0, 0, 1);
      sofa(b, -1.55, 0, 1);
      sofa(b, 1.55, 0, 3);
      armchair(b, 0, 2.15, 2);
      break;
    case "table":
      // A communal table: two tables end to end, eight chairs, pendants over it.
      for (const x of [-0.81, 0.81]) b.put("diningTable", x, 0, 0);
      for (const x of [-1.2, -0.4, 0.4, 1.2]) {
        b.put("chair", x, -0.8, 0);
        b.seat(x, -0.8, 0, 0.47, 0);
        b.put("chair", x, 0.8, 2);
        b.seat(x, 0.8, 2, 0.47, 0);
      }
      break;
    case "coffee":
      // A coffee island with stools on its far side, and two lounge chairs round a low table.
      b.put("kitchenCounter", 0, -1.2, 0);
      for (const x of [-0.8, 0, 0.8]) b.put("stool", x, -0.45, 2);
      b.stand(-0.4, -2.05, 0);
      b.put("rugAlt", 0, 2.0, 0);
      b.put("coffeeTable", 0, 2.0, 0);
      armchair(b, -1.2, 2.0, 1);
      armchair(b, 1.2, 2.0, 3);
      break;
  }
}

type ModuleFn = (b: CellBuilder, box: Box, edge: boolean, rng: Rng) => void;
// `desks` reads only the box: it is placed on edge cells alone (see `moduleAssignment`).
const MODULES: Record<Exclude<ModuleKind, "arrival" | "commons">, ModuleFn> = { desks, kitchen, meeting, lounge, focus, library };

// --- The floor --------------------------------------------------------------------------------


/** The seeded random source of a floor. */
export const floorRng = (seed: number, level: number): Rng => mulberry32(Math.imul(seed, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b));

/**
 * Which module goes in which of the 7 module cells, for a seed and level: the two work areas on
 * two of the three edge cells, the kitchen, a meeting room and three extras shuffled over the
 * rest.
 */
export function moduleAssignment(rng: Rng): Record<ModuleCell, Exclude<ModuleKind, "arrival" | "commons">> {
  const extras: Exclude<ModuleKind, "arrival" | "commons">[] = ["lounge", "focus", "library", "meeting"];
  // Three of the four extras: drop one at random.
  extras.splice(Math.floor(rng() * extras.length) % extras.length, 1);
  const kinds: Exclude<ModuleKind, "arrival" | "commons">[] = ["kitchen", "meeting", ...extras];
  // Fisher-Yates with the floor's own random source.
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const open = WORK_CELLS[Math.floor(rng() * WORK_CELLS.length) % WORK_CELLS.length];
  const out = {} as Record<ModuleCell, Exclude<ModuleKind, "arrival" | "commons">>;
  let k = 0;
  for (const c of MODULE_CELLS) out[c] = WORK_CELLS.includes(c) && c !== open ? "desks" : kinds[k++];
  return out;
}

/**
 * The first point next to a spot that can be walked to from the lift: in front of it, then to
 * either side, then behind. Null when there is none.
 */
export function approachFor(ok: (x: number, z: number) => boolean, s: Omit<Spot, "approach">): [number, number] | null {
  if (s.pose === "stand") return ok(s.x, s.z) ? [s.x, s.z] : null;
  const f: [number, number] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  const side: [number, number] = [f[1], -f[0]];
  const tries: [number, number, number][] = [];
  for (const d of [0.75, 0.95, 1.2]) tries.push([f[0], f[1], d]);
  for (const d of [0.75, 1.0]) tries.push([side[0], side[1], d], [-side[0], -side[1], d]);
  tries.push([-f[0], -f[1], 0.8]);
  for (const [dx, dz, d] of tries) {
    const p: [number, number] = [s.x + dx * d, s.z + dz * d];
    if (ok(p[0], p[1])) return p;
  }
  return null;
}

/**
 * The layout of office floor `level` (1 and up, past the named floors) at `seed`. Equal arguments
 * give equal results. Throws `RangeError` for a level that is not an office level or a seed that
 * is not an integer.
 */
export function layoutFloor(seed: number, level: number): FloorLayout {
  if (!Number.isInteger(seed)) throw new RangeError(`layoutFloor: seed ${seed} is not an integer`);
  if (!isOfficeLevel(level)) throw new RangeError(`layoutFloor: level ${level} is not an office level`);
  const rng = floorRng(seed, level);
  const assignment = moduleAssignment(rng);
  const builders: CellBuilder[] = [];

  for (const [cell, q] of EDGE_CELLS) {
    const b = new CellBuilder(cell, q);
    if (cell === "c10") arrival(b, rng);
    else MODULES[assignment[cell as ModuleCell]](b, { u0: -EDGE_HALF, u1: EDGE_HALF, v0: RING, v1: OUTER }, true, rng);
    builders.push(b);
  }
  for (const [cell, q] of CORNER_CELLS) {
    const b = new CellBuilder(cell, q);
    MODULES[assignment[cell as ModuleCell]](b, { u0: RING, u1: CORNER_END, v0: RING, v1: CORNER_END }, false, rng);
    builders.push(b);
  }
  const centre = new CellBuilder("c11", 0);
  commons(centre, rng);
  builders.push(centre);

  const furniture = builders.flatMap((b) => b.items);
  const walls = builders.flatMap((b) => b.walls);
  const features = builders.flatMap((b) => b.features);
  const height = clearHeight(level);
  const base: FloorLayout = {
    level,
    seed,
    zones: CELL_IDS.map((cell) => {
      const b = builders.find((x) => x.cell === cell)!;
      return { cell, type: b.type, rect: CELL_RECTS[cell] };
    }),
    furniture,
    desks: [],
    walkable: { blockers: [...coreBlockers(LIFT, height), ...columnBlockers(PLATES[0], height), ...walls, ...featureBlockers(features), ...furnitureBlockers(furniture)], extensions: [] },
    liftLobby: { ...LIFT.liftLobby },
    features,
  };

  // Desks, numbered through the pods nearest the lift first; each pod's space screen in the same
  // order (P1 beside desks 1 to 4, P2 beside 5 to 8).
  let ordinal = 0;
  const deskList: Desk[] = [];
  const spaceScreens: SpaceScreen[] = [];
  for (const cell of DESK_ORDER) {
    const b = builders.find((x) => x.cell === cell)!;
    for (const d of b.desks) {
      ordinal += 1;
      deskList.push({ ...d, ordinal, id: `L${level}-D${String(ordinal).padStart(2, "0")}` as DeskId });
    }
    for (const s of b.screens) spaceScreens.push({ ...s, id: spaceScreenId(level, spaceScreens.length + 1) });
  }
  // Spots, each with an approach point; a spot nobody can reach is dropped. Agents walk on a coarser
  // grid than the player, so their approach points keep a wider clearance than the body radius.
  const reach = reachable(base);
  const ok = (x: number, z: number) => isWalkableIn(base, x, z, APPROACH_CLEARANCE) && reach(x, z);
  const spots: Spot[] = [];
  const nooks: TalkNook[] = [];
  for (const b of builders) {
    const kept = new Map<number, Spot>();
    b.spots.forEach((s, i) => {
      const approach = approachFor(ok, s);
      if (!approach) return;
      const spot = { ...s, approach };
      kept.set(i, spot);
      spots.push(spot);
    });
    for (const [i, j] of b.nooks) {
      const a = kept.get(i);
      const c = kept.get(j);
      if (a && c) nooks.push({ cell: b.cell, seats: [a, c] });
    }
  }
  return { ...base, desks: deskList, spots, nooks, spaceScreens };
}

// --- Checks -----------------------------------------------------------------------------------

/** The aisle out of the lift, from the Core front to the ring corridor, that office floors keep clear. */
export const ARRIVAL_AISLE: Rect = { x0: -1.6, z0: LIFT.core.z1, x1: 1.6, z1: -RING };
const REACH_STEP = 0.2;

/**
 * Grid points reachable from the lift lobby by a body of BODY_RADIUS, as a lookup. The blockers
 * are rasterised onto the grid once (instead of testing every blocker at every point), which keeps
 * a whole floor's check to a couple of milliseconds. Each blocker is grown by the radius as a
 * square, so the check is a little stricter than the real (round) body.
 */
function reachable(layout: FloorLayout): (x: number, z: number) => boolean {
  const o = -17.2;
  const r = BODY_RADIUS;
  const n = Math.ceil((2 * -o) / REACH_STEP) + 1;
  const blocked = new Uint8Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (!insideOctagon(o + i * REACH_STEP, o + j * REACH_STEP, r, PLATES[0])) blocked[i * n + j] = 1;
  const clampI = (v: number) => Math.min(Math.max(v, 0), n - 1);
  for (const b of layout.walkable.blockers) {
    const rect = boundsOf(b);
    const i0 = clampI(Math.ceil((rect.x0 - r - o) / REACH_STEP - 1e-9));
    const i1 = clampI(Math.floor((rect.x1 + r - o) / REACH_STEP + 1e-9));
    const j0 = clampI(Math.ceil((rect.z0 - r - o) / REACH_STEP - 1e-9));
    const j1 = clampI(Math.floor((rect.z1 + r - o) / REACH_STEP + 1e-9));
    for (let i = i0; i <= i1; i++) blocked.fill(1, i * n + j0, i * n + j1 + 1);
  }
  const seen = new Uint8Array(n * n);
  const [sx, sz] = centreOf(layout.liftLobby);
  const start = Math.round((sx - o) / REACH_STEP) * n + Math.round((sz - o) / REACH_STEP);
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const i = Math.floor(k / n);
    const j = k % n;
    for (const [ni, nj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const nk = ni * n + nj;
      if (seen[nk] || blocked[nk]) continue;
      seen[nk] = 1;
      stack.push(nk);
    }
  }
  // A point counts as reached when a grid point within one step of it is.
  return (x, z) => {
    const i0 = Math.floor((x - o) / REACH_STEP);
    const j0 = Math.floor((z - o) / REACH_STEP);
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const i = i0 + di;
      const j = j0 + dj;
      if (i >= 0 && j >= 0 && i < n && j < n && seen[i * n + j]) return true;
    }
    return false;
  };
}

const shrink = (r: Rect): Rect => ({ x0: r.x0 + 1e-6, z0: r.z0 + 1e-6, x1: r.x1 - 1e-6, z1: r.z1 - 1e-6 });

/** Rule violations of an office floor layout, as readable messages. Empty when it is valid. */
export function validateOfficeLayout(layout: FloorLayout): string[] {
  const out: string[] = [];
  const blocking = layout.furniture.filter((p) => p.footprint);
  for (const p of layout.furniture) {
    const f = p.footprint ?? { x0: p.x, z0: p.z, x1: p.x, z1: p.z };
    if (!rectInsideOctagon(f)) out.push(`${p.type} at (${p.x}, ${p.z}) leaves the floor`);
    if (p.footprint && rectsOverlap(p.footprint, LIFT.core)) out.push(`${p.type} at (${p.x}, ${p.z}) overlaps the Core`);
    if (p.footprint && rectsOverlap(p.footprint, LIFT.liftLobby)) out.push(`${p.type} at (${p.x}, ${p.z}) blocks the lift lobby`);
    if (p.footprint && rectsOverlap(p.footprint, ARRIVAL_AISLE)) out.push(`${p.type} at (${p.x}, ${p.z}) blocks the arrival aisle`);
  }
  for (let i = 0; i < blocking.length; i++)
    for (let j = i + 1; j < blocking.length; j++) {
      const a = blocking[i];
      const b = blocking[j];
      if (rectsOverlap(shrink(a.footprint!), shrink(b.footprint!))) out.push(`${a.type} at (${a.x}, ${a.z}) overlaps ${b.type} at (${b.x}, ${b.z})`);
    }
  const types = new Map<ZoneType, number>();
  for (const z of layout.zones) types.set(z.type, (types.get(z.type) ?? 0) + 1);
  if ((types.get("kitchen") ?? 0) !== 1) out.push("a floor needs exactly one kitchen");
  if ((types.get("meeting") ?? 0) < 1) out.push("a floor needs a meeting room");
  if ((types.get("deskPod") ?? 0) !== 2) out.push("a floor needs two desk pods");
  if (layout.desks.length !== DESKS_PER_FLOOR) out.push(`a floor seats ${DESKS_PER_FLOOR}, not ${layout.desks.length}`);
  if ((layout.nooks ?? []).length !== 2) out.push(`a floor needs a talk nook by each pod, found ${(layout.nooks ?? []).length}`);
  const ids = new Set(layout.desks.map((d) => d.id));
  if (ids.size !== layout.desks.length) out.push("desk ids repeat");
  if ((types.get("commons") ?? 0) !== 1) out.push("a floor needs its Commons");
  const reach = reachable(layout);
  const [lx, lz] = centreOf(layout.liftLobby);
  if (!reach(lx, lz) || !isWalkableIn(layout, lx, lz)) out.push("the lift lobby is not walkable");
  for (const d of layout.desks) {
    if (!insideOctagon(d.seat[0], d.seat[1])) out.push(`desk ${d.id} seat leaves the floor`);
    if (!reach(d.approach[0], d.approach[1])) out.push(`desk ${d.id} cannot be reached from the lift`);
  }
  for (const s of layout.spots ?? []) if (!reach(s.approach[0], s.approach[1])) out.push(`spot at (${s.x}, ${s.z}) cannot be reached from the lift`);
  return out;
}
