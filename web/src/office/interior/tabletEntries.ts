// The floors the tablet lists, highest first: the CEO office (27), the Amenity floor (26) when it
// is listed, the office floors `top .. 1` and the lobby (0). Pure: no React, Three.js or DOM.

import { amenityListed } from "./amenity";
import { MAX_LEVEL } from "./dimensions";
import { AMENITY_LEVEL, CEO_LEVEL } from "./specialFloors";

export type TabletEntry = {
  level: number;
  label: string;
  /** The Floor_Key as shown on the button: "P" (27), "F" (26), the digit for levels 0 to 9, else null. */
  key: string | null;
  /** The New badge. Never set on the special floors. */
  isNew: boolean;
  current: boolean;
  /** The accessible name, for example "Floor 3, Research, current floor" or "CEO Office, key P". */
  name: string;
};

const isOfficeLevel = (level: number) => Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL;

/**
 * The levels of the list, highest first. The Amenity floor is listed while the setting is on, or
 * while the player is on it (so the player can always see where they are). The list always
 * reaches `current` when it is an office floor, even if `top` is below it.
 */
export function entryLevels(top: number, amenitySetting: boolean, current: number): number[] {
  const topLevel = Number.isInteger(top) ? Math.min(Math.max(top, 0), MAX_LEVEL) : 0;
  const highest = Math.max(topLevel, isOfficeLevel(current) ? current : 0);
  const levels: number[] = [CEO_LEVEL];
  if (amenityListed(amenitySetting, current)) levels.push(AMENITY_LEVEL);
  for (let l = highest; l >= 0; l--) levels.push(l);
  return levels;
}

function keyOf(level: number): string | null {
  if (level === CEO_LEVEL) return "P";
  if (level === AMENITY_LEVEL) return "F";
  return level >= 0 && level <= 9 ? String(level) : null;
}

/** The tablet entries, highest first. `newFloors` is the set of levels with a New badge. */
export function tabletEntries(
  top: number,
  newFloors: readonly number[],
  current: number,
  labelOf: (level: number) => string,
  amenitySetting: boolean,
  /** The levels to list, highest first, when they are not the HQ's (a department's tower). */
  levels?: readonly number[],
): TabletEntry[] {
  const badges = new Set(newFloors);
  return (levels ?? entryLevels(top, amenitySetting, current)).map((level) => {
    const label = labelOf(level);
    const key = keyOf(level);
    const isNew = !levels && isOfficeLevel(level) && badges.has(level);
    const isCurrent = level === current;
    const special = level === CEO_LEVEL || level === AMENITY_LEVEL;
    const name = `${special ? label : `Floor ${level}, ${label}`}${special ? `, key ${key}` : ""}${isNew ? ", new" : ""}${isCurrent ? ", current floor" : ""}`;
    return { level, label, key, isNew, current: isCurrent, name };
  });
}
