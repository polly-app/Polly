// Plane geometry for the design editor: points, boxes and 2D affine matrices, and where a node sits
// on its page (its world matrix through rotated ancestors). Pure.
//
// A node's box is in its parent's space: x and y from the parent's top-left, w and h unrotated;
// the node turns by `rotation` degrees about its centre. A `BoxOf` gives that box for an id: from
// the document for absolutely placed nodes, from the measured DOM for nodes in auto layout or with
// hug sizing (the editor's `liveBoxes`).

import type { DesignDoc } from "../../shared/design/types";

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
export type BoxOf = (id: string) => Box;

/** [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (the CSS / SVG convention). */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
export const RAD = Math.PI / 180;

export function mul(m: Mat, n: Mat): Mat {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

export const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
export function rotate(deg: number): Mat {
  const r = deg * RAD;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

export const apply = (m: Mat, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

/**
 * The matrix of a box turned about its centre (and mirrored there, after the turn, as CSS
 * `rotate() scale()` does): local (0..w, 0..h) to the parent's space.
 */
export function boxMatrix(b: Box, rotation: number, flipX = false, flipY = false): Mat {
  if (!rotation && !flipX && !flipY) return translate(b.x, b.y);
  let m = mul(translate(b.x + b.w / 2, b.y + b.h / 2), rotate(rotation));
  if (flipX || flipY) m = mul(m, [flipX ? -1 : 1, 0, 0, flipY ? -1 : 1, 0, 0]);
  return mul(m, translate(-b.w / 2, -b.h / 2));
}

const flipsOf = (n: DesignDoc["nodes"][string]): [boolean, boolean] => (n.type === "group" ? [false, false] : [!!n.flipX, !!n.flipY]);

/** Local space of a node to page space, through every ancestor (rotations and flips). */
export function worldMatrix(doc: DesignDoc, id: string, boxOf: BoxOf): Mat {
  const chain: string[] = [];
  for (let at: string | undefined = id; at && doc.nodes[at]; at = doc.nodes[at].parent) chain.unshift(at);
  let m = IDENTITY;
  for (const n of chain) m = mul(m, boxMatrix(boxOf(n), doc.nodes[n].rotation, ...flipsOf(doc.nodes[n])));
  return m;
}

/** A matrix's turn in degrees (of its x axis). */
export const angleOf = (m: Mat) => Math.atan2(m[1], m[0]) / RAD;
/** Whether a matrix mirrors (its determinant is negative). */
export const mirrors = (m: Mat) => m[0] * m[3] - m[1] * m[2] < 0;

/** The matrix of a node's parent space (identity for a top-level node). */
export function parentMatrix(doc: DesignDoc, id: string, boxOf: BoxOf): Mat {
  const parent = doc.nodes[id]?.parent;
  return parent && doc.nodes[parent] ? worldMatrix(doc, parent, boxOf) : IDENTITY;
}

/** The four corners of a node on the page: top-left, top-right, bottom-right, bottom-left. */
export function worldCorners(doc: DesignDoc, id: string, boxOf: BoxOf): Point[] {
  // A node's own flip mirrors about its centre, so its outline (and handle order) ignores it.
  const parent = doc.nodes[id]?.parent;
  const b = boxOf(id);
  const m = mul(parent && doc.nodes[parent] ? worldMatrix(doc, parent, boxOf) : IDENTITY, boxMatrix(b, doc.nodes[id]?.rotation ?? 0));
  return [apply(m, { x: 0, y: 0 }), apply(m, { x: b.w, y: 0 }), apply(m, { x: b.w, y: b.h }), apply(m, { x: 0, y: b.h })];
}

export function boundsOf(points: Point[]): Box {
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A node's axis-aligned box on the page. */
export const worldBox = (doc: DesignDoc, id: string, boxOf: BoxOf): Box => boundsOf(worldCorners(doc, id, boxOf));

export function union(boxes: Box[]): Box {
  return boundsOf(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }]));
}

export const contains = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
export const intersects = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const centre = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** A box from two corners in any order. */
export function boxFrom(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** The document's own boxes (no measuring): right for absolutely placed, fixed-size nodes. */
export const docBoxes =
  (doc: DesignDoc): BoxOf =>
  (id) => {
    const n = doc.nodes[id];
    return n ? { x: n.x, y: n.y, w: n.w, h: n.h } : { x: 0, y: 0, w: 0, h: 0 };
  };

/** Rounds to 1/100 px, the precision the editor writes. */
export const r2 = (v: number) => {
  const out = Math.round(v * 100) / 100;
  return out === 0 ? 0 : out;
};
