// Collision footprints as oriented rectangles: built from a model's visual bounds and its
// placement, and the two queries the body needs (signed distance, push out). Pure: no React,
// Three.js or DOM imports.
//
// Turns follow the rest of the interior: a yaw θ turns a local point (x, z) to
// (x cos θ + z sin θ, -x sin θ + z cos θ), so a piece facing local +z faces (sin θ, cos θ).

import type { Blocker, Rect } from "./types";

/** An oriented rectangle: centre, half sizes along its own axes, and its yaw. */
export type Box2 = { cx: number; cz: number; hx: number; hz: number; yaw: number };
/** An axis-aligned rectangle in a model's or a placement's own frame. */
export type LocalBounds = { minX: number; maxX: number; minZ: number; maxZ: number };

const QUARTER = Math.PI / 2;

/** Exact cos and sin for quarter turns, so a quarter-turned rectangle stays exact. */
function cosSin(yaw: number): [number, number] {
  const q = yaw / QUARTER;
  const r = Math.round(q);
  if (Math.abs(q - r) < 1e-9) {
    const k = ((r % 4) + 4) % 4;
    return [[1, 0, -1, 0][k], [0, 1, 0, -1][k]];
  }
  return [Math.cos(yaw), Math.sin(yaw)];
}

/** Turns (x, z) by `yaw`. */
export function turn(x: number, z: number, yaw: number): [number, number] {
  const [c, s] = cosSin(yaw);
  return [c * x + s * z, -s * x + c * z];
}

/** True when `yaw` is a whole number of quarter turns. */
export const isQuarterTurn = (yaw: number): boolean => Math.abs(yaw / QUARTER - Math.round(yaw / QUARTER)) < 1e-9;

/**
 * The footprint of a placed model. `local` is the model's bounds in its file frame; the model is
 * turned by `modelTurn` and scaled by `scale` (as `modelKit.ts` does), which gives its Visual_Bounds
 * (the axis-aligned box after that turn); the result is that box turned by the placement yaw about
 * the placement point and moved there.
 */
export function footprintFromBounds(local: LocalBounds, scale: number, modelTurn: number, placement: { x: number; z: number; yaw: number }): Box2 {
  // Visual_Bounds: the turned model's axis-aligned box, scaled.
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of [[local.minX, local.minZ], [local.maxX, local.minZ], [local.maxX, local.maxZ], [local.minX, local.maxZ]] as const) {
    const [tx, tz] = turn(x, z, modelTurn);
    minX = Math.min(minX, tx * scale);
    maxX = Math.max(maxX, tx * scale);
    minZ = Math.min(minZ, tz * scale);
    maxZ = Math.max(maxZ, tz * scale);
  }
  const [ox, oz] = turn((minX + maxX) / 2, (minZ + maxZ) / 2, placement.yaw);
  return { cx: placement.x + ox, cz: placement.z + oz, hx: (maxX - minX) / 2, hz: (maxZ - minZ) / 2, yaw: placement.yaw };
}

/** (x, z) in the box's own frame, relative to its centre. */
function toBox(b: Box2, x: number, z: number): [number, number] {
  return turn(x - b.cx, z - b.cz, -b.yaw);
}

/** Signed distance from (x, z) to the box: positive outside, negative inside. */
export function distanceToBox(b: Box2, x: number, z: number): number {
  const [lx, lz] = toBox(b, x, z);
  const dx = Math.abs(lx) - b.hx;
  const dz = Math.abs(lz) - b.hz;
  if (dx > 0 || dz > 0) return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
  return Math.max(dx, dz);
}

/**
 * The nearest point to (x, z) whose distance from the box is at least `radius`, or null when
 * (x, z) is already that far.
 */
export function pushOut(b: Box2, x: number, z: number, radius: number): { x: number; z: number } | null {
  const [lx, lz] = toBox(b, x, z);
  const dx = Math.abs(lx) - b.hx;
  const dz = Math.abs(lz) - b.hz;
  let px: number;
  let pz: number;
  if (dx > 0 || dz > 0) {
    // Outside: move away from the nearest point of the box.
    const nx = Math.min(Math.max(lx, -b.hx), b.hx);
    const nz = Math.min(Math.max(lz, -b.hz), b.hz);
    const d = Math.hypot(lx - nx, lz - nz);
    if (d >= radius) return null;
    px = nx + ((lx - nx) / d) * radius;
    pz = nz + ((lz - nz) / d) * radius;
  } else if (dx > dz) {
    // Inside, nearest to a side face across x.
    px = Math.sign(lx || 1) * (b.hx + radius);
    pz = lz;
  } else {
    px = lx;
    pz = Math.sign(lz || 1) * (b.hz + radius);
  }
  const [wx, wz] = turn(px, pz, b.yaw);
  return { x: b.cx + wx, z: b.cz + wz };
}

/** The oriented box of a blocker (its rect, turned by its angle about the rect's centre). */
export function boxOfBlocker(b: Blocker): Box2 {
  const r = b.rect;
  return { cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, yaw: b.angle ?? 0 };
}

/**
 * A box as blocker data: an axis-aligned `rect` when it is turned by whole quarter turns (the
 * extents swap exactly), else its unturned rect with `angle`.
 */
export function rectOfBox(box: Box2): { rect: Rect; angle?: number } {
  if (isQuarterTurn(box.yaw)) {
    const odd = Math.abs(Math.round(box.yaw / QUARTER)) % 2 === 1;
    const hx = odd ? box.hz : box.hx;
    const hz = odd ? box.hx : box.hz;
    return { rect: { x0: box.cx - hx, z0: box.cz - hz, x1: box.cx + hx, z1: box.cz + hz } };
  }
  return { rect: { x0: box.cx - box.hx, z0: box.cz - box.hz, x1: box.cx + box.hx, z1: box.cz + box.hz }, angle: box.yaw };
}

/** The axis-aligned bounds of a blocker, its angle included. */
export function boundsOf(b: Blocker): Rect {
  if (!b.angle) return b.rect;
  const box = boxOfBlocker(b);
  const [c, s] = cosSin(box.yaw);
  const ex = Math.abs(c) * box.hx + Math.abs(s) * box.hz;
  const ez = Math.abs(s) * box.hx + Math.abs(c) * box.hz;
  return { x0: box.cx - ex, z0: box.cz - ez, x1: box.cx + ex, z1: box.cz + ez };
}

/** Signed distance from (x, z) to a blocker. */
export const distanceToBlocker = (b: Blocker, x: number, z: number): number => distanceToBox(boxOfBlocker(b), x, z);
