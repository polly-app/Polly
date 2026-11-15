// Where the shell's posts stand: one on each boundary between two glass panels, so the interior
// posts line up with the exterior mullions. Pure: no React, Three.js or DOM imports.

import { WALL_INSET } from "./dimensions";
import type { Plate } from "./specialFloors";

/** Panel width of the curtain wall. Each edge is cut into `max(1, round(length / 1.8))` equal panels. */
export const PANEL_WIDTH = 1.8;

/**
 * The 8 corners of a plate's wall line (the glass octagon inset by WALL_INSET), counter-clockwise
 * seen from above, starting at the back face (-z) on its -x end.
 */
export function wallLineCorners(plate: Plate): [number, number][] {
  const half = plate.half - WALL_INSET;
  const cut = plate.diag - WALL_INSET * Math.SQRT2 - half; // where a diagonal meets a straight face
  return [
    [-cut, -half], [cut, -half], [half, -cut], [half, cut],
    [cut, half], [-cut, half], [-half, cut], [-half, -cut],
  ];
}

/** Number of glass panels on edge `k` (0 is the back face, then counter-clockwise). */
export function panelCount(plate: Plate, k: number): number {
  const cut = plate.diag - plate.half; // the glass-line straight face runs from -cut to +cut
  const length = k % 2 === 0 ? 2 * cut : plate.chamfer * Math.SQRT2;
  return Math.max(1, Math.round(length / PANEL_WIDTH));
}

export type PostOptions = {
  /** On the back or front edge, keep only the two end posts of this span (a Big_Window has no posts). */
  skipSpan?: { edge: "back" | "front"; x0: number; x1: number };
};

/**
 * Post positions (x, z) on the wall line: for every edge, its start corner and each interior panel
 * boundary. The end corner of an edge is the start of the next edge, so no post is listed twice.
 * Deterministic: the same plate and options give the same list.
 */
export function panelPosts(plate: Plate, opts: PostOptions = {}): [number, number][] {
  const corners = wallLineCorners(plate);
  const out: [number, number][] = [];
  const eps = 1e-9;
  for (let k = 0; k < 8; k++) {
    const [ax, az] = corners[k];
    const [bx, bz] = corners[(k + 1) % 8];
    const n = panelCount(plate, k);
    for (let i = 0; i < n; i++) {
      const x = ax + ((bx - ax) * i) / n;
      const z = az + ((bz - az) * i) / n;
      const span = opts.skipSpan;
      const edge = span?.edge === "front" ? 4 : 0; // edge 4 is the front face (+z)
      if (span && k === edge && x > Math.min(span.x0, span.x1) + eps && x < Math.max(span.x0, span.x1) - eps) continue;
      out.push([x, z]);
    }
  }
  return out;
}
