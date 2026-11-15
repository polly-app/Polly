// What the character slides against outdoors, gathered around the player each frame. Pure apart
// from reading the collider BVH through `cast`.
//
// Towers: their ground-floor outlines (boxes, chamfered octagons, circles), straight from the
// lot data, so they block even before their meshes are indexed. Everything else solid (walls,
// columns, planters, benches, rails): a fan of horizontal rays at knee and chest height around
// the body. Neighbouring hits on the same surface are joined into wall segments, so a flat wall
// becomes a straight line and the body slides along it exactly; a lone hit (a thin post) is a
// point. Hits closer together than the body's width are always joined, so a gap the body could
// not fit through anyway never lets it squeeze between two hits.

import { BODY_RADIUS } from "./constants";
import type { Obstacle } from "./slide";
import { type Lot, LOTS, lotPoint } from "../world/city";

export type Cast = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number) => number;

/** Probe heights above the feet: knee (benches, planters, low walls) and chest (walls, rails). */
export const PROBE_HEIGHTS = [0.4, 1.3] as const;
/** Rays per probe ring. 32 is a ray every 11.25°: 6 cm apart at body radius. */
export const FAN_RAYS = 32;

const DIRS: [number, number][] = Array.from({ length: FAN_RAYS }, (_, i) => {
  const a = (i / FAN_RAYS) * Math.PI * 2;
  return [Math.sin(a), Math.cos(a)];
});

/** Corner cut of a tower's ground-floor outline, metres (as drawn in world/Buildings.tsx), or 0 for a plain box. */
function chamferOf(lot: Lot): number {
  if (lot.style === "hq") return 7;
  if (lot.style === "chamfer") return Math.min(lot.w, lot.d) * 0.22;
  return 0;
}

/**
 * Tower footprints within `range` of (x, z): the ground-floor outline as drawn, so a
 * chamfered corner does not block like the square it was cut from.
 */
export function towerObstacles(x: number, z: number, range: number): Obstacle[] {
  const out: Obstacle[] = [];
  for (const lot of LOTS) {
    if (Math.hypot(x - lot.x, z - lot.z) > lot.radius + range + 1) continue;
    if (lot.style === "round") {
      out.push({ kind: "circle", x: lot.x, z: lot.z, r: lot.w / 2 });
      continue;
    }
    const c = chamferOf(lot);
    if (c <= 0) {
      out.push({ kind: "box", box: { cx: lot.x, cz: lot.z, hx: lot.w / 2, hz: lot.d / 2, yaw: lot.ry } });
      continue;
    }
    const hw = lot.w / 2;
    const hd = lot.d / 2;
    const pts: [number, number][] = [
      [-hw + c, -hd], [hw - c, -hd], [hw, -hd + c], [hw, hd - c],
      [hw - c, hd], [-hw + c, hd], [-hw, hd - c], [-hw, -hd + c],
    ];
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = lotPoint(lot, pts[i][0], pts[i][1]);
      const q = pts[(i + 1) % pts.length];
      const [bx, bz] = lotPoint(lot, q[0], q[1]);
      out.push({ kind: "segment", ax, az, bx, bz });
    }
  }
  return out;
}

const hx = new Float64Array(FAN_RAYS);
const hz = new Float64Array(FAN_RAYS);
const hit = new Uint8Array(FAN_RAYS);
/** Hits within this of a straight line through their neighbours are on one flat surface. */
const FLAT = 2e-3;

/** Distance from point k to the line through points a and b. */
function offLine(a: number, b: number, k: number): number {
  const ex = hx[b] - hx[a];
  const ez = hz[b] - hz[a];
  const len = Math.hypot(ex, ez);
  if (len < 1e-9) return Math.hypot(hx[k] - hx[a], hz[k] - hz[a]);
  return Math.abs((hx[k] - hx[a]) * ez - (hz[k] - hz[a]) * ex) / len;
}

/**
 * Solid surfaces around (x, y, z) found by ray fans: runs of neighbouring hits become wall
 * segments (one segment per flat stretch, so a straight wall has no vertices along it), lone
 * hits become points.
 */
export function probedObstacles(x: number, y: number, z: number, range: number, cast: Cast, joinGap = 2 * BODY_RADIUS): Obstacle[] {
  const out: Obstacle[] = [];
  const joined = (i: number) => {
    const j = (i + 1) % FAN_RAYS;
    return hit[i] === 1 && hit[j] === 1 && Math.hypot(hx[j] - hx[i], hz[j] - hz[i]) < joinGap;
  };
  for (const h of PROBE_HEIGHTS) {
    let count = 0;
    for (let i = 0; i < FAN_RAYS; i++) {
      const [dx, dz] = DIRS[i];
      const t = cast(x, y + h, z, dx, 0, dz, range);
      hit[i] = t < range ? 1 : 0;
      if (hit[i]) {
        count++;
        hx[i] = x + dx * t;
        hz[i] = z + dz * t;
      }
    }
    if (count === 0) continue;
    // Start where a run begins (a hit not joined to the one before it), so runs never wrap.
    let start = -1;
    for (let i = 0; i < FAN_RAYS; i++) {
      if (hit[i] && !joined((i + FAN_RAYS - 1) % FAN_RAYS)) {
        start = i;
        break;
      }
    }
    const closed = start < 0; // every neighbour joined: a ring all the way round
    if (closed) start = 0;
    let i = start;
    for (let visited = 0; visited < FAN_RAYS; ) {
      if (!hit[i]) {
        i = (i + 1) % FAN_RAYS;
        visited++;
        continue;
      }
      // A run from i: follow the joins.
      let a = i;
      let end = i;
      let steps = 0;
      while (joined(end) && steps < FAN_RAYS - 1 && (closed || (end + 1) % FAN_RAYS !== start)) {
        const next = (end + 1) % FAN_RAYS;
        // Still flat from a through next? Then extend; else close this piece at `end`.
        let flat = true;
        for (let k = (a + 1) % FAN_RAYS; k !== next; k = (k + 1) % FAN_RAYS) {
          if (offLine(a, next, k) > FLAT) {
            flat = false;
            break;
          }
        }
        if (!flat) {
          out.push({ kind: "segment", ax: hx[a], az: hz[a], bx: hx[end], bz: hz[end] });
          a = end;
        }
        end = next;
        steps++;
      }
      if (end === a) out.push({ kind: "circle", x: hx[a], z: hz[a], r: 0 });
      else out.push({ kind: "segment", ax: hx[a], az: hz[a], bx: hx[end], bz: hz[end] });
      const covered = steps + 1;
      visited += covered;
      i = (end + 1) % FAN_RAYS;
      if (closed && steps >= FAN_RAYS - 1) break;
    }
  }
  return out;
}

/** Everything outdoors the body could touch within `range` of (x, z). */
export function outdoorObstacles(x: number, y: number, z: number, range: number, cast: Cast): Obstacle[] {
  return [...towerObstacles(x, z, range), ...probedObstacles(x, y, z, range, cast)];
}
