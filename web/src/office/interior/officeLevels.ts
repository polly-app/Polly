// Office floors have no top. A level is a floor's id: in the HQ, office levels go 1 to 25 and then
// 29, 30 and on (26, 27 and 28 are the Amenity floor, the CEO office and the Meeting floor, which
// take no desks); in a studio's tower, 1 and on. A floor exists while someone sits on it, and only
// one floor is shown at a time, so a floor past the tower's own storeys is drawn in one of them:
// level 29 in storey 1, 30 in storey 2, and so on round (the Meeting floor is drawn in storey 1). The lift swaps floors behind closed doors, so nobody sees
// two floors share a storey. Pure: no React, Three.js or DOM imports.

/** The HQ's office storeys under its upper tiers. */
export const HQ_STOREYS = 25;
const AMENITY = 26;
const CEO = 27;
/** The Meeting floor: the last of the three named floors, so office levels resume at 29. */
export const MEETING = 28;
/** How many named floors sit between office level 25 and office level 29. */
const NAMED = 3;

/** An HQ level that holds office desks: 1 and up, except the three named floors. */
export const isOfficeLevel = (level: number): boolean => Number.isInteger(level) && level >= 1 && level !== AMENITY && level !== CEO && level !== MEETING;

/** 1 for the first office level, 26 for level 29: office levels counted without the named floors. */
export const officeOrdinal = (level: number): number => (level > MEETING ? level - NAMED : level);

/** The office level counted `ordinal` from the bottom (the inverse of `officeOrdinal`). */
export const officeLevelAt = (ordinal: number): number => (ordinal > HQ_STOREYS ? ordinal + NAMED : ordinal);

/** The storey (1 to `storeys`) an office level is drawn in: its own up to `storeys`, then round again. */
export function storeyOf(ordinal: number, storeys: number): number {
  if (storeys < 1) return 1;
  return ((ordinal - 1) % storeys) + 1;
}

/** The lowest office level from `from` (1 by default) up that is not in `used`. */
export function lowestFreeOffice(used: ReadonlySet<number>, from = 1): number {
  // A start on a named floor starts at the next office level.
  let start = Math.max(1, Math.ceil(from));
  while (!isOfficeLevel(start)) start += 1;
  let ordinal = officeOrdinal(start);
  while (used.has(officeLevelAt(ordinal))) ordinal += 1;
  return officeLevelAt(ordinal);
}
