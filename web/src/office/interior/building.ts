// The building the interior is in. The HQ is the default and is built from the same constants as
// before this file existed, so everything keyed to it behaves as it did. A department's tower is
// the other kind: one compact plate for all its levels (derived from the tower's lot), its lobby
// in its facade's glazed band (replayed from the tower's seed, seen from outside through the
// doorway), studio storeys over it of their own height (`STUDIO_STOREY`: nothing outside lines up
// with them, as the facade glass is one-sided and the tower has its own curtain glass), a few
// floors capped by its first tier, and its own look over the theme. Both are walked into through a
// doorway: the HQ's is cut in its meshes, a tower's is opened through its vestibule while its
// lobby shows (`towerEntrance`).
//
// Exactly one building is current; the interior, its frame, its caches and the per-frame code all
// read `currentBuilding()`. It changes only through `interiorStore.setBuilding`, which also clears
// the floors' ready state. Pure: imports only the island data and the facade grids.

import { type Lot, LOTS } from "../world/city";
import { HQ_GRID } from "../world/hqGrid";
import { VESTIBULE } from "../world/vestibule";
import { type FacadeGrid, towerGrid } from "../world/towerGrid";

export type Plate = {
  /**
   * Unique over every building: the cache key of everything built for this plate (the lift frame,
   * the shell, the daylight shade). The HQ's plates are "0", "1" and "2", as their index was.
   */
  id: string;
  index: 0 | 1 | 2;
  /** Half width of the square the octagon is cut from, at the glass line. */
  half: number;
  /** Glass-line limit on |x| + |z|. Always `2 * half - chamfer`. */
  diag: number;
  chamfer: number;
  /** Distance from the building's axis to the farthest vertex: `hypot(half, half - chamfer)`. */
  radius: number;
  /** Height range above `baseY` that the tier covers, in metres. */
  y0: number;
  y1: number;
};

export const makePlate = (id: string, index: 0 | 1 | 2, half: number, diag: number, chamfer: number, y0: number, y1: number): Plate => ({
  id,
  index,
  half,
  diag,
  chamfer,
  radius: Math.hypot(half, half - chamfer),
  y0,
  y1,
});

/** The HQ's plates: Plate_0 is the lowest tier (34 m), Plate_1 the middle (27.2 m), Plate_2 the top (20.4 m). */
export const PLATES: readonly [Plate, Plate, Plate] = [
  makePlate("0", 0, 17, 27, 7, 0, 110.2),
  makePlate("1", 1, 13.6, 21.7, 5.5, 110.2, 159.6),
  makePlate("2", 2, 10.2, 16.4, 4.0, 159.6, 190),
];

/**
 * A department's look inside its tower, from the kind's config (`look.interior`): surface colours
 * over the theme's palette (role name to hex, per theme), its furniture choices and its wall screens.
 * `key` names the look in every palette, material and kit cache.
 */
export type InteriorLook = {
  key: string;
  /** Role colours over the default theme's palette. */
  palette: Readonly<Record<string, string>>;
  /** Role colours over the Halloween palette (fewer: the theme keeps its mood). */
  halloween: Readonly<Record<string, string>>;
  furniture: StudioFurniture;
  /**
   * The studio floors' screens: the Media Studio's ("media", the default: Video on the review wall,
   * Posters on a wall of its own facing the lift) or the UI Studio's one Designs screen ("designs").
   */
  wall?: "media" | "designs";
};

/** The pieces a department's studio floor and lobby are furnished with (FurnitureType names). */
export type StudioFurniture = {
  /** Where each resident works: "desk" (a desk with a monitor) or "diningTable" (a work table). */
  workplace: "desk" | "diningTable";
  /** The review corner's seats in front of the wall screen. */
  lounge: "sofa" | "leatherSofa";
  /** The shared table at the front. */
  table: "meetingTable" | "diningTable";
  /** Plants in the corners. */
  plant: "tallPlant" | "planter" | "plant";
  rug: "rug" | "rugAlt" | "rugLarge";
  /** Against the walls. */
  storage: "shelf" | "bookcase" | "credenza";
};

export type Building = {
  /** "hq", or `plotId:deptId` for a department's tower (a new department in the same tower is a new building). */
  id: string;
  lot: Lot;
  /** The plates bottom to top. A department tower has one, for every level. */
  plates: readonly Plate[];
  grid: FacadeGrid;
  /**
   * The storeys above the lobby: 25 office storeys in the HQ (with its two named floors over them),
   * 1 to 4 in a tower. Floors past them are drawn in one of these storeys (see officeLevels.ts).
   */
  maxLevel: number;
  /** The department's look over the theme, or null (the theme's own palette). */
  look: InteriorLook | null;
  /** Whether it has the HQ's special floors (the Amenity floor and the CEO office). */
  special: boolean;
  /** The department inside, if any. */
  deptId: string | null;
  /** What the tablet and the sign call it. */
  name: string;
  /** Height of the lobby floor above the base (the HQ's skin; a tower's floor sits over its granite base course). */
  lobbyLift: number;
};

export const HQ_BUILDING_ID = "hq";

export const HQ_BUILDING: Building = {
  id: HQ_BUILDING_ID,
  lot: LOTS[0],
  plates: PLATES,
  grid: HQ_GRID,
  maxLevel: 25,
  look: null,
  special: true,
  deptId: null,
  name: "Polly HQ",
  lobbyLift: 0.02,
};

// --- Department towers ----------------------------------------------------------------------

/** The glass line of a compact plate stays this far inside the tower's facade. */
const FACADE_MARGIN = 0.3;
/** The smallest plate the compact layouts are drawn for: the HQ's CEO floor plate. */
export const MIN_COMPACT_HALF = PLATES[2].half;
/** And the largest: wider towers get the same plate, with more room around it. */
export const MAX_COMPACT_HALF = 12;
/** Floors above the lobby, at most. */
export const DEPT_FLOOR_CAP = 4;
/** The tower's granite base course is 0.55 m tall and capped: the lobby floor sits just over it. */
export const TOWER_LOBBY_LIFT = 0.57;

/**
 * A studio floor's storey: floor to floor and the slab, in metres. The tower's facade rows (3.7 to
 * 4.2 m, with a spandrel up to 1.5 m deep) left some studios 2.5 m under the ceiling; a studio
 * storey gives every one 4.6 m, a loft's height, whatever tower it is in.
 */
export const STUDIO_STOREY = { floorH: 5.1, slab: 0.5 } as const;

/** The interior grid of a tower: the facade's lobby band, then studio storeys (`STUDIO_STOREY`). */
export function studioGrid(lot: Lot): FacadeGrid {
  const { lobbyH } = towerGrid(lot);
  return { lobbyH, floorH: STUDIO_STOREY.floorH, spandrel: STUDIO_STOREY.slab / STUDIO_STOREY.floorH, slab: STUDIO_STOREY.slab };
}

/** The chamfer of a tower's lowest tier (`tiersFor` in Buildings.tsx), or 0 for a rectangle. */
const towerChamfer = (lot: Lot): number => (lot.style === "chamfer" ? Math.min(lot.w, lot.d) * 0.22 : 0);

/**
 * The compact plate of a tower: an octagon as wide as the tower's narrow side allows (between the
 * CEO floor's plate and `MAX_COMPACT_HALF`), cut to clear a chamfered tower's corners. Null when
 * the tower cannot take one: round and terraced towers (a round shaft, or a front far from the
 * plate), and any tower narrower than the smallest plate.
 */
export function compactPlate(id: string, lot: Lot): Plate | null {
  if (lot.style !== "chamfer" && lot.style !== "setback") return null;
  const half = Math.min(Math.min(lot.w, lot.d) / 2 - FACADE_MARGIN, MAX_COMPACT_HALF);
  if (half < MIN_COMPACT_HALF) return null;
  // |x| + |z| of the tower's chamfer line, less the margin measured square to it.
  const towerDiag = lot.w / 2 + lot.d / 2 - towerChamfer(lot) - FACADE_MARGIN * Math.SQRT2;
  const chamfer = Math.max(Math.round(half * 0.39 * 10) / 10, Math.ceil((2 * half - towerDiag) * 10) / 10);
  const grid = towerGrid(lot);
  return makePlate(id, 2, half, 2 * half - chamfer, chamfer, 0, grid.firstTierTop);
}

/** Studio storeys above the lobby that fit under the tower's first tier, capped at `DEPT_FLOOR_CAP`. */
export function towerFloors(lot: Lot): number {
  const top = towerGrid(lot).firstTierTop;
  const g = studioGrid(lot);
  return Math.max(0, Math.min(DEPT_FLOOR_CAP, Math.floor((top - g.lobbyH) / g.floorH)));
}

/** Whether a department moving into this tower can be walked into. */
export const towerHasInterior = (lot: Lot): boolean => compactPlate("check", lot) !== null && towerFloors(lot) >= 1;

/** The building of a department in the tower `plotId` (whose lot is `lot`), or null if it has no interior. */
export function departmentBuilding(plotId: string, lot: Lot, dept: { id: string; name: string }, look: InteriorLook | null): Building | null {
  const plate = compactPlate(plotId, lot);
  const floors = towerFloors(lot);
  if (!plate || floors < 1) return null;
  return {
    id: `${plotId}:${dept.id}`,
    lot,
    plates: [plate],
    grid: studioGrid(lot),
    maxLevel: floors,
    look,
    special: false,
    deptId: dept.id,
    name: dept.name,
    lobbyLift: TOWER_LOBBY_LIFT,
  };
}

// --- A tower's entrance ----------------------------------------------------------------------

/**
 * How a department's tower is walked into, in building-local metres (+z the front). The tower's
 * own meshes are not changed: while its lobby shows, the glass of its front (`window`, the width of
 * the plate's front face, so only the lobby is seen through it, never the gap round the plate)
 * turns see-through and a doorway opens through the vestibule and the facade (`door`), as the HQ's
 * glass does (world/glass.ts); rays pass through the open doorway (world/colliders.ts).
 *
 * The lobby floor sits on the granite base course, 0.57 m up: three steps inside the vestibule
 * lead up to it (`steps`), and the floor's height follows them (`entranceDrop`). Crossing
 * `thresholdZ` through the doorway toggles the interior, as at the HQ.
 */
export type TowerEntrance = {
  /** The facade's front face. */
  facadeZ: number;
  /** Half width of the see-through front glass: the compact plate's front face. */
  window: number;
  /** The see-through glass and the doorway start here (the vestibule's back wall, inside the facade). */
  windowZ0: number;
  /** The doorway through the vestibule and the facade: half width, depth, height; lower under the transom. */
  door: { halfWidth: number; z0: number; z1: number; height: number; frontZ: number; frontHeight: number };
  thresholdZ: number;
  /** The walk from the vestibule's front into the lobby: the lobby's walkable extension. */
  corridor: { x0: number; z0: number; x1: number; z1: number };
  /** The steps up to the lobby floor: full height at `top`, the paving at `bottom`, `halfWidth` wide. */
  steps: { top: number; bottom: number; halfWidth: number; count: number };
  /** The compact plate's front face (the lobby's own glass). */
  plateFront: number;
};

/** Half width of a tower's doorway: the lobby's own glass leaves the same gap (FloorShell). */
export const TOWER_DOOR_HALF = 1.3;

const entrances = new Map<Lot, TowerEntrance | null>();

/** A department tower's entrance, or null when the tower has no interior. Cached per lot (read every frame). */
export function towerEntrance(lot: Lot): TowerEntrance | null {
  let e = entrances.get(lot);
  if (e === undefined) entrances.set(lot, (e = makeEntrance(lot)));
  return e;
}

function makeEntrance(lot: Lot): TowerEntrance | null {
  const plate = compactPlate("entrance", lot);
  if (!plate || towerFloors(lot) < 1) return null;
  const facadeZ = lot.d / 2;
  const front = facadeZ + VESTIBULE.front;
  return {
    facadeZ,
    window: plate.half - plate.chamfer,
    windowZ0: facadeZ + VESTIBULE.back - 0.1,
    door: { halfWidth: TOWER_DOOR_HALF, z0: facadeZ + VESTIBULE.back - 0.1, z1: front + 0.1, height: VESTIBULE.height, frontZ: facadeZ + 1.0, frontHeight: VESTIBULE.transom - 0.01 },
    thresholdZ: front - 0.3,
    corridor: { x0: -TOWER_DOOR_HALF, z0: plate.half - 1, x1: TOWER_DOOR_HALF, z1: front + 1.0 },
    steps: { top: facadeZ + 0.5, bottom: facadeZ + 1.3, halfWidth: 1.6, count: 3 },
    plateFront: plate.half,
  };
}

/**
 * How far below the lobby floor the ground is at building-local depth `z`: 0 on the floor, the
 * full lift on the paving in front of the steps, a ramp along their noses between. 0 in the HQ.
 */
export function entranceDrop(b: Building, z: number): number {
  if (isHq(b)) return 0;
  const e = towerEntrance(b.lot);
  if (!e) return 0;
  const t = Math.min(1, Math.max(0, (z - e.steps.top) / (e.steps.bottom - e.steps.top)));
  return b.lobbyLift * t;
}

// --- Walk-in towers --------------------------------------------------------------------------

let walkIn: readonly Building[] = [];

/** The department towers that can be walked into now (ready, with an interior). Set by the department layer. */
export const walkInTowers = (): readonly Building[] => walkIn;
export function setWalkInTowers(list: readonly Building[]): void {
  walkIn = list;
}

// --- The current building -------------------------------------------------------------------

let current: Building = HQ_BUILDING;

/** The building the interior is in (the HQ unless the player went into a department's tower). */
export const currentBuilding = (): Building => current;

/** True for the HQ (the default). */
export const isHq = (b: Building = current): boolean => b.id === HQ_BUILDING_ID;

/** Only `interiorStore.setBuilding` calls this: it also clears what was ready in the old building. */
export function setCurrentBuilding(b: Building): void {
  current = b;
}

/** A prefix for cache keys: empty for the HQ (its keys are what they always were), else the building's id. */
export const buildingKey = (b: Building = current): string => (isHq(b) ? "" : `${b.id}|`);

/** The look part of a cache key: the theme for the HQ, `theme|look` for a department's look. */
export const lookKey = <T extends string>(theme: T, b: Building = current): T | `${T}|${string}` => (b.look ? `${theme}|${b.look.key}` : theme);

/**
 * Runs `fn` with the HQ as the building, whatever is current: for the code that is always about
 * the HQ (who sits at which HQ desk, the map's floors), so it never reads a tower's floors.
 */
export function inHq<T>(fn: () => T): T {
  return inBuilding(HQ_BUILDING, fn);
}

/** Runs `fn` with `b` as the building, whatever is current: the map drawing a studio tower's floor. */
export function inBuilding<T>(b: Building, fn: () => T): T {
  const prev = current;
  current = b;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

// --- The floors that exist -------------------------------------------------------------------

/**
 * The floors above the lobby that exist in each building now, lowest first: in the HQ the office
 * floors (the desk store sets them), in a tower its residents' floors and the floors of the teams
 * with members there (the department layer sets them). Floors have no top: see officeLevels.ts.
 */
const floorLists = new Map<string, readonly number[]>();

export function setFloorList(buildingId: string, levels: readonly number[]): void {
  floorLists.set(buildingId, [...new Set(levels)].filter((l) => Number.isInteger(l) && l >= 1).sort((a, b) => a - b));
}

/** The floors of `b` above the lobby, lowest first: what was set, else floor 1 of the HQ or every storey of a tower. */
export function floorList(b: Building = current): readonly number[] {
  const set = floorLists.get(b.id);
  if (set && set.length > 0) return set;
  return isHq(b) ? [1] : Array.from({ length: b.maxLevel }, (_, i) => i + 1);
}

/**
 * The number a floor shows (the lift's counter and buttons, the directory): its place among the
 * floors that exist, counted from 1, so the numbers have no gaps however the levels are spread.
 */
export function floorNumber(level: number, b: Building = current): number {
  const list = floorList(b);
  const i = list.indexOf(level);
  if (i >= 0) return i + 1;
  // A floor that is not listed (yet): after the listed ones below it.
  return list.filter((l) => l < level).length + 1;
}

/**
 * Whether `level` can be a floor at all: the lobby (0) and any level above it. In the HQ that
 * takes in the two named floors (26 and 27) and office levels without end; in a tower, studio
 * and team floors without end. Floors have no top (officeLevels.ts).
 */
export const hasLevel = (level: number): boolean => Number.isInteger(level) && level >= 0;
