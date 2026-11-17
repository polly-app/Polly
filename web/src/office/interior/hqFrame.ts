// The interior's frame: converting between world coordinates and building-local coordinates
// (origin at the tower centre, +z toward the tower's front, see types.ts). The building is the
// current one (building.ts): the HQ unless the player went into a department's tower. Rotation
// matches `toLocal` in explore/walkable.ts and `lotPoint` in world/city.ts.

import { type Lot, LOTS, lotPoint } from "../world/city";
import { currentBuilding } from "./building";

/** The HQ lot: `LOTS[0]`. For the frame of the building the player is in, use `frameLot()`. */
export const HQ = LOTS[0];

/** The lot of the current building: the interior is drawn and walked in its frame. */
export const frameLot = (): Lot => currentBuilding().lot;

/** World (x, z) to building-local (x, z). */
export function worldToLocal(x: number, z: number): [number, number] {
  const lot = frameLot();
  const c = Math.cos(lot.ry);
  const s = Math.sin(lot.ry);
  const dx = x - lot.x;
  const dz = z - lot.z;
  return [c * dx - s * dz, s * dx + c * dz];
}

/** Building-local (x, z) to world (x, z). */
export const localToWorld = (x: number, z: number): [number, number] => lotPoint(frameLot(), x, z);

/** A world yaw (forward is (sin yaw, cos yaw)) as a building-local yaw, and back. */
export const worldYawToLocal = (yaw: number): number => yaw - frameLot().ry;
export const localYawToWorld = (yaw: number): number => yaw + frameLot().ry;

/** The HQ's own frame, whatever building is current (the map draws the HQ). */
export function hqWorldToLocal(x: number, z: number): [number, number] {
  const c = Math.cos(HQ.ry);
  const s = Math.sin(HQ.ry);
  const dx = x - HQ.x;
  const dz = z - HQ.z;
  return [c * dx - s * dz, s * dx + c * dz];
}
