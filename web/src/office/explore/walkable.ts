// Where the character may stand. Pure functions of (x, z), no React.
import type { Vector3 } from "three";
import { TOWER_MARGIN, WATER_MARGIN } from "./constants";
import { LOTS, type Lot, lotPoint } from "../world/city";
import { helipadSurface } from "../world/helipadSite";
import { groundHeight, nearestRoad, PLAZA_HEIGHT, PLAZA_RADIUS, SIDEWALK } from "../world/island";

// Heights the paved surfaces are drawn at, above the terrain they sit on (see Roads.tsx and the
// forecourts in Buildings.tsx). Feet go on these, not on the terrain under them.
const PLAZA_LIFT = 0.16;
const ROAD_LIFT = 0.2;
const WALK_LIFT = 0.14;

/** True when tower-local (lx, lz) is on the lot's raised forecourt or entrance plaza. */
function onForecourt(lot: Lot, lx: number, lz: number): boolean {
  const hq = lot.style === "hq";
  if (lot.style === "round") {
    if (Math.hypot(lx, lz) < lot.w / 2 + 4.5) return true;
  } else {
    const x = (lot.w + (hq ? 9 : 8)) / 2;
    const z = (lot.d + (hq ? 9 : 8)) / 2;
    const c = hq ? 9 : 3;
    if (Math.abs(lx) <= x && Math.abs(lz) <= z && Math.abs(lx) + Math.abs(lz) <= x + z - c) return true;
  }
  // Entrance plaza in front.
  const half = lot.d / 2;
  const z0 = half - 1;
  return Math.abs(lx) <= lot.plazaW / 2 && lz >= z0 && lz <= z0 + lot.front + 1;
}

/** Height of whatever the character stands on at (x, z): paving, road, sidewalk or the ground. */
export function surfaceHeight(x: number, z: number): number {
  let h = groundHeight(x, z);
  if (x * x + z * z < PLAZA_RADIUS * PLAZA_RADIUS) h = Math.max(h, PLAZA_HEIGHT + PLAZA_LIFT);
  const road = nearestRoad(x, z);
  if (road.d < road.half + SIDEWALK) {
    // Ribbons are drawn at max(road level, terrain) plus their lift.
    const base = Math.max(road.h, groundHeight(road.x, road.z));
    h = Math.max(h, base + (road.d < road.half ? ROAD_LIFT : WALK_LIFT));
  }
  for (const lot of LOTS) {
    if (Math.hypot(x - lot.x, z - lot.z) > lot.clear + 2) continue;
    const [lx, lz] = toLocal(lot, x, z);
    if (onForecourt(lot, lx, lz)) h = Math.max(h, lot.baseY);
  }
  // The helipad and its path to the sidewalk.
  return Math.max(h, helipadSurface(x, z));
}

/** What the ground at (x, z) is made of, for how fast wheels roll on it: paving (plaza, roads,
 * sidewalks, forecourts), grass and bare ground, or the sand by the shore. */
export function surfaceKind(x: number, z: number): "paved" | "grass" | "sand" {
  const g = groundHeight(x, z);
  if (surfaceHeight(x, z) > g + 0.05) return "paved";
  return g < SAND_BELOW ? "sand" : "grass";
}

/** Ground lower than this is drawn as sand (world/island.ts blends sand to grass from 2.15 to 2.6). */
const SAND_BELOW = 2.4;

/** Tower-local coordinates of a world point. */
function toLocal(lot: Lot, x: number, z: number): [number, number] {
  const c = Math.cos(lot.ry);
  const s = Math.sin(lot.ry);
  const dx = x - lot.x;
  const dz = z - lot.z;
  return [c * dx - s * dz, s * dx + c * dz];
}

/** True when (x, z) is inside a tower's actual footprint (rectangle, or circle for round towers). */
export function insideTowerFootprint(x: number, z: number, margin = 0): boolean {
  for (const lot of LOTS) {
    if (Math.hypot(x - lot.x, z - lot.z) > lot.radius + margin + 1) continue;
    const [lx, lz] = toLocal(lot, x, z);
    if (lot.style === "round") {
      if (Math.hypot(lx, lz) < lot.w / 2 + margin) return true;
    } else if (Math.abs(lx) < lot.w / 2 + margin && Math.abs(lz) < lot.d / 2 + margin) {
      return true;
    }
  }
  return false;
}

export function isWalkable(x: number, z: number): boolean {
  return onLand(x, z) && !insideTowerFootprint(x, z, TOWER_MARGIN);
}

/** True when (x, z) is above the water line. Movement uses this; towers are slide obstacles there. */
export function onLand(x: number, z: number): boolean {
  return groundHeight(x, z) > WATER_MARGIN;
}

/** Pushes a camera position out of any tower footprint it is inside (below the roof). */
export function pushOutOfFootprints(p: Vector3, margin: number): void {
  for (const lot of LOTS) {
    if (p.y > lot.baseY + lot.height + 5) continue;
    if (Math.hypot(p.x - lot.x, p.z - lot.z) > lot.radius + margin + 1) continue;
    const [lx, lz] = toLocal(lot, p.x, p.z);
    let ox = lx;
    let oz = lz;
    if (lot.style === "round") {
      const r = lot.w / 2 + margin;
      const d = Math.hypot(lx, lz);
      if (d >= r) continue;
      const k = d > 1e-3 ? r / d : 1;
      ox = d > 1e-3 ? lx * k : r;
      oz = d > 1e-3 ? lz * k : 0;
    } else {
      const hx = lot.w / 2 + margin;
      const hz = lot.d / 2 + margin;
      if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
      // Leave through the nearest side.
      const px = hx - Math.abs(lx);
      const pz = hz - Math.abs(lz);
      if (px < pz) ox = Math.sign(lx || 1) * hx;
      else oz = Math.sign(lz || 1) * hz;
    }
    const [wx, wz] = lotPoint(lot, ox, oz);
    p.x = wx;
    p.z = wz;
  }
}

/**
 * Distance along a ray to the first tower it enters (each tower as a prism: its ground-floor
 * footprint, grown by `margin`, from below the forecourt to the roof), or `maxDist` if none.
 * Direction must be unit length. Used to keep the camera out of buildings.
 */
export function rayToTowers(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number, margin: number,
): number {
  let best = maxDist;
  for (const lot of LOTS) {
    // Quick reject: the ray never comes near this tower's bounding circle.
    const cx = lot.x - ox;
    const cz = lot.z - oz;
    const h2 = dx * dx + dz * dz;
    const along = h2 > 1e-9 ? (cx * dx + cz * dz) / h2 : 0;
    const t0 = Math.min(Math.max(along, 0), best);
    if (Math.hypot(ox + dx * t0 - lot.x, oz + dz * t0 - lot.z) > lot.radius + margin + 1) continue;

    let enter = 0;
    let exit = best;
    // Vertical slab.
    const y0 = lot.baseY - 3;
    const y1 = lot.baseY + lot.height + margin;
    if (Math.abs(dy) < 1e-9) {
      if (oy < y0 || oy > y1) continue;
    } else {
      const ta = (y0 - oy) / dy;
      const tb = (y1 - oy) / dy;
      enter = Math.max(enter, Math.min(ta, tb));
      exit = Math.min(exit, Math.max(ta, tb));
    }
    // Horizontal shape, in tower-local coordinates.
    const [lx, lz] = toLocal(lot, ox, oz);
    const c = Math.cos(lot.ry);
    const s = Math.sin(lot.ry);
    const ldx = c * dx - s * dz;
    const ldz = s * dx + c * dz;
    if (lot.style === "round") {
      const r = lot.w / 2 + margin;
      const a = ldx * ldx + ldz * ldz;
      const b = 2 * (lx * ldx + lz * ldz);
      const cc = lx * lx + lz * lz - r * r;
      if (a < 1e-9) {
        if (cc > 0) continue;
      } else {
        const disc = b * b - 4 * a * cc;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        enter = Math.max(enter, (-b - sq) / (2 * a));
        exit = Math.min(exit, (-b + sq) / (2 * a));
      }
    } else {
      const half = [lot.w / 2 + margin, lot.d / 2 + margin];
      const o = [lx, lz];
      const d = [ldx, ldz];
      let miss = false;
      for (let k = 0; k < 2; k++) {
        if (Math.abs(d[k]) < 1e-9) {
          if (Math.abs(o[k]) > half[k]) miss = true;
          continue;
        }
        const ta = (-half[k] - o[k]) / d[k];
        const tb = (half[k] - o[k]) / d[k];
        enter = Math.max(enter, Math.min(ta, tb));
        exit = Math.min(exit, Math.max(ta, tb));
      }
      if (miss) continue;
    }
    if (enter <= exit && enter < best) best = Math.max(enter, 0);
  }
  return best;
}

export type Spawn = { x: number; z: number; yaw: number };

/** A plaza spot a few metres out from the HQ entrance, with the HQ behind and the city ahead. */
export function findSpawn(): Spawn {
  const hq = LOTS[0];
  for (let offset = 8; offset <= 14; offset += 0.5) {
    const [x, z] = lotPoint(hq, 0, hq.d / 2 + offset);
    const h = surfaceHeight(x, z);
    if (isWalkable(x, z) && Math.abs(h - PLAZA_HEIGHT) <= 0.5) {
      return { x, z, yaw: Math.atan2(x - hq.x, z - hq.z) };
    }
  }
  const [x, z] = lotPoint(hq, 0, hq.d / 2 + 8);
  return { x, z, yaw: Math.atan2(x - hq.x, z - hq.z) };
}

/** Spots round the spawn, inside the plaza's clear circle: the centre, a ring of 6 at 1.2 m, a ring of 8 at 2.1 m. */
const SPAWN_RING: readonly [number, number][] = [
  [0, 0],
  ...Array.from({ length: 6 }, (_, i): [number, number] => [1.2, (i * Math.PI) / 3]),
  ...Array.from({ length: 8 }, (_, i): [number, number] => [2.1, (i * Math.PI) / 4 + 0.4]),
];

/**
 * This page's spawn: the plaza spawn moved to one spot of a ring round it, picked once per page,
 * so people opening the same link at once do not all stand in the same place.
 */
export function spreadSpawn(slot = Math.floor(Math.random() * SPAWN_RING.length)): Spawn {
  const s = findSpawn();
  for (let k = 0; k < SPAWN_RING.length; k++) {
    const [r, a] = SPAWN_RING[(slot + k) % SPAWN_RING.length];
    const x = s.x + r * Math.sin(a);
    const z = s.z + r * Math.cos(a);
    if (isWalkable(x, z) && Math.abs(surfaceHeight(x, z) - PLAZA_HEIGHT) <= 0.5) return { ...s, x, z };
  }
  return s;
}

/** How far out from the HQ's centre the plaza place is, along the front door's axis, metres. */
export const PLAZA_PLACE_DISTANCE = 38;

/**
 * The plaza as a place (the map's Plaza pin, and where going there puts the player): out on the
 * main path straight in front of the doors, past the ring path, facing the HQ. Steps in toward
 * the doors until it finds paving at plaza height.
 */
export function plazaPlace(): Spawn {
  const hq = LOTS[0];
  for (let d = PLAZA_PLACE_DISTANCE; d >= hq.d / 2 + 8; d -= 0.5) {
    const [x, z] = lotPoint(hq, 0, d);
    if (isWalkable(x, z) && Math.abs(surfaceHeight(x, z) - PLAZA_HEIGHT) <= 0.5) return { x, z, yaw: Math.atan2(hq.x - x, hq.z - z) };
  }
  const spawn = findSpawn();
  return { ...spawn, yaw: Math.atan2(hq.x - spawn.x, hq.z - spawn.z) };
}
