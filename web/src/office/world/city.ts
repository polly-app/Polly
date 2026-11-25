// Downtown layout: lots for the glass towers in a band around the office plaza, clear of the
// roads and the beach, plus the Polly HQ in the middle. Seeded, so the skyline is the same on
// every launch. Each lot faces its nearest road: the tower's front door, entrance plaza and
// driveway all line up on that axis, and the ground under the lot is graded flat.
// Geometry is built in Buildings.tsx; trees, bushes and the camera read the lots from here.

import { Vector3 } from "three";
import {
  addJunction,
  addPads,
  addRoads,
  AVENUE_ANGLES,
  groundHeight,
  type Junction,
  junctionCuts,
  nearestRoad,
  PLAZA_HEIGHT,
  PLAZA_RADIUS,
  ROAD_WIDTH,
  ROADS,
  type Road,
  roadSlope,
  roadTangent,
  SIDEWALK,
} from "./island";
import { HELIPAD_AT, HELIPAD_RADIUS, setHelipadLevel } from "./helipadSite";
import { HQ_SEED } from "./hqGrid";
import { lerp, mulberry32 } from "./noise";
import { plazaLayout, type TreeSpecies } from "./plaza/layout";

export type TowerStyle = "setback" | "tiers" | "chamfer" | "round" | "hq";

export type Lot = {
  x: number;
  z: number;
  /** Rotation about y; the tower's local +z is its front, facing the nearest road. */
  ry: number;
  style: TowerStyle;
  /** Footprint of the lowest tier (round towers use w as the diameter, and d = w). */
  w: number;
  d: number;
  /** Glass height above the base. */
  height: number;
  /** Level of the forecourt paving the tower stands on. */
  baseY: number;
  /** Bounding circle of the tower itself (placement, camera). */
  radius: number;
  /** Depth of the entrance plaza in front of the tower. */
  front: number;
  /** Width of the entrance plaza. */
  plazaW: number;
  /** Radius of the whole site: forecourt and entrance plaza. Trees and bushes keep out. */
  clear: number;
  /** Whether a driveway reaches the entrance plaza. */
  drive: boolean;
  seed: number;
};

const TAU = Math.PI * 2;
const STYLES: TowerStyle[] = ["setback", "tiers", "chamfer", "round"];
const INNER = PLAZA_RADIUS + 20;
const OUTER = 132;
const TARGET = 15;
export const DRIVEWAY_WIDTH = 6;
/** Half-width of a road including its sidewalk. */
const ROAD_EDGE = ROAD_WIDTH / 2 + SIDEWALK;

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

    // Keep the tower off the roads and sidewalks and off the beach.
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
    r(); // (keeps the seed sequence, and so the skyline, as it was)
    lots.push({ x, z, ry: 0, style, w, d, height, baseY: (gMin + gMax) / 2 + 0.2, radius, front: 0, plazaW: 0, clear: 0, drive: false, seed: Math.floor(r() * 1e6) });
  }
  // The draw comes up heavy on round towers: every second one is built chamfered instead.
  lots.filter((l) => l.style === "round").forEach((l, i) => i % 2 === 1 && (l.style = "chamfer"));
  return lots;
}

/** Tower-local (x, z) to world (x, z). */
export function lotPoint(lot: Lot, x: number, z: number): [number, number] {
  const c = Math.cos(lot.ry);
  const s = Math.sin(lot.ry);
  return [lot.x + c * x + s * z, lot.z - s * x + c * z];
}

const siteRadius = (lot: Lot) => Math.max(lot.radius + 2.5, Math.hypot(lot.plazaW / 2, lot.d / 2 + lot.front) + 1);

// The Polly HQ: the tallest tower, in the middle of the plaza, its front toward the first avenue.
const HQ_SIZE = 34;
const HQ: Lot = {
  x: 0,
  z: 0,
  ry: Math.atan2(Math.cos(AVENUE_ANGLES[0]), Math.sin(AVENUE_ANGLES[0])),
  style: "hq",
  w: HQ_SIZE,
  d: HQ_SIZE,
  height: 190,
  baseY: PLAZA_HEIGHT + 0.25,
  radius: Math.hypot(HQ_SIZE, HQ_SIZE) / 2 + 2.5,
  front: 13,
  plazaW: 30,
  clear: 0,
  drive: false,
  seed: HQ_SEED,
};
HQ.clear = siteRadius(HQ);

/** Turns each lot to face its nearest road, sizes its entrance plaza and lays its driveway. */
function planSites(lots: Lot[]): Road[] {
  const roads = ROADS.slice();
  const nearest = lots.map((lot) => {
    let best = { d: Infinity, x: 0, z: 0, h: 0, road: roads[0], i: 0 };
    for (const road of roads)
      road.points.forEach((p, i) => {
        const d = Math.hypot(p.x - lot.x, p.z - lot.z);
        if (d < best.d) best = { d, x: p.x, z: p.z, h: road.heights[i], road, i };
      });
    return best;
  });

  lots.forEach((lot, i) => {
    const best = nearest[i];
    lot.ry = Math.atan2(best.x - lot.x, best.z - lot.z);
    lot.plazaW = Math.min(Math.max(lot.w * 0.9, 20), 26);
    // As deep as the gap to the road's sidewalk allows.
    lot.front = Math.min(Math.max(best.d - ROAD_EDGE - 0.8 - lot.d / 2, 7), 13);
    // The site is graded to its street: the paving is level with the road it opens onto.
    lot.baseY = best.h + 0.2;
  });
  // An entrance plaza that would run into a neighbour is cut back.
  lots.forEach((lot) => {
    const z1 = lot.d / 2 + lot.front;
    const corners = [lotPoint(lot, lot.plazaW / 2, z1), lotPoint(lot, -lot.plazaW / 2, z1)];
    if (corners.some(([x, z]) => lots.some((o) => o !== lot && Math.hypot(o.x - x, o.z - z) < o.radius + 5))) lot.front = 7;
    lot.clear = siteRadius(lot);
  });
  addPads(lots.map((lot) => ({ x: lot.x, z: lot.z, r: lot.clear + 1, h: lot.baseY - 0.2 })));

  // Driveways: from the front edge of the entrance plaza straight to the road.
  const out: Road[] = [];
  lots.forEach((lot, i) => {
    const best = nearest[i];
    const dx = (best.x - lot.x) / best.d;
    const dz = (best.z - lot.z) / best.d;
    const start = lot.d / 2 + lot.front - 0.25;
    const length = best.d - start;
    const n = Math.max(2, Math.ceil(length / 2.5) + 1);
    const points: Vector3[] = [];
    const heights: number[] = [];
    let blocked = false;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const x = lot.x + dx * (start + length * t);
      const z = lot.z + dz * (start + length * t);
      if (lots.some((o) => o !== lot && Math.hypot(o.x - x, o.z - z) < o.clear + 2)) blocked = true;
      points.push(new Vector3(x, 0, z));
      // Dead level: the site was graded to the road.
      heights.push(best.h);
    }
    if (blocked) return;
    lot.drive = true;
    const [tx, tz] = roadTangent(best.road, best.i);
    const junction: Junction = {
      id: `drive-${i}`,
      x: best.x,
      z: best.z,
      h: best.h,
      dx: -dx,
      dz: -dz,
      tx,
      tz,
      slope: roadSlope(best.road, best.road.heights, best.i),
      mainHalf: (best.road.width ?? ROAD_WIDTH) / 2,
      sideHalf: DRIVEWAY_WIDTH / 2,
      radius: 2.6,
    };
    addJunction(junction);
    const cuts = junctionCuts(junction);
    out.push({ id: junction.id, points, heights, closed: false, major: false, width: DRIVEWAY_WIDTH, trimEnd: cuts.walk, cutEnd: cuts.asphalt });
  });
  return out;
}

const placed = placeLots();
addRoads(planSites(placed));
// The helipad's site (world/helipadSite.ts), graded flat at the ground's level at its centre.
{
  const h = groundHeight(HELIPAD_AT.x, HELIPAD_AT.z);
  setHelipadLevel(h);
  addPads([{ x: HELIPAD_AT.x, z: HELIPAD_AT.z, r: HELIPAD_RADIUS + 1.5, h }]);
}

export const LOTS = [HQ, ...placed];

/**
 * Where things stand on a lot's entrance plaza, in tower-local coordinates (front is +z):
 * z1 is the plaza's front edge, apron0 where the drop-off apron starts, and `trees` the planters
 * that hold a real tree (drawn by Trees.tsx). The HQ has none here: see HQ_PLAZA.
 */
export function courtLayout(lot: Lot) {
  const half = lot.d / 2;
  const z1 = half + lot.front;
  const apron0 = half + 5.2;
  const pw = lot.plazaW / 2;
  const trees: [number, number][] = [];
  // The HQ's planters and trees are part of its plaza layout (HQ_PLAZA).
  if (lot.style !== "hq" && lot.front >= 9) trees.push([pw - 1.7, z1 - 1.8], [-(pw - 1.7), z1 - 1.8]);
  return { z1, apron0, pw, trees };
}

/** The plaza around the HQ, in the HQ's frame (see plaza/layout.ts). */
export const HQ_PLAZA = plazaLayout(HQ);

/**
 * Trees growing in the towers' planters and the HQ plaza: world position, the level they stand
 * on, and for the plaza the species and size chosen there.
 */
export const STREET_TREES: { x: number; y: number; z: number; species?: TreeSpecies; s?: number }[] = [
  ...HQ_PLAZA.trees.map((t) => {
    const [wx, wz] = lotPoint(HQ, t.x, t.z);
    return { x: wx, y: HQ.baseY + t.y, z: wz, species: t.species, s: t.s };
  }),
  ...LOTS.flatMap((lot) =>
    courtLayout(lot).trees.map(([x, z]) => {
      const [wx, wz] = lotPoint(lot, x, z);
      return { x: wx, y: lot.baseY + 0.4, z: wz };
    }),
  ),
];

/** True when (x, z) is within `margin` of any tower's site. */
export function nearLot(x: number, z: number, margin = 0): boolean {
  for (const l of LOTS) if (Math.hypot(l.x - x, l.z - z) < l.clear + margin) return true;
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
