// The floors of a department's tower, drawn for its compact plate (building.ts): a lobby and the
// studio floors. Pure and deterministic: no seed, the same building gives the same layouts. The
// lobby reaches out through the front doorway to the vestibule (`towerEntrance`), as the HQ's does.
//
// Every floor has the lift in its Core against the back face, as in the HQ. Out of the lift on a
// studio floor: the review corner on the left, a lounge facing the review wall's screen (placed by
// `studioScreen`); the residents' workplaces on the right, and past them the space wall, the review
// wall's twin facing it across the floor (`studioSpaceScreen`); ahead, a layout table in the middle,
// then a shared table toward the front glass with storage either side of it, and (in the Media
// Studio) the posters wall in front of the glass behind it, facing the lift (`studioPosterScreen`);
// plants in the corners. The three walls are alike: full height, in the accent, a screen on each. The lobby: a doormat inside
// the front doors, planters along the walk to the lift, a reception desk on the left before the
// department's accent wall, a lounge on the right.
//
// Sizes follow the plate: a wider tower gets the same plan with more room round it. Which pieces
// stand where comes from the department's look (`StudioFurniture`). Coordinates are building-local
// metres, +z toward the tower's front.
//
// The two armchairs of the review corner face each other across its low table: the floor's talk
// nook, where the user sits down with one of the residents (office/talk), as by a pod in the HQ.

import { type Building, type StudioFurniture, towerEntrance } from "./building";
import { featureBlockers, featureWall } from "./featureWalls";
import { furnitureBlockers, place, type Rot } from "./furniture";
import { isWalkableIn } from "./interiorWalkable";
import { APPROACH_CLEARANCE, approachFor } from "./layout";
import { liftFrame } from "./liftFrame";
import { hangScreen, spaceScreenId } from "./spaceScreens";
import { clearHeight, columnBlockers, coreBlockers } from "./shell";
import type { CellId, Desk, DeskId, Feature, FloorLayout, FurnitureType, SpaceScreen, Placement, Rect, Spot, TalkNook } from "./types";

/** The look's furniture when a department names none. */
export const DEFAULT_STUDIO_FURNITURE: StudioFurniture = {
  workplace: "desk",
  lounge: "sofa",
  table: "meetingTable",
  plant: "tallPlant",
  rug: "rugLarge",
  storage: "shelf",
};

/** Workplaces on each studio floor. */
export const STUDIO_DESKS = 4;

/** The big wall screen of a studio floor: its centre (building-local, y above the floor), size and facing. */
export type StudioScreenSpot = { x: number; y: number; z: number; w: number; h: number; yaw: number };

/** The doormat inside the front doors, and where a player put inside (the benchmark) stands. */
export type LobbyDoor = { exit: Rect; arrive: { x: number; z: number; yaw: number } };

const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });
const furnitureOf = (b: Building): StudioFurniture => b.look?.furniture ?? DEFAULT_STUDIO_FURNITURE;
const halfOf = (b: Building): number => b.plates[0].half;

/** The front doors of a tower's lobby, and where the player stands on coming in (facing the lift). */
export function lobbyDoor(b: Building): LobbyDoor {
  const front = halfOf(b) - 0.1;
  return { exit: rect(-1.3, front - 0.85, 1.3, front + 0.2), arrive: { x: 0, z: front - 2.6, yaw: Math.PI } };
}

/** The studio walls' screens: their height at most, their bottom edge, and the wall kept clear over them. */
const WALL_SCREEN = { maxH: 2.9, y0: 0.45, over: 0.6 } as const;

/** How far a studio's screen walls (review, space, posters) stand inside the glass line. */
const WALL_INSET_FROM_EDGE = 1.0;

/** Where the studio floor's wall screen hangs, in front of its review wall, facing the lounge (+x). */
export function studioScreen(b: Building, level: number): StudioScreenSpot {
  const wallX = -(halfOf(b) - WALL_INSET_FROM_EDGE);
  const h = Math.min(WALL_SCREEN.maxH, clearHeight(level) - WALL_SCREEN.y0 - WALL_SCREEN.over);
  return { x: wallX + REVIEW_WALL_T / 2 + 0.04, y: WALL_SCREEN.y0 + h / 2, z: 0, w: (h * 16) / 9, h, yaw: Math.PI / 2 };
}

/** Thickness of the review wall. */
const REVIEW_WALL_T = 0.16;

/** The middle layout table's centre (z), and its rug's depth. */
const LAYOUT_TABLE_Z = 0.3;
/** The shared table's centre (z) toward the front glass. */
const sharedTableZ = (b: Building): number => 5.6 + (halfOf(b) - 10.25) * 0.5;
/** Half the length of each screen wall (review, space, posters). */
const SCREEN_WALL_HALF = 3.0;

/**
 * Where a Media Studio floor's posters screen hangs: on the posters wall, a full-height wall in front
 * of the front glass behind the shared table, the review wall's like, facing the lift (-z) across
 * the floor so it is the first thing seen on stepping out. The review wall's screen's size and shape
 * (16:9), level with it. Null on the UI Studio's floors, which have no posters wall.
 */
export function studioPosterScreen(b: Building, level: number): StudioScreenSpot | null {
  if (b.look?.wall === "designs") return null;
  const wallZ = halfOf(b) - WALL_INSET_FROM_EDGE;
  const v = studioScreen(b, level);
  return { x: 0, y: v.y, z: wallZ - REVIEW_WALL_T / 2 - 0.04, w: v.w, h: v.h, yaw: Math.PI };
}

type Seat = Omit<Spot, "approach">;
type Builder = { items: Placement[]; desks: Omit<Desk, "id" | "ordinal">[]; seats: Seat[] };

const put = (o: Builder, type: FurnitureType, x: number, z: number, rot: Rot, cell: CellId, yaw?: number) => o.items.push(place(type, x, z, rot, cell, yaw));

/** Seat height of an armchair, and how far its seat sits forward of the piece's centre (as in the HQ). */
const ARMCHAIR_SEAT_Y = 0.44;
const SEAT_FORWARD = 0.08;

/** An armchair turned to `yaw`, with its seat. */
function armchair(o: Builder, x: number, z: number, rot: Rot, cell: CellId, yaw: number): void {
  put(o, "armchair", x, z, rot, cell, yaw);
  o.seats.push({ x: x + Math.sin(yaw) * SEAT_FORWARD, z: z + Math.cos(yaw) * SEAT_FORWARD, yaw, pose: "sit", cell, seatY: ARMCHAIR_SEAT_Y });
}

/** Forward direction of a quarter turn: 0 is +z, 1 is +x. */
const FWD: Record<Rot, [number, number]> = { 0: [0, 1], 1: [1, 0], 2: [0, -1], 3: [-1, 0] };

/** A workplace: the piece, its chair, a monitor on a desk; the resident sits facing `rot`. */
function workplace(o: Builder, kind: StudioFurniture["workplace"], x: number, z: number, rot: Rot, cell: CellId) {
  const [fx, fz] = FWD[rot];
  put(o, kind, x, z, rot, cell);
  if (kind === "desk") put(o, "monitor", x + fx * 0.18, z + fz * 0.18, ((rot + 2) % 4) as Rot, cell);
  const cx = x - fx * 0.82;
  const cz = z - fz * 0.82;
  put(o, "chair", cx, cz, rot, cell);
  o.desks.push({ cell, x, z, rot, seat: [cx, cz], approach: [cx - fx * 0.9, cz - fz * 0.9], facing: (rot * Math.PI) / 2 });
}

function studioFurniture(b: Building, level: number): { items: Placement[]; desks: Desk[]; features: Feature[]; seats: Seat[]; spaceScreens: SpaceScreen[] } {
  const f = furnitureOf(b);
  const lift = liftFrame(level);
  const h = halfOf(b);
  const s = h - 10.25; // extra room over the smallest plate
  const o: Builder = { items: [], desks: [], seats: [] };

  // The review corner: the screen wall, a rug, the lounge facing it, two armchairs, a low table.
  const wallX = -(h - WALL_INSET_FROM_EDGE);
  const loungeX = wallX + 5.0;
  put(o, f.rug, wallX + 3.1, 0, 1, "review");
  put(o, f.lounge, loungeX, 0, 3, "review");
  // The talk nook: the two armchairs, face to face across the low table.
  armchair(o, wallX + 3.0, -2.0, 0, "review", 0.35);
  armchair(o, wallX + 3.0, 2.0, 2, "review", Math.PI - 0.35);
  put(o, "coffeeTable", wallX + 3.0, 0, 1, "review");
  for (const sz of [-1, 1]) put(o, "sideTable", loungeX, sz * 1.4, 0, "review");

  // The residents' workplaces: a pod of four, two face to face across their screens, toward the
  // middle so the space wall behind them has room to stand in front of it.
  const podX = 4.6 + s * 0.6;
  for (const dz of [-0.8, 0.8]) {
    workplace(o, f.workplace, podX - 0.45, dz, 1, "studio");
    workplace(o, f.workplace, podX + 0.45, dz, 3, "studio");
  }

  // The shared table toward the front glass, chairs round it, storage either side.
  const tableZ = sharedTableZ(b);
  put(o, f.rug, 0, tableZ, 0, "worktable");
  put(o, f.table, 0, tableZ, 0, "worktable");
  const half = f.table === "meetingTable" ? 0.62 : 0.47;
  for (const dx of f.table === "meetingTable" ? [-0.75, 0.75] : [-0.45, 0.45]) {
    put(o, "chair", dx, tableZ - half - 0.3, 0, "worktable");
    put(o, "chair", dx, tableZ + half + 0.3, 2, "worktable");
  }
  for (const sx of [-1, 1]) put(o, f.storage, sx * 5.4, h - 0.85, 2, "worktable");

  // A pin-up board for the pod, and plants framing the lift.
  put(o, "whiteboard", podX, 3.3, 2, "studio");
  for (const sx of [-1, 1]) put(o, f.plant, sx * 3.3, lift.core.z1 + 0.5, 0, "common");

  // Plants in the four corners, clear of the Core.
  const c = 7.0 + s * 0.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(o, f.plant, sx * c, sz * c, 0, "common");

  // The middle of the floor, between the lift and the shared table: a layout table to spread
  // prints on, stools round it, on a large rug. Walkways stay open on both sides.
  put(o, "rugLarge", 0, LAYOUT_TABLE_Z, 0, "common");
  put(o, "diningTable", 0, LAYOUT_TABLE_Z, 0, "common");
  for (const dx of [-0.45, 0.45]) {
    put(o, "stool", dx, LAYOUT_TABLE_Z - 0.8, 0, "common");
    put(o, "stool", dx, LAYOUT_TABLE_Z + 0.8, 2, "common");
  }

  // Back left, behind the review corner: a coffee point (counter, fridge, two stools).
  const kx = -(h - 1.25);
  put(o, "kitchenCounter", kx, -4.1, 1, "common");
  put(o, "fridge", kx + 0.1, -5.95, 1, "common");
  for (const z of [-3.5, -4.6]) put(o, "stool", kx + 1.0, z, 3, "common");

  // Back right, past the space wall's end: reference shelves on the side glass, a plant by them.
  const bx = h - 0.85;
  for (const z of [-4.1, -5.4]) put(o, "bookcase", bx, z, 3, "studio");
  put(o, "plant", h - 2.2, -3.9, 0, "studio");

  // Toward the front glass, either side of the shared table: a reading chair and a side table.
  for (const sx of [-1, 1]) {
    const rx = sx * (7.2 + s * 0.4);
    put(o, "loungeChair", rx, 4.8, sx < 0 ? 1 : 3, "common");
    put(o, "sideTable", rx, 5.85, 0, "common");
  }

  // The review wall: a free-standing wall in the department's accent, the screen hung on it.
  const wall = featureWall(wallX, -SCREEN_WALL_HALF, wallX, SCREEN_WALL_HALF, clearHeight(level), "accentLobby");
  const scr = studioScreen(b, level);
  const bezel: Feature = { rect: rect(wallX + REVIEW_WALL_T / 2, -scr.w / 2 - 0.06, wallX + REVIEW_WALL_T / 2 + 0.035, scr.w / 2 + 0.06), y0: scr.y - scr.h / 2 - 0.06, y1: scr.y + scr.h / 2 + 0.06, finish: "display" };
  // The space wall: the review wall's twin on the other side, facing it across the floor (and the
  // pod's back), the same size, its screen as large as the wall screen's spot.
  const spot = studioSpaceScreen(b, level);
  const screenWall = featureWall(-wallX, -SCREEN_WALL_HALF, -wallX, SCREEN_WALL_HALF, clearHeight(level), "accentLobby");
  const hung = hangScreen({ x: -wallX - REVIEW_WALL_T / 2, z: 0 }, [-1, 0], spot.w, spot.h, spot.y);
  // The posters wall (the Media Studio's): in front of the front glass, its screen facing the lift.
  const features: Feature[] = [wall, bezel, screenWall, hung.bezel];
  const poster = studioPosterScreen(b, level);
  if (poster) {
    const wallZ = poster.z + REVIEW_WALL_T / 2 + 0.04;
    features.push(featureWall(-SCREEN_WALL_HALF, wallZ, SCREEN_WALL_HALF, wallZ, clearHeight(level), "accentLobby"));
    features.push({ rect: rect(-poster.w / 2 - 0.06, wallZ - REVIEW_WALL_T / 2 - 0.035, poster.w / 2 + 0.06, wallZ - REVIEW_WALL_T / 2), y0: poster.y - poster.h / 2 - 0.06, y1: poster.y + poster.h / 2 + 0.06, finish: "display" });
  }
  const desks = o.desks.slice(0, STUDIO_DESKS).map((d, i) => ({ ...d, ordinal: i + 1, id: `L${level}-DS${String(i + 1).padStart(2, "0")}` as DeskId }));
  return { items: o.items, desks, features, seats: o.seats, spaceScreens: [{ ...hung.screen, id: spaceScreenId(level, 1) }] };
}

/**
 * Where a studio floor's space screen hangs: on the wall opposite the review wall, facing it (-x),
 * the same size and height as the wall screen's spot (`studioScreen`).
 */
export function studioSpaceScreen(b: Building, level: number): StudioScreenSpot {
  const s = studioScreen(b, level);
  return { ...s, x: -s.x, yaw: -Math.PI / 2 };
}

function lobbyFurniture(b: Building): { items: Placement[]; features: Feature[] } {
  const f = furnitureOf(b);
  const h = halfOf(b);
  const s = h - 10.25;
  const o: Builder = { items: [], desks: [], seats: [] };
  const door = lobbyDoor(b);
  // At the doors: a mat, planters along the walk to the lift.
  put(o, "rugAlt", 0, door.exit.z0 - 0.6, 0, "common");
  for (const sx of [-1, 1]) put(o, "planter", sx * 2.7, h - 3.2, 1, "common");
  // Reception on the left, before the accent wall.
  const rx = -(4.8 + s * 0.5);
  put(o, "receptionDesk", rx, 2.6, 0, "reception");
  put(o, "monitor", rx, 2.43, 2, "reception");
  put(o, "credenza", rx, 0.95, 0, "reception");
  for (const dx of [-0.7, 0.7]) put(o, "guestChair", rx + dx, 4.0, 2, "reception");
  // The lounge on the right.
  const lx = 5.0 + s * 0.5;
  put(o, f.rug, lx, 2.4, 0, "lounge");
  put(o, f.lounge, lx, 0.95, 0, "lounge");
  put(o, "armchair", lx - 1.9, 2.7, 1, "lounge", Math.PI / 2 + 0.3);
  put(o, "armchair", lx + 1.9, 2.7, 3, "lounge", -Math.PI / 2 - 0.3);
  put(o, "coffeeTable", lx, 2.4, 0, "lounge");
  for (const sx of [-1, 1]) put(o, "sideTable", lx + sx * 1.45, 0.95, 0, "lounge");
  // Plants framing the lift, storage by the back glass.
  for (const sx of [-1, 1]) put(o, f.plant, sx * 5.2, -(h - 3.6), 0, "common");
  for (const sx of [-1, 1]) put(o, f.storage, sx * (7.0 + s * 0.5), -2.6, sx < 0 ? 1 : 3, "common");
  const wall = featureWall(rx - 2.6, 0.45, rx + 2.6, 0.45, Math.min(3.4, clearHeight(0)), "accentLobby");
  return { items: o.items, features: [wall] };
}

/** The walk in from the vestibule: the lobby's walkable extension. */
function corridorOf(b: Building): Rect {
  const e = towerEntrance(b.lot);
  if (!e) throw new RangeError(`deptLayout: tower ${b.id} has no entrance`);
  return { ...e.corridor };
}

/** The layout of a department tower's level: 0 is the lobby, 1 and up the studio floors. */
export function deptLayout(b: Building, level: number): FloorLayout {
  if (!Number.isInteger(level) || level < 0) throw new RangeError(`deptLayout: level ${level} is not a whole number from 0 up`);
  const lift = liftFrame(level);
  const height = clearHeight(level);
  const lobby = level === 0;
  const { items, features, desks, seats, spaceScreens } = lobby ? { ...lobbyFurniture(b), desks: [] as Desk[], seats: [] as Seat[], spaceScreens: [] as SpaceScreen[] } : studioFurniture(b, level);
  const h = halfOf(b);
  const zones: FloorLayout["zones"] = lobby
    ? [
        { cell: "reception", type: "open", rect: rect(-(h - 0.5), -1, -1.5, 4.2) },
        { cell: "lounge", type: "lounge", rect: rect(1.5, -0.2, h - 0.5, 4.2) },
        { cell: "common", type: "open", rect: rect(-(h - 0.5), -(h - 0.5), h - 0.5, h - 0.5) },
      ]
    : [
        { cell: "review", type: "lounge", rect: rect(-(h - 0.5), -3.2, -2.0, 3.2) },
        { cell: "studio", type: "deskPod", rect: rect(3.0, -2.5, h - 0.5, 2.5) },
        { cell: "worktable", type: "meeting", rect: rect(-4.0, 3.5, 4.0, h - 0.4) },
        { cell: "common", type: "open", rect: rect(-(h - 0.5), -(h - 0.5), h - 0.5, h - 0.5) },
      ];
  const base: FloorLayout = {
    level,
    seed: 0,
    zones,
    furniture: items,
    desks,
    walkable: {
      blockers: [...coreBlockers(lift, height), ...columnBlockers(b.plates[0], height), ...featureBlockers(features.filter((x) => x.finish !== "display")), ...furnitureBlockers(items)],
      // The lobby reaches out through the doorway to the vestibule's front.
      extensions: lobby ? [corridorOf(b)] : [],
    },
    liftLobby: { ...lift.liftLobby },
    features,
    spaceScreens,
  };
  // The nook's seats, each with a walkable point beside it (where the walk there ends).
  const ok = (x: number, z: number) => isWalkableIn(base, x, z, APPROACH_CLEARANCE);
  const spots: Spot[] = [];
  for (const seat of seats) {
    const approach = approachFor(ok, seat);
    if (approach) spots.push({ ...seat, approach });
  }
  const nooks: TalkNook[] = spots.length === 2 ? [{ cell: "review", seats: [spots[0], spots[1]] }] : [];
  return { ...base, spots, nooks };
}
