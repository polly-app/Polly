// Where the selection box and its handles are, on the page and on screen. Shared by the overlay
// (drawing them) and the canvas (hit-testing them).

import { inFlow } from "../../shared/design/style";
import type { LineNode } from "../../shared/design/types";
import { type Camera, toScreen } from "./camera";
import type { Controller } from "./controller";
import { apply, boundsOf, type Point } from "./geom";
import { roots } from "./hit";
import { type Handle, lineEnds } from "./transform";

export type SelectionGeometry = {
  /** The selection's corners on the page: nw, ne, se, sw (turned with a single layer's rotation). */
  corners: Point[];
  /** One layer selected: its id (its own box); several: null (their joint box). */
  single: string | null;
  /** A single line: its two ends on the page (it gets end handles instead of a box). */
  line: [Point, Point] | null;
  /** The size to show under the box. */
  w: number;
  h: number;
  /** Whether the selection can be resized and turned (unlocked, not in a read-only file). */
  editable: boolean;
};

export function selectionGeometry(ctl: Controller): SelectionGeometry | null {
  const doc = ctl.doc;
  const ids = roots(doc, ctl.state.selection).filter((id) => doc.nodes[id]?.visible !== false || true);
  if (!ids.length) return null;
  const editable = !ctl.state.readOnly && ids.every((id) => !doc.nodes[id].locked);
  if (ids.length === 1) {
    const id = ids[0];
    const n = doc.nodes[id];
    if (n.type === "line") {
      const pm = ctl.parentMatrix(id);
      const b = ctl.boxOf(id);
      const [a, z] = lineEnds({ ...n, ...b, rotation: n.rotation } as LineNode);
      const ends: [Point, Point] = [apply(pm, a), apply(pm, z)];
      return { corners: ctl.corners(id), single: id, line: ends, w: b.w, h: 0, editable };
    }
    const b = ctl.boxOf(id);
    return { corners: ctl.corners(id), single: id, line: null, w: b.w, h: b.h, editable };
  }
  const box = boundsOf(ids.flatMap((id) => ctl.corners(id)));
  return {
    corners: [
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x + box.w, y: box.y + box.h },
      { x: box.x, y: box.y + box.h },
    ],
    single: null,
    line: null,
    w: box.w,
    h: box.h,
    editable,
  };
}

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The eight handles on screen. Edge handles are left out when the box is small on screen. */
export function handlePoints(geo: SelectionGeometry, cam: Camera): { handle: Handle; at: Point }[] {
  const s = geo.corners.map((p) => toScreen(cam, p));
  const out: { handle: Handle; at: Point }[] = [
    { handle: "nw", at: s[0] },
    { handle: "ne", at: s[1] },
    { handle: "se", at: s[2] },
    { handle: "sw", at: s[3] },
  ];
  const wide = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y) > 28;
  const tall = Math.hypot(s[3].x - s[0].x, s[3].y - s[0].y) > 28;
  if (wide) out.push({ handle: "n", at: mid(s[0], s[1]) }, { handle: "s", at: mid(s[2], s[3]) });
  if (tall) out.push({ handle: "e", at: mid(s[1], s[2]) }, { handle: "w", at: mid(s[3], s[0]) });
  return out;
}

export type HandleHit = { kind: "resize"; handle: Handle } | { kind: "rotate" } | { kind: "end"; end: 0 | 1 };

/** What a screen point grabs on the selection: a handle, a line end, or the turning zone. */
export function hitHandle(geo: SelectionGeometry, cam: Camera, p: Point): HandleHit | null {
  if (!geo.editable) return null;
  if (geo.line) {
    for (const end of [0, 1] as const) {
      const s = toScreen(cam, geo.line[end]);
      if (Math.hypot(s.x - p.x, s.y - p.y) <= 7) return { kind: "end", end };
    }
    return null;
  }
  for (const h of handlePoints(geo, cam)) if (Math.abs(h.at.x - p.x) <= 6 && Math.abs(h.at.y - p.y) <= 6) return { kind: "resize", handle: h.handle };
  // Outside a corner, within 22 px: turn.
  const s = geo.corners.map((c) => toScreen(cam, c));
  if (insidePolygon(s, p)) return null;
  for (const c of s) {
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d > 4 && d <= 22) return { kind: "rotate" };
  }
  return null;
}

export function insidePolygon(poly: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}

/** The resize cursor for a handle, turned with the box. */
export function handleCursor(h: Handle, rotation: number): string {
  const base: Record<Handle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
  const a = (((base[h] + rotation) % 180) + 180) % 180;
  const steps = ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"];
  return steps[Math.round(a / 45) % 4];
}

/** Whether every selected layer sits in an auto-layout flow (moving them reorders). */
export function allInFlow(ctl: Controller, ids: string[]): boolean {
  const doc = ctl.doc;
  return ids.length > 0 && ids.every((id) => inFlow(doc.nodes[id], doc.nodes[doc.nodes[id].parent]));
}
