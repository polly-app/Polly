// The three plate shells of the HQ and its three special floors: the CEO office (level 27,
// Plate_2) in its top tier, and the Game Room (level 26) and the Meeting floor (level 28) on
// Plate_0, the widest, each drawn in an office storey the way virtual floors are. Also the per-level row lookup
// that `floorY` and `ceilingY` use (in the current building, see building.ts). Pure.

import { currentBuilding, floorNumber, isHq, type Plate, PLATES } from "./building";
import { HQ_STOREYS, isOfficeLevel, MEETING, officeOrdinal, storeyOf } from "./officeLevels";
import type { Rect } from "./types";

export const AMENITY_LEVEL = 26;
export const CEO_LEVEL = 27;
/** The Meeting floor: a named floor on the office plate, drawn in storey 1. */
export const MEETING_LEVEL = MEETING;
/** The storey the Game Room is drawn in: the top storey of the office plate (Plate_0, 34 m across). */
const GAME_ROOM_STOREY = HQ_STOREYS;
export type SpecialLevel = typeof AMENITY_LEVEL | typeof CEO_LEVEL | typeof MEETING_LEVEL;
export const isSpecialLevel = (l: number): l is SpecialLevel => l === AMENITY_LEVEL || l === CEO_LEVEL || l === MEETING_LEVEL;
/** The storey the Meeting floor is drawn in (it was the first virtual office floor's). */
const MEETING_STOREY = 1;

export type { Plate } from "./building";
export { PLATES };

/** The lobby, an office level (1 and up, without end) or one of the three named floors. */
const isLevel = (level: number): boolean => level === 0 || isOfficeLevel(level) || isSpecialLevel(level);

/**
 * The plate shell of a level: Plate_0 for the lobby, every office level and the Meeting floor (28),
 * the Game Room (26), Plate_2 for 27. In a department's tower (see building.ts), its one compact plate for every level.
 */
export function plateFor(level: number): Plate {
  const b = currentBuilding();
  if (!isHq(b)) {
    if (!Number.isInteger(level) || level < 0) throw new RangeError(`plateFor: level ${level} is not a level of the tower`);
    return b.plates[0];
  }
  if (!isLevel(level)) throw new RangeError(`plateFor: level ${level} is not a level of the HQ`);
  return level === CEO_LEVEL ? PLATES[2] : PLATES[0];
}

/**
 * The facade grid row (counted from the top of the lobby band) whose slab is the floor of a
 * level. Office levels are drawn in storeys 1 to 25, rows 0 to 24: levels 1 to 25 in their own,
 * the ones past the named floors round again (officeLevels.ts). Level 27 is a label on row 38,
 * the lowest row that starts at or above Plate_2's lower tier boundary. Level 26, the Game Room,
 * is drawn in storey 25 (row 24), the office plate's top storey, and level 28, the Meeting floor,
 * in storey 1 (row 0). A tower's floors go round its own storeys
 * the same way.
 */
export function slabRow(level: number): number {
  const b = currentBuilding();
  if (!isHq(b)) {
    if (!Number.isInteger(level) || level < 1) throw new RangeError(`slabRow: level ${level} is not a floor of the tower`);
    return storeyOf(level, b.maxLevel) - 1;
  }
  if (!isLevel(level) || level < 1) throw new RangeError(`slabRow: level ${level} is not a floor of the HQ`);
  if (level === MEETING_LEVEL) return MEETING_STOREY - 1;
  if (level === AMENITY_LEVEL) return GAME_ROOM_STOREY - 1;
  return level === CEO_LEVEL ? 38 : storeyOf(officeOrdinal(level), HQ_STOREYS) - 1;
}

/** Height above `baseY` where the facade row of a level starts. */
export const rowStart = (level: number): number => {
  const g = currentBuilding().grid;
  return g.lobbyH + slabRow(level) * g.floorH;
};

/**
 * Where a level is in the current building, bottom to top: the lobby, the office floors in order
 * (in the HQ, levels past 28 come after 25), then the HQ's named floors: the Meeting floor, the
 * Amenity floor and the CEO office at its crown. For ordering lists and lift rides; never a height.
 */
export function levelRank(level: number): number {
  if (!isHq(currentBuilding())) return level;
  if (level === MEETING_LEVEL) return 1e6 - 1;
  if (level === AMENITY_LEVEL) return 1e6;
  if (level === CEO_LEVEL) return 1e6 + 1;
  return level <= 0 ? 0 : officeOrdinal(level);
}

/** The word the tablet shows for a special floor, else null. */
export function specialLabel(level: number): string | null {
  return level === AMENITY_LEVEL ? "Game Room" : level === CEO_LEVEL ? "CEO Office" : level === MEETING_LEVEL ? "Meeting floor" : null;
}

/**
 * What a lift display, a floor badge or a place line shows for a level. The CEO office, the
 * Game Room and the Meeting floor are not numbered floors (they are there on demand, not
 * stacked in order), so they show a short name instead of 27, 26 and 28: "CEO", "Games" and
 * "Meeting". Only for the HQ.
 */
export function levelMark(level: number): string {
  if (isHq(currentBuilding())) {
    if (level === CEO_LEVEL) return "CEO";
    if (level === AMENITY_LEVEL) return "Games";
    if (level === MEETING_LEVEL) return "Meeting";
  }
  return level === 0 ? "L" : String(floorNumber(level));
}

/** The mark in a small floor badge (a round button, a map row): "L", "3", "CEO", "GR", "MT". */
export function levelBadge(level: number): string {
  if (isHq(currentBuilding()) && level === AMENITY_LEVEL) return "GR";
  if (isHq(currentBuilding()) && level === MEETING_LEVEL) return "MT";
  return levelMark(level);
}

/** "Floor 3", "the CEO Office", "the Game Room": a place in words. */
export function levelPlace(level: number): string {
  if (isHq(currentBuilding())) {
    if (level === CEO_LEVEL) return "CEO Office";
    if (level === AMENITY_LEVEL) return "Game Room";
    if (level === MEETING_LEVEL) return "Meeting floor";
  }
  return level === 0 ? "Lobby" : `Floor ${floorNumber(level)}`;
}

/** The Floor_Key of each special level, matched by `KeyboardEvent.code`. */
export const SPECIAL_KEY: Record<SpecialLevel, "KeyF" | "KeyP" | "KeyM"> = { 26: "KeyF", 27: "KeyP", 28: "KeyM" };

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
