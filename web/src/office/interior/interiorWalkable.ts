// Where a body may stand inside the HQ. Pure functions of (x, z, level, seed): the wall octagon
// and the entrance corridor, minus every blocker, with the body's centre kept BODY_RADIUS away
// from each (a round body: corners are rounded, not grown squares). The interior camera ray test
// reads the same layout data.

import { BODY_RADIUS } from "./dimensions";
import { distanceToBlocker } from "./footprint";
import { insideOctagon, rectContains } from "./geom";
import { layoutFor } from "./layouts";
import { centreOf } from "./liftFrame";
import { plateFor } from "./specialFloors";
import type { FloorLayout } from "./types";

/** Walkability of a point against a layout; `radius` is the clearance kept from walls and furniture. */
export function isWalkableIn(layout: FloorLayout, x: number, z: number, radius = BODY_RADIUS): boolean {
  const { blockers, extensions } = layout.walkable;
  if (!insideOctagon(x, z, radius, plateFor(layout.level)) && !extensions.some((r) => rectContains(r, x, z))) return false;
  for (const b of blockers) {
    const r = b.rect;
    // A cheap reject first: most blockers are far away.
    const reach = radius + (b.angle ? Math.max(r.x1 - r.x0, r.z1 - r.z0) : 0);
    if (x < r.x0 - reach || x > r.x1 + reach || z < r.z0 - reach || z > r.z1 + reach) continue;
    if (distanceToBlocker(b, x, z) < radius) return false;
  }
  return true;
}

/** True when (x, z) is walkable on `level` at `seed`. `radius` is the clearance kept from walls. */
export function isInteriorWalkable(x: number, z: number, level: number, seed: number, radius = BODY_RADIUS): boolean {
  return isWalkableIn(layoutFor(level, seed), x, z, radius);
}

const SPIRAL_STEP = 0.25;
const SPIRAL_RADIUS = 10;

/**
 * The walkable point nearest to (x, z), searching outward on a 0.25 m grid up to 10 m, or the
 * centre of the Lift_Lobby when there is none.
 */
export function nearestWalkable(x: number, z: number, level: number, seed: number): [number, number] {
  const layout = layoutFor(level, seed);
  if (isWalkableIn(layout, x, z)) return [x, z];
  const rings = Math.round(SPIRAL_RADIUS / SPIRAL_STEP);
  for (let k = 1; k <= rings; k++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let i = -k; i <= k; i++) {
      for (let j = -k; j <= k; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== k) continue; // the ring only
        const px = x + i * SPIRAL_STEP;
        const pz = z + j * SPIRAL_STEP;
        const d = i * i + j * j;
        if (d < bestD && isWalkableIn(layout, px, pz)) {
          best = [px, pz];
          bestD = d;
        }
      }
    }
    if (best) return best;
  }
  return centreOf(layout.liftLobby);
}
