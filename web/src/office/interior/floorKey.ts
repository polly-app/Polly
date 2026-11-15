// The React key of a mounted floor. A floor remounts when its level or theme changes, and on a
// seed change only when its layout depends on the seed (special floors do not). Pure.

import { isSpecialLevel } from "./specialFloors";
import type { Theme } from "./themes";

export const floorKey = (level: number, seed: number, theme: Theme): string =>
  isSpecialLevel(level) ? `${level}:${theme}` : `${level}:${seed}:${theme}`;
