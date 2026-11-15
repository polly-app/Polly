// The three plate shells of the HQ and the two special floors in its upper tiers: the Amenity
// floor (level 26, Plate_1) and the CEO office (level 27, Plate_2). Also the per-level row lookup
// that `floorY` and `ceilingY` use. Pure: imports only the facade grid, so Node can load it.

import { HQ_GRID } from "../world/hqGrid";
import type { Rect } from "./types";

export const AMENITY_LEVEL = 26;
export const CEO_LEVEL = 27;
export type SpecialLevel = typeof AMENITY_LEVEL | typeof CEO_LEVEL;
export const isSpecialLevel = (l: number): l is SpecialLevel => l === AMENITY_LEVEL || l === CEO_LEVEL;

/** The highest level this module knows. Levels 0 to 25 are the lobby and the office floors. */
const TOP_LEVEL = CEO_LEVEL;

export type Plate = {
  index: 0 | 1 | 2;
  /** Half width of the square the octagon is cut from, at the glass line. */
  half: number;
  /** Glass-line limit on |x| + |z|. Always `2 * half - chamfer`. */
  diag: number;
  chamfer: number;
  /** Distance from the HQ axis to the farthest vertex: `hypot(half, half - chamfer)`. */
  radius: number;
  /** Height range above `baseY` that the tier covers, in metres. */
  y0: number;
  y1: number;
};

const plate = (index: 0 | 1 | 2, half: number, diag: number, chamfer: number, y0: number, y1: number): Plate => ({
  index,
  half,
  diag,
  chamfer,
  radius: Math.hypot(half, half - chamfer),
  y0,
  y1,
});

/** Plate_0 is the lowest tier (34 m), Plate_1 the middle (27.2 m), Plate_2 the top (20.4 m). */
export const PLATES: readonly [Plate, Plate, Plate] = [
  plate(0, 17, 27, 7, 0, 110.2),
  plate(1, 13.6, 21.7, 5.5, 110.2, 159.6),
  plate(2, 10.2, 16.4, 4.0, 159.6, 190),
];

const isLevel = (level: number): boolean => Number.isInteger(level) && level >= 0 && level <= TOP_LEVEL;

/** The plate shell of a level: Plate_0 for 0 to 25, Plate_1 for 26, Plate_2 for 27. */
export function plateFor(level: number): Plate {
  if (!isLevel(level)) throw new RangeError(`plateFor: level ${level} is not an integer in 0..${TOP_LEVEL}`);
  return level === AMENITY_LEVEL ? PLATES[1] : level === CEO_LEVEL ? PLATES[2] : PLATES[0];
}

/**
 * The facade grid row (counted from the top of the lobby band) whose slab is the floor of a
 * level. Levels 1 to 25 are rows `level - 1`. Levels 26 and 27 are labels on rows 26 and 38,
 * the lowest rows that start at or above their plate's lower tier boundary.
 */
export function slabRow(level: number): number {
  if (!isLevel(level) || level < 1) throw new RangeError(`slabRow: level ${level} is not an integer in 1..${TOP_LEVEL}`);
  return level === AMENITY_LEVEL ? 26 : level === CEO_LEVEL ? 38 : level - 1;
}

/** Height above `baseY` where the facade row of a level starts. */
export const rowStart = (level: number): number => HQ_GRID.lobbyH + slabRow(level) * HQ_GRID.floorH;

/** The word the tablet shows for a special floor, else null. */
export function specialLabel(level: number): string | null {
  return level === AMENITY_LEVEL ? "Amenity" : level === CEO_LEVEL ? "CEO Office" : null;
}

/** The Floor_Key of each special level, matched by `KeyboardEvent.code`. */
export const SPECIAL_KEY: Record<SpecialLevel, "KeyF" | "KeyP"> = { 26: "KeyF", 27: "KeyP" };

/** The 3 m aisle in front of the Lift_Lobby that stays clear of furniture on special floors. */
export const LIFT_AISLE: Rect = { x0: -1.5, z0: 4.5, x1: 1.5, z1: 9.5 };

// --- HQ tier check ---------------------------------------------------------------------------

/** What `buildTower` draws for the HQ: the tiers bottom to top and the crown height. */
export type DrawnHq = { tiers: { y0: number; y1: number; width: number }[]; crown: number };

const TIER_TOP = [110.2, 159.6, 190] as const;
const TIER_WIDTH = [34, 27.2, 20.4] as const;
const CROWN_H = 5;
const TOLERANCE = 1e-6;

/**
 * Compares the drawn HQ with the numbers the special floors rely on: the three tier boundaries
 * (the top of each tier), the three widths and the crown height. Returns one message per value
 * that differs by more than 1e-6, each naming the value. An empty list means they all match.
 */
export function checkHqTiers(drawn: DrawnHq): string[] {
  const out: string[] = [];
  const differs = (a: number | undefined, b: number): boolean => a === undefined || !(Math.abs(a - b) <= TOLERANCE);
  if (drawn.tiers.length !== TIER_TOP.length) {
    out.push(`HQ tier count: drawn ${drawn.tiers.length}, expected ${TIER_TOP.length}`);
  }
  for (let i = 0; i < TIER_TOP.length; i++) {
    const tier = drawn.tiers[i];
    if (differs(tier?.y1, TIER_TOP[i])) out.push(`HQ tier ${i} top boundary: drawn ${tier?.y1}, expected ${TIER_TOP[i]}`);
    if (differs(tier?.width, TIER_WIDTH[i])) out.push(`HQ tier ${i} width: drawn ${tier?.width}, expected ${TIER_WIDTH[i]}`);
  }
  if (differs(drawn.crown, CROWN_H)) out.push(`HQ crown height: drawn ${drawn.crown}, expected ${CROWN_H}`);
  return out;
}
