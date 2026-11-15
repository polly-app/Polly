// Small 2D helpers for the interior: rectangles and the wall octagon. Pure.

import { WALL_INSET } from "./dimensions";
import { PLATES, type Plate } from "./specialFloors";
import type { Rect } from "./types";

export const rectContains = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export const growRect = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m });

export const rectsOverlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

export const rectCenter = (r: Rect): [number, number] => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];

const SQRT2 = Math.SQRT2;

/**
 * True when (x, z) is inside the wall octagon of `plate` (Plate_0 by default) shrunk by `shrink`
 * metres. The wall line is the glass octagon inset by WALL_INSET: straight faces at
 * +-(half - inset), diagonals at |x| + |z| = diag - inset * sqrt(2).
 */
export function insideOctagon(x: number, z: number, shrink = 0, plate: Plate = PLATES[0]): boolean {
  const half = plate.half - WALL_INSET - shrink;
  const diag = plate.diag - (WALL_INSET + shrink) * SQRT2;
  const ax = Math.abs(x);
  const az = Math.abs(z);
  return ax <= half && az <= half && ax + az <= diag;
}

/** True when the whole rectangle lies inside the wall octagon shrunk by `shrink`. */
export function rectInsideOctagon(r: Rect, shrink = 0, plate: Plate = PLATES[0]): boolean {
  // The octagon is convex, so its corners decide it.
  return (
    insideOctagon(r.x0, r.z0, shrink, plate) &&
    insideOctagon(r.x1, r.z0, shrink, plate) &&
    insideOctagon(r.x1, r.z1, shrink, plate) &&
    insideOctagon(r.x0, r.z1, shrink, plate)
  );
}

/**
 * The part of a rectangle inside the wall octagon of `plate` shrunk by `shrink`, as a convex
 * polygon (counter-clockwise seen from above, [x, z] points). Empty when they do not meet.
 * Sutherland-Hodgman against the eight edge half-planes.
 */
export function clipRectToOctagon(r: Rect, shrink = 0, plate: Plate = PLATES[0]): [number, number][] {
  const half = plate.half - WALL_INSET - shrink;
  const diag = plate.diag - (WALL_INSET + shrink) * SQRT2;
  // Half-planes nx * x + nz * z <= d.
  const planes: [number, number, number][] = [
    [1, 0, half], [-1, 0, half], [0, 1, half], [0, -1, half],
    [1, 1, diag], [1, -1, diag], [-1, 1, diag], [-1, -1, diag],
  ];
  let poly: [number, number][] = [[r.x0, r.z0], [r.x0, r.z1], [r.x1, r.z1], [r.x1, r.z0]];
  for (const [nx, nz, d] of planes) {
    if (poly.length === 0) break;
    const out: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const da = nx * a[0] + nz * a[1] - d;
      const db = nx * b[0] + nz * b[1] - d;
      if (da <= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    poly = out;
  }
  return poly;
}
