// Walking through a building's front doorway toggles the interior. Pure.

import { type Building, isHq, towerEntrance } from "./building";
import { ENTRANCE } from "./dimensions";

export type Crossing = "enter" | "exit" | null;
type Point = readonly [number, number];

/** A doorway as the interior sees it: the threshold plane, the half width and the height above the lobby floor. */
export type Doorway = { thresholdZ: number; halfWidth: number; height: number };

const HQ_DOORWAY: Doorway = { thresholdZ: ENTRANCE.thresholdZ, halfWidth: ENTRANCE.halfWidth, height: ENTRANCE.height };

/**
 * The front doorway of `b`: the HQ's, or a department tower's (its threshold at the vestibule's
 * front; inside, the lobby's own glass leaves the doorway open full height). Null for a tower with
 * no interior.
 */
export function doorwayOf(b: Building): Doorway | null {
  if (isHq(b)) return HQ_DOORWAY;
  const e = towerEntrance(b.lot);
  return e ? { thresholdZ: e.thresholdZ, halfWidth: e.door.halfWidth, height: Infinity } : null;
}

/**
 * Whether the step from `prev` to `cur` (building-local [x, z]) crosses the threshold plane
 * through the doorway (|x| < halfWidth at the crossing). The HQ's plane is z = 19.0, |x| < 2.0.
 *
 * The plane belongs to the inside, so every crossing flips the side and a walk through the
 * doorway alternates enter, exit, enter, ...:
 *  - "enter": not active, and the step goes from outside (z > plane) to inside (z <= plane).
 *  - "exit": active on level 0, and the step goes from inside (z <= plane) to outside (z > plane).
 */
export function entranceCrossing(prev: Point, cur: Point, active: boolean, level: number, door: Doorway = HQ_DOORWAY): Crossing {
  const plane = door.thresholdZ;
  const wasOutside = prev[1] > plane;
  const isOutside = cur[1] > plane;
  if (wasOutside === isOutside) return null;
  // Where the segment meets the plane.
  const t = (plane - prev[1]) / (cur[1] - prev[1]);
  const x = prev[0] + t * (cur[0] - prev[0]);
  if (Math.abs(x) >= door.halfWidth) return null;
  if (!active && wasOutside) return "enter";
  if (active && level === 0 && !wasOutside) return "exit";
  return null;
}
