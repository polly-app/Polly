// Walking through the HQ front door toggles the interior. Pure.

import { ENTRANCE } from "./dimensions";

export type Crossing = "enter" | "exit" | null;
type Point = readonly [number, number];

/**
 * Whether the step from `prev` to `cur` (HQ-local [x, z]) crosses the threshold plane
 * z = 19.0 through the doorway (|x| < 2.0 at the crossing).
 *
 * The plane belongs to the inside, so every crossing flips the side and a walk through the
 * doorway alternates enter, exit, enter, ...:
 *  - "enter": not active, and the step goes from outside (z > 19) to inside (z <= 19).
 *  - "exit": active on level 0, and the step goes from inside (z <= 19) to outside (z > 19).
 */
export function entranceCrossing(prev: Point, cur: Point, active: boolean, level: number): Crossing {
  const plane = ENTRANCE.thresholdZ;
  const wasOutside = prev[1] > plane;
  const isOutside = cur[1] > plane;
  if (wasOutside === isOutside) return null;
  // Where the segment meets the plane.
  const t = (plane - prev[1]) / (cur[1] - prev[1]);
  const x = prev[0] + t * (cur[0] - prev[0]);
  if (Math.abs(x) >= ENTRANCE.halfWidth) return null;
  if (!active && wasOutside) return "enter";
  if (active && level === 0 && !wasOutside) return "exit";
  return null;
}
