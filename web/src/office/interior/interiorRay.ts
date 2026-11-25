// Ray casting against the interior, for the follow camera. A pure function of the ray and the
// floor's layout data (the same data as walkability): the wall octagon, the floor and ceiling
// planes, every blocker as a box from the floor up to its height, and anything hung from the
// ceiling (the slat rafts, given by the caller) as a box from its underside up to the ceiling.
// Slab tests only.
//
// Coordinates are HQ-local, with y measured up from the floor surface of the level.

import { currentBuilding } from "./building";
import { WALL_INSET } from "./dimensions";
import { doorwayOf } from "./entrance";
import { turn } from "./footprint";
import { insideOctagon } from "./geom";
import { clearHeight } from "./shell";
import { PLATES, plateFor, type Plate } from "./specialFloors";
import type { FloorLayout, Rect } from "./types";

const SQRT1_2 = Math.SQRT1_2;

type WallPlane = readonly [number, number, number];

/** A plate's wall planes as [nx, nz, offset] with unit normals pointing outward. */
function wallPlanes(plate: Plate): readonly WallPlane[] {
  const half = plate.half - WALL_INSET;
  const diag = (plate.diag - WALL_INSET * Math.SQRT2) * SQRT1_2; // plane offset for unit normals
  return [
    [1, 0, half],
    [-1, 0, half],
    [0, 1, half],
    [0, -1, half],
    [SQRT1_2, SQRT1_2, diag],
    [SQRT1_2, -SQRT1_2, diag],
    [-SQRT1_2, SQRT1_2, diag],
    [-SQRT1_2, -SQRT1_2, diag],
  ];
}

const PLANES_BY_PLATE = new Map<string, readonly WallPlane[]>(PLATES.map((p) => [p.id, wallPlanes(p)]));
const planesOf = (plate: Plate): readonly WallPlane[] => {
  let planes = PLANES_BY_PLATE.get(plate.id);
  if (!planes) PLANES_BY_PLATE.set(plate.id, (planes = wallPlanes(plate)));
  return planes;
};

/** Index of the +z face, the one with the front doorway on the lobby level. */
const FRONT = 2;

/** Something hung from the ceiling over `rect`, from height `y0` above the floor up to the ceiling. */
export type Hung = { rect: Rect; y0: number };

/** The ray's entry distance into the box `rect` × [y0, y1] (axis-aligned), if it enters before `best`. */
function boxHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, rect: Rect, y0: number, y1: number, best: number): number | null {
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
  return slab(ox, dx, rect.x0, rect.x1) && slab(oy, dy, y0, y1) && slab(oz, dz, rect.z0, rect.z1) && t0 < best ? t0 : null;
}

/**
 * Distance along a ray (unit direction) to the first wall, plane, blocker or hung piece, or
 * `maxDist` when nothing is in the way. Never negative, never above `maxDist`.
 */
export function interiorCast(
  layout: FloorLayout,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
  hung: readonly Hung[] = [],
): number {
  let best = Math.max(maxDist, 0);
  const height = clearHeight(layout.level);
  const plate = plateFor(layout.level);
  const planes = planesOf(plate);
  // The lobby's front face has the building's doorway.
  const doorway = layout.level === 0 ? doorwayOf(currentBuilding()) : null;

  // Walls: two-sided, only where the hit lies on the edge itself. The lobby's front face has the
  // doorway: no wall there below the door height.
  for (let i = 0; i < planes.length; i++) {
    const [nx, nz, off] = planes[i];
    const denom = nx * dx + nz * dz;
    if (Math.abs(denom) < 1e-9) continue;
    const t = (off - (nx * ox + nz * oz)) / denom;
    if (t < 0 || t >= best) continue;
    const hx = ox + dx * t;
    const hz = oz + dz * t;
    if (!insideOctagon(hx, hz, -1e-6, plate)) continue;
    if (i === FRONT && doorway && Math.abs(hx) < doorway.halfWidth && oy + dy * t < doorway.height) continue;
    best = t;
  }

  // Floor and ceiling. The ceiling only exists over the building.
  if (dy < -1e-9 && oy >= 0) best = Math.min(best, -oy / dy);
  if (dy > 1e-9 && oy <= height) {
    const t = (height - oy) / dy;
    if (t < best && insideOctagon(ox + dx * t, oz + dz * t, 0, plate)) best = t;
  }

  // Blockers: boxes from the floor up to their height. A turned blocker is tested in its own
  // frame: the ray is turned about the blocker's centre by minus its angle.
  for (const { rect, height: top, angle } of layout.walkable.blockers) {
    let px = ox;
    let pz = oz;
    let qx = dx;
    let qz = dz;
    if (angle) {
      const cx = (rect.x0 + rect.x1) / 2;
      const cz = (rect.z0 + rect.z1) / 2;
      [px, pz] = turn(ox - cx, oz - cz, -angle);
      [qx, qz] = turn(dx, dz, -angle);
      px += cx;
      pz += cz;
    }
    const t = boxHit(px, oy, pz, qx, dy, qz, rect, 0, top, best);
    if (t !== null) best = t;
  }
  // Hung from the ceiling: boxes from their underside up to the ceiling.
  for (const { rect, y0 } of hung) {
    const t = boxHit(ox, oy, oz, dx, dy, dz, rect, y0, height, best);
    if (t !== null) best = t;
  }
  return Math.max(Math.min(best, maxDist), 0);
}
