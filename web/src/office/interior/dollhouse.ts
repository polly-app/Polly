// The Dollhouse: the world view while the player is inside the HQ. The camera orbits the current
// floor from above; the tower above that floor's ceiling is clipped away (cutPlane.ts) and the
// floor's own ceiling is hidden, so the whole floor and everyone on it is in view.
//
// These are the camera's numbers and where it looks. No React.

import { Vector3 } from "three";
import { floorY } from "./dimensions";
import { frameLot } from "./hqFrame";

const deg = (d: number) => (d * Math.PI) / 180;

export const DOLLHOUSE = {
  /** Where the fly-out lands: distance from the floor centre and pitch above the horizon. */
  dist: 44,
  pitch: deg(54),
  /** Orbit limits while in the Dollhouse. */
  minDistance: 12,
  maxDistance: 85,
  minPolarAngle: deg(8),
  maxPolarAngle: deg(72),
  /** How far the orbit target may drift from the floor centre (it cannot be panned). */
  targetRadius: 4,
} as const;

/** The point the Dollhouse camera looks at: the middle of the floor, a little above it. */
export function dollhouseCenter(level: number, out = new Vector3()): Vector3 {
  const lot = frameLot();
  return out.set(lot.x, floorY(level, lot.baseY) + 0.8, lot.z);
}
