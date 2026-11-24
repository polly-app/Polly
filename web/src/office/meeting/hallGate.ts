// The hall's doorways as walls, for someone not invited while a meeting runs (requirement 2.4).
// Three short segments across the openings (seatPlaces.ts `HALL_DOORWAYS`), in world coordinates,
// added to the interior's movement obstacles only while the gate is up. The director raises it at
// 5 Hz; only from outside the hall, so nobody is shut in.

import { extraObstacles } from "../explore/interiorObstacles";
import type { Obstacle } from "../explore/slide";
import { HQ } from "../interior/hqFrame";
import { lotPoint } from "../world/city";
import { HALL_DOORWAYS } from "./seatPlaces";

let up = false;
let segments: Obstacle[] | null = null;

function gateSegments(): Obstacle[] {
  segments ??= HALL_DOORWAYS.map(([ax, az, bx, bz]) => {
    const [wax, waz] = lotPoint(HQ, ax, az);
    const [wbx, wbz] = lotPoint(HQ, bx, bz);
    return { kind: "segment", ax: wax, az: waz, bx: wbx, bz: wbz };
  });
  return segments;
}

/** Raises or lowers the gate. Idempotent. */
export function setHallGate(on: boolean): void {
  if (on === up) return;
  up = on;
  const mine = gateSegments();
  for (const seg of mine) {
    const i = extraObstacles.indexOf(seg);
    if (i >= 0) extraObstacles.splice(i, 1);
  }
  if (on) extraObstacles.push(...mine);
}

export const hallGateUp = (): boolean => up;
