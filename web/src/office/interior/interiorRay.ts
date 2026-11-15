// Ray casting against the interior, for the follow camera. A pure function of the ray and the
// floor's layout data (the same data as walkability): the wall octagon, the floor and ceiling
// planes, and every blocker as a box from the floor up to its height. Slab tests only.
//
// Coordinates are HQ-local, with y measured up from the floor surface of the level.

import { ENTRANCE, GLASS_DIAG, GLASS_HALF, WALL_INSET } from "./dimensions";
import { insideOctagon } from "./geom";
import { clearHeight } from "./shell";
import type { FloorLayout } from "./types";

const SQRT1_2 = Math.SQRT1_2;
const HALF = GLASS_HALF - WALL_INSET;
const DIAG = (GLASS_DIAG - WALL_INSET * Math.SQRT2) * SQRT1_2; // plane offset for unit normals

/** The octagon's wall planes as [nx, nz, offset] with unit normals pointing outward. */
const WALL_PLANES: readonly (readonly [number, number, number])[] = [
  [1, 0, HALF],
  [-1, 0, HALF],
  [0, 1, HALF],
  [0, -1, HALF],
  [SQRT1_2, SQRT1_2, DIAG],
  [SQRT1_2, -SQRT1_2, DIAG],
  [-SQRT1_2, SQRT1_2, DIAG],
  [-SQRT1_2, -SQRT1_2, DIAG],
];

/** Index of the +z face, the one with the front doorway on the lobby level. */
const FRONT = 2;

/**
 * Distance along a ray (unit direction) to the first wall, plane or blocker, or `maxDist` when
 * nothing is in the way. Never negative, never above `maxDist`.
 */
export function interiorCast(
  layout: FloorLayout,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
): number {
  let best = Math.max(maxDist, 0);
  const height = clearHeight(layout.level);

  // Walls: two-sided, only where the hit lies on the edge itself. The lobby's front face has the
  // doorway: no wall there below the door height.
  for (let i = 0; i < WALL_PLANES.length; i++) {
    const [nx, nz, off] = WALL_PLANES[i];
    const denom = nx * dx + nz * dz;
    if (Math.abs(denom) < 1e-9) continue;
    const t = (off - (nx * ox + nz * oz)) / denom;
    if (t < 0 || t >= best) continue;
    const hx = ox + dx * t;
    const hz = oz + dz * t;
    if (!insideOctagon(hx, hz, -1e-6)) continue;
    if (i === FRONT && layout.level === 0 && Math.abs(hx) < ENTRANCE.halfWidth && oy + dy * t < ENTRANCE.height) continue;
    best = t;
  }

  // Floor and ceiling. The ceiling only exists over the building.
  if (dy < -1e-9 && oy >= 0) best = Math.min(best, -oy / dy);
  if (dy > 1e-9 && oy <= height) {
    const t = (height - oy) / dy;
    if (t < best && insideOctagon(ox + dx * t, oz + dz * t, 0)) best = t;
  }

  // Blockers: boxes from the floor up to their height.
  for (const { rect, height: top } of layout.walkable.blockers) {
    let t0 = 0;
    let t1 = best;
    const slab = (o: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
      let a = (lo - o) / d;
      let b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      return t0 <= t1;
    };
    if (slab(ox, dx, rect.x0, rect.x1) && slab(oy, dy, 0, top) && slab(oz, dz, rect.z0, rect.z1) && t0 < best) best = t0;
  }
  return Math.max(Math.min(best, maxDist), 0);
}
