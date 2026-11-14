// Downtown layout: lots for the glass towers in a band around the office plaza, clear of the
// roads and the beach. Seeded, so the skyline is the same on every launch. Geometry is built in
// Buildings.tsx; trees, bushes and the camera read the lots from here to keep out of them.

import { Vector3 } from "three";
import { lerp, mulberry32, smoothstep } from "./noise";
import { addRoads, groundHeight, nearestRoad, PLAZA_HEIGHT, PLAZA_RADIUS, ROAD_WIDTH, ROADS, type Road } from "./island";

export type TowerStyle = "setback" | "tiers" | "chamfer" | "round" | "hq";

export type Lot = {
  x: number;
  z: number;
  /** Rotation about y; the building's local +z faces the plaza. */
  ry: number;
  style: TowerStyle;
  /** Footprint of the lowest tier (round towers use w as the diameter). */
  w: number;
  d: number;
  /** Glass height above the base. */
  height: number;
  /** Where the tower stands: the highest ground under it, so no side is buried. */
  baseY: number;
  /** Lowest ground under the plinth, so the plinth reaches below it. */
  groundMin: number;
  /** Bounding circle of the plinth. */
  radius: number;
  seed: number;
};

const TAU = Math.PI * 2;
const STYLES: TowerStyle[] = ["setback", "tiers", "chamfer", "round"];
const INNER = PLAZA_RADIUS + 20;
const OUTER = 132;
const TARGET = 15;

function placeLots(): Lot[] {
  const r = mulberry32(2718);
  const lots: Lot[] = [];
  for (let attempt = 0; attempt < 4000 && lots.length < TARGET; attempt++) {
    const a = r() * TAU;
    const dist = lerp(INNER, OUTER, Math.sqrt(r()));
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    const style = STYLES[Math.floor(r() * STYLES.length)];
    const w = style === "round" ? 20 + r() * 8 : 20 + r() * 14;
    const d = style === "round" ? w : 18 + r() * 12;
    const radius = Math.hypot(w, d) / 2 + 2.5;

    // Keep the plinth off the roads and sidewalks and off the beach.
    let ok = true;
    let gMin = Infinity;
    let gMax = -Infinity;
    for (let k = 0; k <= 24 && ok; k++) {
      const t = (k / 24) * TAU;
      for (const s of [0, 0.5, 1]) {
        const px = x + Math.cos(t) * radius * s;
        const pz = z + Math.sin(t) * radius * s;
        const g = groundHeight(px, pz);
        if (g < 2.7 || nearestRoad(px, pz).d < ROAD_WIDTH / 2 + 5) {
          ok = false;
          break;
        }
        gMin = Math.min(gMin, g);
        gMax = Math.max(gMax, g);
      }
    }
    if (!ok || gMax - gMin > 3.5) continue;
    if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < l.radius + radius + 7)) continue;

    // Tallest near the plaza, stepping down toward the ring road.
    const nearness = 1 - (dist - INNER) / (OUTER - INNER);
    const height = lerp(55, 140, nearness) * (0.75 + r() * 0.45);
    lots.push({
      x,
      z,
      ry: Math.atan2(-x, -z) + (r() - 0.5) * 0.3,
      style,
      w,
      d,
      height,
      baseY: gMax + 0.3,
      groundMin: gMin,
      radius,
      seed: Math.floor(r() * 1e6),
    });
  }
  return lots;
}

// The Polly HQ: the tallest tower, standing in the middle of the plaza.
const HQ_SIZE = 34;
const HQ: Lot = {
  x: 0,
  z: 0,
  ry: 0.35,
  style: "hq",
  w: HQ_SIZE,
  d: HQ_SIZE,
  height: 190,
  baseY: PLAZA_HEIGHT + 0.25,
  groundMin: PLAZA_HEIGHT,
  radius: Math.hypot(HQ_SIZE, HQ_SIZE) / 2 + 2.5,
  seed: 31337,
};

export const LOTS = [HQ, ...placeLots()];

export const DRIVEWAY_WIDTH = 6;

/** A short driveway from each tower's forecourt straight to the nearest road. */
function buildDriveways(): Road[] {
  const roads = ROADS.slice();
  const out: Road[] = [];
  for (const lot of LOTS) {
    if (lot.style === "hq") continue; // the plaza already meets the avenues
    let best = { d: Infinity, x: 0, z: 0, h: 0 };
    for (const road of roads)
      road.points.forEach((p, i) => {
        const d = Math.hypot(p.x - lot.x, p.z - lot.z);
        if (d < best.d) best = { d, x: p.x, z: p.z, h: road.heights[i] };
      });
    const dx = (best.x - lot.x) / best.d;
    const dz = (best.z - lot.z) / best.d;
    const start = lot.radius - 2.5;
    const length = best.d - start;
    if (length < 2) continue;
    const n = Math.max(2, Math.ceil(length / 3) + 1);
    const points: Vector3[] = [];
    const heights: number[] = [];
    let blocked = false;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = lot.x + dx * (start + length * t);
      const z = lot.z + dz * (start + length * t);
      if (LOTS.some((o) => o !== lot && Math.hypot(o.x - x, o.z - z) < o.radius + 2)) blocked = true;
      points.push(new Vector3(x, 0, z));
      // Level with the forecourt at the tower, easing down (or up) to the road.
      heights.push(lerp(lot.baseY - 0.2, best.h, smoothstep(0, 1, t)));
    }
    if (blocked) continue;
    out.push({ id: `drive-${out.length}`, points, heights, closed: false, major: false, width: DRIVEWAY_WIDTH });
  }
  return out;
}

addRoads(buildDriveways());

/** True when (x, z) is within `margin` of any tower's plinth. */
export function nearLot(x: number, z: number, margin = 0): boolean {
  for (const l of LOTS) if (Math.hypot(l.x - x, l.z - z) < l.radius + margin) return true;
  return false;
}

/** Moves a point that is inside a tower (below its roof) out to the tower's bounding circle. */
export function pushOutOfTowers(p: Vector3, clearance = 3): void {
  for (const l of LOTS) {
    if (p.y > l.baseY + l.height + 10) continue;
    const dx = p.x - l.x;
    const dz = p.z - l.z;
    const d = Math.hypot(dx, dz);
    const min = l.radius + clearance;
    if (d >= min) continue;
    const k = d > 1e-3 ? min / d : 1;
    p.x = l.x + (d > 1e-3 ? dx : min) * k;
    p.z = l.z + (d > 1e-3 ? dz : 0) * k;
  }
}
