// The React key of a mounted floor. A floor remounts when its level changes, and on a seed change
// only when its layout depends on the seed (special floors do not). In a department's tower the key
// starts with the building's id (its floors ignore the seed), so two buildings never share a floor;
// the HQ's keys are what they always were. Pure.

import { buildingKey, currentBuilding, isHq } from "./building";
import { isSpecialLevel } from "./specialFloors";

export const floorKey = (level: number, seed: number): string => {
  const b = currentBuilding();
  if (!isHq(b)) return `${buildingKey(b)}${level}`;
  return isSpecialLevel(level) ? `${level}` : `${level}:${seed}`;
};
