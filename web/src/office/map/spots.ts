// The spots on the island the map can take the player to without a building: where the office
// starts (the spawn), the plaza, just outside the HQ's front doors, and the parked scooter. Each
// is a pose in world metres; the map draws a pin where the player lands.

import { findSpawn, insideTowerFootprint, isWalkable, plazaPlace, type Spawn } from "../explore/walkable";
import { mine } from "../explore/ride/scooterState";
import { LOTS, lotPoint } from "../world/city";
import { landNear, yawToward } from "./landingSpot";

/** Where the office starts: a few metres out from the HQ's doors, the city ahead. */
export const spawnSpot = (): Spawn => findSpawn();

export const plazaSpot = (): Spawn => plazaPlace();

/** Just outside the HQ's front doors, facing them: one walk from the lobby. */
export function hqEntranceSpot(): Spawn {
  const hq = LOTS[0];
  for (let d = hq.d / 2 + 5; d <= hq.d / 2 + 10; d += 0.5) {
    const [x, z] = lotPoint(hq, 0, d);
    if (isWalkable(x, z) && !insideTowerFootprint(x, z, 0.4)) return { x, z, yaw: Math.atan2(hq.x - x, hq.z - z) };
  }
  const s = findSpawn();
  return { ...s, yaw: Math.atan2(hq.x - s.x, hq.z - s.z) };
}

/** A free spot beside the player's parked scooter, facing it; null when there is none. */
export function scooterSpot(): Spawn | null {
  if (!mine.active) return null;
  const { x, z } = mine.pose;
  const free = (px: number, pz: number) => isWalkable(px, pz) && !insideTowerFootprint(px, pz, 0.3);
  const near = landNear({ x, z, yaw: 0 }, { free, open: free }, { rings: [1.4, 2, 2.8], agentRadius: 0.6 });
  if (near) return near;
  return free(x + 1.5, z) ? { x: x + 1.5, z, yaw: yawToward(x + 1.5, z, x, z) } : null;
}
