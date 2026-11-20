// Smart guides: snapping a moved or resized box to the edges and centres of its siblings and its
// parent, with the guide lines to draw and the gaps (in pixels) to its nearest neighbours.
// Pure; boxes are axis-aligned on the page, the threshold is in page units (6 screen px / zoom).

import type { Box } from "./geom";

/** A guide line on the page, from (x1, y1) to (x2, y2). */
export type Guide = { x1: number; y1: number; x2: number; y2: number };
/** A gap between the moved box and a neighbour: the line to draw and the distance to show. */
export type Gap = { x1: number; y1: number; x2: number; y2: number; value: number };
export type SnapResult = { dx: number; dy: number; guides: Guide[]; gaps: Gap[] };

export const SNAP_PX = 6;

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];
const EPS = 0.01;

/** The smallest shift (within `threshold`) that lines one of `mine` up with one of `theirs`. */
function best(mine: number[], theirs: number[], threshold: number): number | null {
  let out: number | null = null;
  for (const m of mine)
    for (const t of theirs) {
      const d = t - m;
      if (Math.abs(d) <= threshold && (out === null || Math.abs(d) < Math.abs(out))) out = d;
    }
  return out;
}

/** The guide lines for every edge or centre of `b` that lines up with one of `others`. */
export function guidesFor(b: Box, others: Box[], axes: { x: boolean; y: boolean } = { x: true, y: true }): Guide[] {
  const out: Guide[] = [];
  const seen = new Set<string>();
  for (const o of others) {
    if (axes.x)
      for (const m of xs(b))
        for (const t of xs(o))
          if (Math.abs(m - t) < EPS) {
            const key = `x${Math.round(t * 100)}`;
            const y1 = Math.min(b.y, o.y);
            const y2 = Math.max(b.y + b.h, o.y + o.h);
            mergeGuide(out, seen, key, { x1: t, y1, x2: t, y2 }, "v");
          }
    if (axes.y)
      for (const m of ys(b))
        for (const t of ys(o))
          if (Math.abs(m - t) < EPS) {
            const key = `y${Math.round(t * 100)}`;
            const x1 = Math.min(b.x, o.x);
            const x2 = Math.max(b.x + b.w, o.x + o.w);
            mergeGuide(out, seen, key, { x1, y1: t, x2, y2: t }, "h");
          }
  }
  return out;
}

function mergeGuide(out: Guide[], seen: Set<string>, key: string, g: Guide, dir: "v" | "h") {
  if (!seen.has(key)) {
    seen.add(key);
    out.push(g);
    return;
  }
  const at = out.find((o) => (dir === "v" ? o.x1 === g.x1 && o.x2 === g.x2 : o.y1 === g.y1 && o.y2 === g.y2));
  if (!at) return;
  if (dir === "v") {
    at.y1 = Math.min(at.y1, g.y1);
    at.y2 = Math.max(at.y2, g.y2);
  } else {
    at.x1 = Math.min(at.x1, g.x1);
    at.x2 = Math.max(at.x2, g.x2);
  }
}

/** The gaps from `b` to its nearest neighbour on each side (neighbours overlapping on the other axis). */
export function gapsFor(b: Box, others: Box[]): Gap[] {
  const out: Gap[] = [];
  let left: Box | null = null;
  let right: Box | null = null;
  let up: Box | null = null;
  let down: Box | null = null;
  const vOverlap = (o: Box) => o.y < b.y + b.h && b.y < o.y + o.h;
  const hOverlap = (o: Box) => o.x < b.x + b.w && b.x < o.x + o.w;
  for (const o of others) {
    if (vOverlap(o)) {
      if (o.x + o.w <= b.x + EPS && (!left || o.x + o.w > left.x + left.w)) left = o;
      if (o.x >= b.x + b.w - EPS && (!right || o.x < right.x)) right = o;
    }
    if (hOverlap(o)) {
      if (o.y + o.h <= b.y + EPS && (!up || o.y + o.h > up.y + up.h)) up = o;
      if (o.y >= b.y + b.h - EPS && (!down || o.y < down.y)) down = o;
    }
  }
  const midY = (o: Box) => (Math.max(b.y, o.y) + Math.min(b.y + b.h, o.y + o.h)) / 2;
  const midX = (o: Box) => (Math.max(b.x, o.x) + Math.min(b.x + b.w, o.x + o.w)) / 2;
  const round = (v: number) => Math.round(v * 100) / 100;
  if (left) out.push({ x1: left.x + left.w, y1: midY(left), x2: b.x, y2: midY(left), value: round(b.x - (left.x + left.w)) });
  if (right) out.push({ x1: b.x + b.w, y1: midY(right), x2: right.x, y2: midY(right), value: round(right.x - (b.x + b.w)) });
  if (up) out.push({ x1: midX(up), y1: up.y + up.h, x2: midX(up), y2: b.y, value: round(b.y - (up.y + up.h)) });
  if (down) out.push({ x1: midX(down), y1: b.y + b.h, x2: midX(down), y2: down.y, value: round(down.y - (b.y + b.h)) });
  return out.filter((g) => g.value > 0);
}

/**
 * Snaps a moved box: the shift to add to the move so an edge or centre lines up with a sibling or
 * the parent (within `threshold`), the guides, and the gaps to the neighbours after the shift.
 * `parent` (when given) snaps edges and centre too but is left out of the gaps.
 */
export function snapMove(moving: Box, siblings: Box[], parent: Box | null, threshold: number, axes = { x: true, y: true }): SnapResult {
  const all = parent ? [...siblings, parent] : siblings;
  const dx = axes.x ? (best(xs(moving), all.flatMap(xs), threshold) ?? 0) : 0;
  const dy = axes.y ? (best(ys(moving), all.flatMap(ys), threshold) ?? 0) : 0;
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, guides: guidesFor(moved, all, axes), gaps: gapsFor(moved, siblings) };
}

export type Edges = { left: boolean; right: boolean; top: boolean; bottom: boolean };

/** Snaps the sides a resize moves (only those) to siblings and the parent. */
export function snapResize(box: Box, edges: Edges, siblings: Box[], parent: Box | null, threshold: number): { box: Box; guides: Guide[] } {
  const all = parent ? [...siblings, parent] : siblings;
  const tx = all.flatMap(xs);
  const ty = all.flatMap(ys);
  const out = { ...box };
  if (edges.left) {
    const d = best([box.x], tx, threshold);
    if (d !== null) {
      out.x += d;
      out.w -= d;
    }
  } else if (edges.right) {
    const d = best([box.x + box.w], tx, threshold);
    if (d !== null) out.w += d;
  }
  if (edges.top) {
    const d = best([box.y], ty, threshold);
    if (d !== null) {
      out.y += d;
      out.h -= d;
    }
  } else if (edges.bottom) {
    const d = best([box.y + box.h], ty, threshold);
    if (d !== null) out.h += d;
  }
  // Guides only for the sides that moved.
  const guides = guidesFor(out, all, { x: edges.left || edges.right, y: edges.top || edges.bottom }).filter((g) =>
    g.x1 === g.x2 ? (edges.left && Math.abs(g.x1 - out.x) < EPS) || (edges.right && Math.abs(g.x1 - (out.x + out.w)) < EPS) : (edges.top && Math.abs(g.y1 - out.y) < EPS) || (edges.bottom && Math.abs(g.y1 - (out.y + out.h)) < EPS),
  );
  return { box: out, guides };
}

/**
 * Option-hover measuring (as in Figma): the distances between the selection's box `a` and the
 * hovered layer's box `b`. Inside one another: from each side to the matching side. Apart: the
 * gap on each axis where they do not overlap. Overlapping: between matching edges.
 */
export function distances(a: Box, b: Box): Gap[] {
  const out: Gap[] = [];
  const round = (v: number) => Math.round(v * 100) / 100;
  const ax2 = a.x + a.w;
  const ay2 = a.y + a.h;
  const bx2 = b.x + b.w;
  const by2 = b.y + b.h;
  const cy = a.y + a.h / 2;
  const cx = a.x + a.w / 2;
  const inside = (p: Box, q: Box) => p.x >= q.x - EPS && p.y >= q.y - EPS && p.x + p.w <= q.x + q.w + EPS && p.y + p.h <= q.y + q.h + EPS;
  const push = (x1: number, y1: number, x2: number, y2: number) => {
    const value = round(Math.hypot(x2 - x1, y2 - y1));
    if (value > 0.005) out.push({ x1, y1, x2, y2, value });
  };
  if (inside(a, b) || inside(b, a)) {
    const [i, o] = inside(a, b) ? [a, b] : [b, a];
    const mx = i.x + i.w / 2;
    const my = i.y + i.h / 2;
    push(o.x, my, i.x, my);
    push(i.x + i.w, my, o.x + o.w, my);
    push(mx, o.y, mx, i.y);
    push(mx, i.y + i.h, mx, o.y + o.h);
    return out;
  }
  const overlapX = a.x < bx2 && b.x < ax2;
  const overlapY = a.y < by2 && b.y < ay2;
  // Where a horizontal line runs: through the shared band, else through a's middle.
  const yLine = overlapY ? (Math.max(a.y, b.y) + Math.min(ay2, by2)) / 2 : cy;
  const xLine = overlapX ? (Math.max(a.x, b.x) + Math.min(ax2, bx2)) / 2 : cx;
  if (!overlapX) {
    if (ax2 <= b.x) push(ax2, yLine, b.x, yLine);
    else push(bx2, yLine, a.x, yLine);
  }
  if (!overlapY) {
    if (ay2 <= b.y) push(xLine, ay2, xLine, b.y);
    else push(xLine, by2, xLine, a.y);
  }
  if (overlapX && overlapY) {
    push(Math.min(a.x, b.x), yLine, Math.max(a.x, b.x), yLine);
    push(Math.min(ax2, bx2), yLine, Math.max(ax2, bx2), yLine);
    push(xLine, Math.min(a.y, b.y), xLine, Math.max(a.y, b.y));
    push(xLine, Math.min(ay2, by2), xLine, Math.max(ay2, by2));
  }
  return out;
}
