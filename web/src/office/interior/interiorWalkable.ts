// Where a body may stand inside the HQ. Pure functions of (x, z, level, seed): the wall octagon
// and the entrance corridor, minus every blocker, all grown by the body margin. The interior
// camera ray test reads the same layout data.

import { BODY_MARGIN } from "./dimensions";
import { growRect, insideOctagon, rectContains } from "./geom";
import { layoutFor } from "./layouts";
import { plateFor } from "./specialFloors";
import type { FloorLayout } from "./types";

/** Walkability of a point against a layout. */
export function isWalkableIn(layout: FloorLayout, x: number, z: number, margin = BODY_MARGIN): boolean {
  const { blockers, extensions } = layout.walkable;
  if (!insideOctagon(x, z, margin, plateFor(layout.level)) && !extensions.some((r) => rectContains(r, x, z))) return false;
  for (const b of blockers) if (rectContains(growRect(b.rect, margin), x, z)) return false;
  return true;
}

/** True when (x, z) is walkable on `level` at `seed`. `margin` is the clearance kept from walls. */
export function isInteriorWalkable(x: number, z: number, level: number, seed: number, margin = BODY_MARGIN): boolean {
  return isWalkableIn(layoutFor(level, seed), x, z, margin);
}

/** Centre of the lift alcove: a safe place to put someone back. */
const FALLBACK: readonly [number, number] = [0, 3.1];
const SPIRAL_STEP = 0.25;
const SPIRAL_RADIUS = 10;

/**
 * The walkable point nearest to (x, z), searching outward on a 0.25 m grid up to 10 m, or the
 * centre of the lift alcove when there is none.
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
  return [FALLBACK[0], FALLBACK[1]];
}
