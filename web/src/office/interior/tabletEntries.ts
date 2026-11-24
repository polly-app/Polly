// The floors the tablet lists, highest first: the CEO office (27), the Amenity floor (26) when it
// is listed, the Meeting floor (28), the office floors that exist (highest first, past 25 too) and
// the lobby (0). Pure: no React, Three.js or DOM.

import { amenityListed } from "./amenity";
import { currentBuilding, isHq } from "./building";
import { isOfficeLevel, officeOrdinal } from "./officeLevels";
import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL } from "./specialFloors";

export type TabletEntry = {
  level: number;
  label: string;
  /** The Floor_Key as shown on the button: "P" (27), "F" (26), "M" (28), the digit for floors numbered 0 to 9, else null. */
  key: string | null;
  /** The New badge. Never set on the special floors. */
  isNew: boolean;
  current: boolean;
  /** The accessible name, for example "Floor 3, Research, current floor" or "CEO Office, key P". */
  name: string;
};

/**
 * The levels of the list, highest first. `floors` are the office floors that exist (any order).
 * The Amenity floor is listed while the setting is on, or while the player is on it (so the
 * player can always see where they are). The list always holds `current` when it is an office
 * floor, even if nobody sits there.
 */
export function entryLevels(floors: readonly number[], amenitySetting: boolean, current: number): number[] {
  const office = new Set(floors.filter(isOfficeLevel));
  if (isOfficeLevel(current)) office.add(current);
  const levels: number[] = [CEO_LEVEL];
  if (amenityListed(amenitySetting, current)) levels.push(AMENITY_LEVEL);
  levels.push(MEETING_LEVEL);
  levels.push(...[...office].sort((a, b) => officeOrdinal(b) - officeOrdinal(a)));
  levels.push(0);
  return levels;
}

/** The HQ's three named floors; a tower's levels 26 to 28 are ordinary floors. */
const isNamed = (level: number) => isHq(currentBuilding()) && (level === CEO_LEVEL || level === AMENITY_LEVEL || level === MEETING_LEVEL);

/** The number a floor shows: its place among the list's floors above the lobby, counted from 1. */
function numberer(levels: readonly number[]): (level: number) => number {
  const up = levels.filter((l) => l > 0 && !isNamed(l)).sort((a, b) => officeOrdinal(a) - officeOrdinal(b));
  return (level) => (level === 0 ? 0 : up.indexOf(level) + 1);
}

function keyOf(level: number, n: number): string | null {
  if (isNamed(level)) return level === CEO_LEVEL ? "P" : level === MEETING_LEVEL ? "M" : "F";
  return n <= 9 ? String(n) : null;
}

/** The tablet entries, highest first. `newFloors` is the set of levels with a New badge. */
export function tabletEntries(
  floors: readonly number[],
  newFloors: readonly number[],
  current: number,
  labelOf: (level: number) => string,
  amenitySetting: boolean,
  /** The levels to list, highest first, when they are not the HQ's (a department's tower). */
  levels?: readonly number[],
): TabletEntry[] {
  const badges = new Set(newFloors);
  const list = levels ?? entryLevels(floors, amenitySetting, current);
  const numberOf = numberer(list);
  return list.map((level) => {
    const label = labelOf(level);
    const key = keyOf(level, numberOf(level));
    const isNew = !levels && isOfficeLevel(level) && badges.has(level);
    const isCurrent = level === current;
    const special = isNamed(level);
    const name = `${special ? label : `Floor ${numberOf(level)}, ${label}`}${special ? `, key ${key}` : ""}${isNew ? ", new" : ""}${isCurrent ? ", current floor" : ""}`;
    return { level, label, key, isNew, current: isCurrent, name };
  });
}
