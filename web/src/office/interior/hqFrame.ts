// The HQ's frame: converting between world coordinates and HQ-local coordinates (origin at the
// tower centre, +z toward the plaza, see types.ts). Rotation matches `toLocal` in
// explore/walkable.ts and `lotPoint` in world/city.ts.

import { LOTS, lotPoint } from "../world/city";

/** The HQ lot: `LOTS[0]`. */
export const HQ = LOTS[0];

/** World (x, z) to HQ-local (x, z). */
export function worldToLocal(x: number, z: number): [number, number] {
  const c = Math.cos(HQ.ry);
  const s = Math.sin(HQ.ry);
  const dx = x - HQ.x;
  const dz = z - HQ.z;
  return [c * dx - s * dz, s * dx + c * dz];
}

/** HQ-local (x, z) to world (x, z). */
export const localToWorld = (x: number, z: number): [number, number] => lotPoint(HQ, x, z);

/** A world yaw (forward is (sin yaw, cos yaw)) as an HQ-local yaw, and back. */
export const worldYawToLocal = (yaw: number): number => yaw - HQ.ry;
export const localYawToWorld = (yaw: number): number => yaw + HQ.ry;
