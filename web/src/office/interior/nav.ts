// Paths for agents walking around a floor. Pure: no React, Three.js or DOM imports.
//
// The floor is rasterised once per layout into a 0.25 m grid of free and blocked cells (the wall
// octagon and every blocker, grown by the agent's clearance as a round body: a cell is blocked
// when its centre is nearer than the clearance to a blocker). `findPath` runs A* over it with
// eight neighbours and no corner cutting, then pulls the path tight (keeps only the corners that
// line of sight needs), so agents walk in straight lines and turn where a person would.

import { boundsOf, distanceToBlocker } from "./footprint";
import { insideOctagon } from "./geom";
import { plateFor } from "./specialFloors";
import type { FloorLayout } from "./types";

/** Grid step and the clearance kept from walls and furniture (a little under the player's). */
export const NAV_STEP = 0.25;
export const NAV_MARGIN = 0.32;

type Grid = { o: number; n: number; blocked: Uint8Array };
export type Point = [number, number];

const grids = new WeakMap<FloorLayout, Map<number, Grid>>();

/** The layout's grid for a clearance (the default, or a wider one for a person's walk). */
function gridOf(layout: FloorLayout, margin = NAV_MARGIN): Grid {
  let byMargin = grids.get(layout);
  if (!byMargin) grids.set(layout, (byMargin = new Map()));
  const hit = byMargin.get(margin);
  if (hit) return hit;
  const plate = plateFor(layout.level);
  const o = -(plate.half + NAV_STEP);
  const n = Math.ceil((2 * -o) / NAV_STEP) + 1;
  const blocked = new Uint8Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = o + i * NAV_STEP;
      const z = o + j * NAV_STEP;
      const inExtension = layout.walkable.extensions.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
      if (!insideOctagon(x, z, margin, plate) && !inExtension) blocked[i * n + j] = 1;
    }
  const clamp = (v: number) => Math.min(Math.max(v, 0), n - 1);
  for (const b of layout.walkable.blockers) {
    const rect = boundsOf(b);
    const i0 = clamp(Math.ceil((rect.x0 - margin - o) / NAV_STEP - 1e-9));
    const i1 = clamp(Math.floor((rect.x1 + margin - o) / NAV_STEP + 1e-9));
    const j0 = clamp(Math.ceil((rect.z0 - margin - o) / NAV_STEP - 1e-9));
    const j1 = clamp(Math.floor((rect.z1 + margin - o) / NAV_STEP + 1e-9));
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) if (distanceToBlocker(b, o + i * NAV_STEP, o + j * NAV_STEP) < margin) blocked[i * n + j] = 1;
  }
  const grid = { o, n, blocked };
  byMargin.set(margin, grid);
  return grid;
}

const cellOf = (g: Grid, p: Point): [number, number] => [Math.round((p[0] - g.o) / NAV_STEP), Math.round((p[1] - g.o) / NAV_STEP)];
const free = (g: Grid, i: number, j: number) => i >= 0 && j >= 0 && i < g.n && j < g.n && !g.blocked[i * g.n + j];

/** The free cell nearest to a point, searching outward a few rings, or null. */
function nearestFree(g: Grid, p: Point): [number, number] | null {
  const [ci, cj] = cellOf(g, p);
  if (free(g, ci, cj)) return [ci, cj];
  for (let r = 1; r <= 6; r++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(g, ci + di, cj + dj)) continue;
        const d = di * di + dj * dj;
        if (d < bestD) {
          bestD = d;
          best = [ci + di, cj + dj];
        }
      }
    if (best) return best;
  }
  return null;
}

/** True when the straight segment a-b stays on free cells (sampled every half step). */
export function clearLine(layout: FloorLayout, a: Point, b: Point, margin = NAV_MARGIN): boolean {
  const g = gridOf(layout, margin);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(1, Math.ceil(len / (NAV_STEP * 0.5)));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const [i, j] = cellOf(g, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (!free(g, i, j)) return false;
  }
  return true;
}

/** A small binary heap of cell indices keyed by f-score. */
class Heap {
  private items: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, key: number) {
    const a = this.items;
    const k = this.keys;
    a.push(item);
    k.push(key);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [a[p], a[i]] = [a[i], a[p]];
      [k[p], k[i]] = [k[i], k[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const k = this.keys;
    const top = a[0];
    const lastItem = a.pop()!;
    const lastKey = k.pop()!;
    if (a.length) {
      a[0] = lastItem;
      k[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && k[l] < k[m]) m = l;
        if (r < a.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        [k[m], k[i]] = [k[i], k[m]];
        i = m;
      }
    }
    return top;
  }
}

const NEIGHBOURS: readonly [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/**
 * A walking path from `from` to `to` on a floor: the first point is `from`, the last is `to`, and
 * every leg between them is clear. Null when no path exists.
 */
export function findPath(layout: FloorLayout, from: Point, to: Point, margin = NAV_MARGIN): Point[] | null {
  const g = gridOf(layout, margin);
  const s = nearestFree(g, from);
  const t = nearestFree(g, to);
  if (!s || !t) return null;
  const n = g.n;
  const start = s[0] * n + s[1];
  const goal = t[0] * n + t[1];
  const cost = new Float32Array(n * n).fill(Infinity);
  const came = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - t[0]);
    const dy = Math.abs(j - t[1]);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const open = new Heap();
  cost[start] = 0;
  open.push(start, h(s[0], s[1]));
  let found = false;
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = Math.floor(cur / n);
    const cj = cur % n;
    for (const [di, dj, w] of NEIGHBOURS) {
      const ni = ci + di;
      const nj = cj + dj;
      if (!free(g, ni, nj)) continue;
      // No cutting corners: a diagonal step needs both of its sides free.
      if (di && dj && (!free(g, ci + di, cj) || !free(g, ci, cj + dj))) continue;
      const nk = ni * n + nj;
      const c = cost[cur] + w;
      if (c < cost[nk]) {
        cost[nk] = c;
        came[nk] = cur;
        open.push(nk, c + h(ni, nj));
      }
    }
  }
  if (!found) return null;

  const cells: Point[] = [];
  for (let k = goal; k !== -1; k = came[k]) cells.push([g.o + Math.floor(k / n) * NAV_STEP, g.o + (k % n) * NAV_STEP]);
  cells.reverse();
  const raw: Point[] = [from, ...cells.slice(1, -1), to];

  // Pull the path tight: from each kept point, jump to the farthest point still in sight.
  const out: Point[] = [raw[0]];
  let i = 0;
  while (i < raw.length - 1) {
    let j = raw.length - 1;
    while (j > i + 1 && !clearLine(layout, raw[i], raw[j], margin)) j--;
    out.push(raw[j]);
    i = j;
  }
  return out;
}

/**
 * A path with its corners rounded, for a person walking it: each turn becomes a short curve
 * (a quadratic arc from `radius` before the corner to `radius` after, never more than 0.45 of
 * either leg), kept only where it stays clear at the default clearance. The ends are unchanged.
 */
export function roundCorners(layout: FloorLayout, path: readonly Point[], radius = 0.7, steps = 5): Point[] {
  if (path.length < 3) return [...path];
  const out: Point[] = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const [ax, az] = out[out.length - 1];
    const [cx, cz] = path[i];
    const [bx, bz] = path[i + 1];
    const inLen = Math.hypot(cx - ax, cz - az);
    const outLen = Math.hypot(bx - cx, bz - cz);
    const r = Math.min(radius, inLen * 0.45, outLen * 0.45);
    if (r < 0.05) {
      out.push(path[i]);
      continue;
    }
    const p0: Point = [cx + ((ax - cx) / inLen) * r, cz + ((az - cz) / inLen) * r];
    const p2: Point = [cx + ((bx - cx) / outLen) * r, cz + ((bz - cz) / outLen) * r];
    const arc: Point[] = [p0];
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      arc.push([u * u * p0[0] + 2 * u * t * cx + t * t * p2[0], u * u * p0[1] + 2 * u * t * cz + t * t * p2[1]]);
    }
    arc.push(p2);
    let ok = true;
    for (let k = 0; k < arc.length - 1 && ok; k++) ok = clearLine(layout, arc[k], arc[k + 1]);
    if (ok) out.push(...arc);
    else out.push(path[i]);
  }
  out.push(path[path.length - 1]);
  return out;
}
