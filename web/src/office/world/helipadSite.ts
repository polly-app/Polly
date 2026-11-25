// The helipad: a ground-level pad on the open grass across the road from the studios (the Media
// Studio's and UI Studio's towers face it), with a short paved path to that road's sidewalk. The
// helicopter of the title screen's film lands here and stays parked on it. Pure data: city.ts
// grades the ground under it before the terrain is built; Helipad.tsx draws it; walkable.ts stands
// feet on it.

import { groundHeight, nearestRoad, SIDEWALK } from "./island";

/** The pad's centre, world metres: clear of both roads (18 m) and the next tower's site (19 m). */
export const HELIPAD_AT = { x: 100, z: 68 } as const;
/** Radius of the concrete pad, metres. */
export const HELIPAD_RADIUS = 10.5;
/** How far the pad's top stands above the graded ground, metres (a step, like the plaza's paving). */
export const HELIPAD_LIFT = 0.15;
/** Width of the path from the pad to the sidewalk, metres. */
export const HELIPAD_PATH_WIDTH = 2.2;
/** The path's paving above the ground it lies on (as the sidewalks). */
const PATH_LIFT = 0.12;

/** Ground level of the graded site (city.ts levels it to the natural ground at the centre). */
let siteLevel: number | null = null;

/** Called once by city.ts, before the terrain is built: the level the site is graded to. */
export function setHelipadLevel(h: number) {
  siteLevel = h;
}

const level = () => siteLevel ?? groundHeight(HELIPAD_AT.x, HELIPAD_AT.z);

/** World height of the pad's top surface. */
export const helipadTop = (): number => level() + HELIPAD_LIFT;

/**
 * Which way a helicopter on the pad faces (about y): its nose toward the HQ, so it lands heading
 * in from the sea and its left side (the passengers' sliding door) looks south-west along the
 * plaza side of the pad.
 */
export const HELIPAD_YAW = Math.atan2(-HELIPAD_AT.x, -HELIPAD_AT.z);

/** Unit vectors on the ground: the pad's heading (toward the HQ) and its left (the door side). */
export function helipadAxes(): { fx: number; fz: number; lx: number; lz: number } {
  const fx = Math.sin(HELIPAD_YAW);
  const fz = Math.cos(HELIPAD_YAW);
  // A body facing +Z has its left along +X: the left of (fx, fz) is (fz, -fx).
  return { fx, fz, lx: fz, lz: -fx };
}

/** Pad-local (x along the left, z along the heading) to world (x, z). */
export function padPoint(x: number, z: number): [number, number] {
  const { fx, fz, lx, lz } = helipadAxes();
  return [HELIPAD_AT.x + lx * x + fx * z, HELIPAD_AT.z + lz * x + fz * z];
}

export type PadPath = { ax: number; az: number; bx: number; bz: number; half: number };

let path: PadPath | null = null;

/**
 * The path: from the pad's edge straight to the nearest sidewalk's outer edge (a little under it,
 * so the two pavings meet without a gap).
 */
export function helipadPath(): PadPath {
  if (path) return path;
  const { x, z } = HELIPAD_AT;
  const n = nearestRoad(x, z);
  const dx = (n.x - x) / n.d;
  const dz = (n.z - z) / n.d;
  const start = HELIPAD_RADIUS - 0.5;
  const end = n.d - n.half - SIDEWALK + 0.4;
  path = { ax: x + dx * start, az: z + dz * start, bx: x + dx * end, bz: z + dz * end, half: HELIPAD_PATH_WIDTH / 2 };
  return path;
}

/** Height of the helipad's paving at (x, z), or -Infinity off it (the pad and its path). */
export function helipadSurface(x: number, z: number): number {
  const dx = x - HELIPAD_AT.x;
  const dz = z - HELIPAD_AT.z;
  if (dx * dx + dz * dz <= HELIPAD_RADIUS * HELIPAD_RADIUS) return helipadTop();
  const p = helipadPath();
  const ex = p.bx - p.ax;
  const ez = p.bz - p.az;
  const len2 = ex * ex + ez * ez;
  const t = ((x - p.ax) * ex + (z - p.az) * ez) / len2;
  if (t < 0 || t > 1) return -Infinity;
  const off = Math.abs((x - p.ax) * ez - (z - p.az) * ex) / Math.sqrt(len2);
  if (off > p.half) return -Infinity;
  return groundHeight(x, z) + PATH_LIFT;
}

/** True when (x, z) is within `margin` of the pad (trees and bushes keep off it and its path). */
export function nearHelipad(x: number, z: number, margin = 0): boolean {
  if (Math.hypot(x - HELIPAD_AT.x, z - HELIPAD_AT.z) < HELIPAD_RADIUS + 3 + margin) return true;
  const p = helipadPath();
  const ex = p.bx - p.ax;
  const ez = p.bz - p.az;
  const len2 = ex * ex + ez * ez;
  const t = Math.min(Math.max(((x - p.ax) * ex + (z - p.az) * ez) / len2, 0), 1);
  return Math.hypot(x - (p.ax + ex * t), z - (p.az + ez * t)) < p.half + 1.5 + margin;
}
