// The primitives the furniture kit builds its pieces from (furnitureKit.ts, gameRoomKit.ts): a
// part painted in one palette colour (its colour picks its surface, see `surfaceOfRole`), boxes
// with rounded edges, legs, flat polygons and profiles swept along a line. Three.js geometry only.

import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Surface } from "./surfaces";

export type Span = readonly [number, number];

/**
 * Gives every vertex of a geometry one colour. With `surface`, the part is drawn with that surface
 * whatever its colour (a tone of a palette colour, such as one board of a lane); without it, the
 * colour must be a palette entry and its role picks the surface.
 */
export function paint(g: BufferGeometry, c: Color, surface?: Surface): BufferGeometry {
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.userData.color = c;
  if (surface) g.userData.surface = surface;
  else delete g.userData.surface;
  return g;
}

/**
 * A box given by its three extents (x, y, z ranges). Boxes at least 3 cm in every direction get
 * rounded edges (a radius of up to 1.5 cm); thinner ones stay sharp (12 triangles).
 */
export function cube(c: Color, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span, surface?: Surface): BufferGeometry {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const min = Math.min(w, h, d);
  const g = min >= 0.03 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.015, min * 0.3)) : new BoxGeometry(w, h, d);
  return paint(g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), c, surface);
}

/** A sharp box (12 triangles) whatever its size. */
export function slab(c: Color, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span, surface?: Surface): BufferGeometry {
  return paint(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), c, surface);
}

/** Four square legs at the corners of a w x d top, `inset` from the edge, `leg` wide, up to `top`. */
export function legs(c: Color, w: number, d: number, top: number, leg: number, inset: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (w / 2 - inset - leg / 2);
      const cz = sz * (d / 2 - inset - leg / 2);
      out.push(cube(c, [cx - leg / 2, cx + leg / 2], [0, top], [cz - leg / 2, cz + leg / 2]));
    }
  }
  return out;
}

/**
 * A flat polygon lying at height `y`, facing up: [x, z] points in order round it (either way
 * round), fanned from the first, so it must be convex.
 */
export function flat(c: Color, pts: readonly (readonly [number, number])[], y: number, surface?: Surface): BufferGeometry {
  // Counter-clockwise seen from above (+y) means clockwise in (x, z): fix the winding to face up.
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    area += ax * bz - bx * az;
  }
  const p = area > 0 ? [...pts].reverse() : [...pts];
  const pos: number[] = [];
  for (let i = 1; i < p.length - 1; i++) pos.push(p[0][0], y, p[0][1], p[i][0], y, p[i][1], p[i + 1][0], y, p[i + 1][1]);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("uv", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return paint(g, c, surface);
}

/**
 * A profile swept straight along z from `z0` to `z1`: `pts` are [x, y] points of an open polyline,
 * each segment becoming one flat strip. The strips face the side the polyline turns away from
 * when walked in order with +z pointing away from the viewer (a trough walked left to right faces
 * up), with flat normals.
 */
export function sweep(c: Color, pts: readonly (readonly [number, number])[], z0: number, z1: number, surface?: Surface): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    // Normal of the segment: its direction turned a quarter to the left, (-dy, dx).
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / l;
    const ny = (bx - ax) / l;
    // Two triangles, wound counter-clockwise seen from the normal's side.
    const quad = [
      [ax, ay, z1], [bx, by, z1], [bx, by, z0],
      [ax, ay, z1], [bx, by, z0], [ax, ay, z0],
    ];
    for (const v of quad) {
      pos.push(...v);
      nor.push(nx, ny, 0);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return paint(g, c, surface);
}
