// Geometry toolkit for the towers. Two ways to build:
//  - Mesher: extruded footprints (walls, caps, rings) with custom per-vertex attributes, used
//    for the curtain wall, forecourts, parapets and anything that follows a tower's outline.
//  - Kit: boxes, cylinders and spheres placed in the tower's own frame, used for everything
//    that stands on it: rooftop plant, cranes, masts, canopies, planters, lamps. It also collects
//    the plants in its planters (`plant`), which the planting system draws as instanced foliage.

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  RingGeometry,
  ShapeUtils,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Lot } from "./city";

export type Pt = readonly [number, number];
export type Values = Record<string, readonly number[]>;

// ---------------------------------------------------------------------------
// Footprints

export const rect = (w: number, d: number, ox = 0, oz = 0): Pt[] => [
  [ox - w / 2, oz - d / 2],
  [ox + w / 2, oz - d / 2],
  [ox + w / 2, oz + d / 2],
  [ox - w / 2, oz + d / 2],
];

export const chamfer = (w: number, d: number, c: number, ox = 0, oz = 0): Pt[] => {
  const x = w / 2;
  const z = d / 2;
  const pts: Pt[] = [
    [-x + c, -z], [x - c, -z], [x, -z + c], [x, z - c],
    [x - c, z], [-x + c, z], [-x, z - c], [-x, -z + c],
  ];
  return pts.map((p) => [p[0] + ox, p[1] + oz] as const);
};

export const circle = (r: number, n: number): Pt[] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r] as const);

export function bounds(poly: Pt[]) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

function centroid(poly: Pt[]): Pt {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0];
    z += p[1];
  }
  return [x / poly.length, z / poly.length];
}

/** Outward unit normal of edge i (from vertex i to i+1) of a convex polygon. */
export function edgeNormal(poly: Pt[], i: number): Pt {
  const a = poly[i];
  const b = poly[(i + 1) % poly.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let nx = (b[1] - a[1]) / len;
  let nz = -(b[0] - a[0]) / len;
  const c = centroid(poly);
  if (nx * ((a[0] + b[0]) / 2 - c[0]) + nz * ((a[1] + b[1]) / 2 - c[1]) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return [nx, nz];
}

/** Grows (or, with negative m, shrinks) a convex polygon: every edge moves out by exactly m. */
export function offset(poly: Pt[], m: number): Pt[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const n1 = edgeNormal(poly, (i - 1 + n) % n);
    const n2 = edgeNormal(poly, i);
    const k = m / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k] as const;
  });
}

// ---------------------------------------------------------------------------
// Tower frame

/** A tower's local frame: y up from its base, front along +z, rotated and placed on its lot. */
export class Frame {
  readonly matrix: Matrix4;
  private cos: number;
  private sin: number;
  constructor(private lot: Lot) {
    this.cos = Math.cos(lot.ry);
    this.sin = Math.sin(lot.ry);
    this.matrix = new Matrix4().makeRotationY(lot.ry).setPosition(lot.x, lot.baseY, lot.z);
  }
  point(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(this.lot.x + this.cos * x + this.sin * z, this.lot.baseY + y, this.lot.z - this.sin * x + this.cos * z);
  }
  dir(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(this.cos * x + this.sin * z, y, -this.sin * x + this.cos * z).normalize();
  }
}

// ---------------------------------------------------------------------------
// Mesher: extrusions with custom attributes

export class Mesher {
  private pos: number[] = [];
  private nrm: number[] = [];
  private idx: number[] = [];
  private extra: Record<string, number[]> = {};
  private count = 0;
  private a = new Vector3();
  private b = new Vector3();
  private c = new Vector3();

  constructor(private sizes: Record<string, number>) {
    for (const k of Object.keys(sizes)) this.extra[k] = [];
  }

  vert(p: Vector3, n: Vector3, values: Values): number {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    for (const k of Object.keys(this.sizes)) this.extra[k].push(...values[k]);
    return this.count++;
  }

  /** Adds a triangle, flipping its winding if needed so it faces along `facing`. */
  tri(i: number, j: number, k: number, facing: Vector3) {
    const P = this.pos;
    this.a.set(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]);
    this.b.set(P[k * 3] - P[i * 3], P[k * 3 + 1] - P[i * 3 + 1], P[k * 3 + 2] - P[i * 3 + 2]);
    if (this.c.crossVectors(this.a, this.b).dot(facing) >= 0) this.idx.push(i, j, k);
    else this.idx.push(i, k, j);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nrm, 3));
    for (const [k, size] of Object.entries(this.sizes)) g.setAttribute(k, new Float32BufferAttribute(this.extra[k], size));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * A gap cut in one edge of `walls(...)`. `center` is a fraction along the edge (0 to 1), `width`
 * is in metres, and `top` is the height of the gap above the base (the wall continues above it
 * as a header when `top` is below the wall's top).
 */
export type WallOpening = { edge: number; center: number; width: number; top: number };

/**
 * Vertical walls of an extruded footprint. `values(u, y)` gives the extra attributes per vertex.
 * u runs along the wall in whole panels (every wall starts and ends on a mullion) and always
 * increases along cross(up, normal), which the glass shader relies on to orient the rooms
 * behind. `inward` makes the walls face into the footprint (the inside of a parapet).
 * `openings` cut gaps in edges: the piece left of the gap, the piece right of it and a header
 * above it, with u still running continuously along the edge. Without openings the output is
 * exactly what it was before openings existed.
 */
export function walls(
  m: Mesher,
  f: Frame,
  poly: Pt[],
  y0: number,
  y1: number,
  smooth: boolean,
  panelW: number,
  values: (u: number, y: number) => Values,
  inward = false,
  openings?: WallOpening[],
) {
  const n = poly.length;
  const lens = poly.map((p, i) => Math.hypot(poly[(i + 1) % n][0] - p[0], poly[(i + 1) % n][1] - p[1]));
  const perimeter = lens.reduce((s, l) => s + l, 0);
  const roundScale = Math.max(1, Math.round(perimeter / panelW)) / perimeter;
  const c = centroid(poly);
  const sign = inward ? -1 : 1;
  // Winding: does a->b run along cross(up, normal) = (nz, -nx)?
  const n0 = edgeNormal(poly, 0);
  const forward = ((poly[1][0] - poly[0][0]) * n0[1] - (poly[1][1] - poly[0][1]) * n0[0]) * sign >= 0;
  let run = 0;
  const facing = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const len = lens[i];
    const en = edgeNormal(poly, i);
    f.dir(en[0] * sign, 0, en[1] * sign, facing);
    let ua: number;
    let ub: number;
    if (smooth) {
      ua = (forward ? run : perimeter - run) * roundScale;
      ub = (forward ? run + len : perimeter - run - len) * roundScale;
    } else {
      const panels = Math.max(1, Math.round(len / panelW));
      ua = forward ? 0 : panels;
      ub = forward ? panels : 0;
    }
    run += len;
    const opening = openings?.find((o) => o.edge === i);
    if (opening) {
      // An edge with a gap: the same quad, in up to three pieces.
      const s0 = Math.min(Math.max(opening.center * len - opening.width / 2, 0), len);
      const s1 = Math.min(Math.max(opening.center * len + opening.width / 2, 0), len);
      const piece = (sa: number, sb: number, ya: number, yb: number) => {
        const ta = len > 0 ? sa / len : 0;
        const tb = len > 0 ? sb / len : 0;
        const pa: Pt = [a[0] + (b[0] - a[0]) * ta, a[1] + (b[1] - a[1]) * ta];
        const pb: Pt = [a[0] + (b[0] - a[0]) * tb, a[1] + (b[1] - a[1]) * tb];
        const ca = smooth ? f.dir((pa[0] - c[0]) * sign, 0, (pa[1] - c[1]) * sign) : facing;
        const cb = smooth ? f.dir((pb[0] - c[0]) * sign, 0, (pb[1] - c[1]) * sign) : facing;
        const pua = ua + (ub - ua) * ta;
        const pub = ua + (ub - ua) * tb;
        const q00 = m.vert(f.point(pa[0], ya, pa[1]), ca, values(pua, ya));
        const q10 = m.vert(f.point(pb[0], ya, pb[1]), cb, values(pub, ya));
        const q11 = m.vert(f.point(pb[0], yb, pb[1]), cb, values(pub, yb));
        const q01 = m.vert(f.point(pa[0], yb, pa[1]), ca, values(pua, yb));
        m.tri(q00, q10, q11, facing);
        m.tri(q00, q11, q01, facing);
      };
      if (s0 > 0) piece(0, s0, y0, y1);
      if (s1 < len) piece(s1, len, y0, y1);
      if (s1 > s0 && opening.top < y1) piece(s0, s1, Math.max(opening.top, y0), y1);
      continue;
    }
    const na = smooth ? f.dir((a[0] - c[0]) * sign, 0, (a[1] - c[1]) * sign) : facing;
    const nb = smooth ? f.dir((b[0] - c[0]) * sign, 0, (b[1] - c[1]) * sign) : facing;
    const v00 = m.vert(f.point(a[0], y0, a[1]), na, values(ua, y0));
    const v10 = m.vert(f.point(b[0], y0, b[1]), nb, values(ub, y0));
    const v11 = m.vert(f.point(b[0], y1, b[1]), nb, values(ub, y1));
    const v01 = m.vert(f.point(a[0], y1, a[1]), na, values(ua, y1));
    m.tri(v00, v10, v11, facing);
    m.tri(v00, v11, v01, facing);
  }
}

const UP = new Vector3(0, 1, 0);

/** Flat cap over a footprint, facing up. An `inner` footprint cuts a hole (a ring). */
export function cap(m: Mesher, f: Frame, poly: Pt[], y: number, values: (p: Vector3) => Values, inner?: Pt[]) {
  const v2 = (p: Pt) => new Vector2(p[0], p[1]);
  const tris = ShapeUtils.triangulateShape(poly.map(v2), inner ? [inner.map(v2)] : []);
  const ids = [...poly, ...(inner ?? [])].map((p) => {
    const w = f.point(p[0], y, p[1]);
    return m.vert(w, UP, values(w));
  });
  for (const [a, b, c] of tris) m.tri(ids[a], ids[b], ids[c], UP);
}

const colorOf = (c: Color): Values => ({ color: c.toArray() });

/** Solid extrusion: walls in one colour, a roof cap in another. */
export function block(m: Mesher, f: Frame, poly: Pt[], y0: number, y1: number, wall: Color, roof: Color = wall, smooth = false) {
  const w = colorOf(wall);
  const r = colorOf(roof);
  walls(m, f, poly, y0, y1, smooth, 1e6, () => w);
  cap(m, f, poly, y1, () => r);
}

/**
 * A parapet around a footprint: outer face, inner face and a coping on top, open in the middle.
 * `out` and `inn` are how far the faces sit outside and inside the footprint.
 */
export function parapet(m: Mesher, f: Frame, poly: Pt[], y0: number, y1: number, out: number, inn: number, color: Color, smooth = false, inner: Color = color) {
  const o = offset(poly, out);
  const i = offset(poly, -inn);
  const c = colorOf(color);
  const ci = colorOf(inner);
  walls(m, f, o, y0, y1, smooth, 1e6, () => c);
  walls(m, f, i, y0, y1, smooth, 1e6, () => ci, true);
  cap(m, f, o, y1, () => c, i);
}

/** A slim box standing on a wall at c: `hw` either side along e, `depth` out along n. */
export function fin(m: Mesher, f: Frame, c: Pt, e: Pt, n: Pt, hw: number, depth: number, y0: number, y1: number, color: Color) {
  const at = (s: number, t: number): Pt => [c[0] + e[0] * s + n[0] * t, c[1] + e[1] * s + n[1] * t];
  block(m, f, [at(-hw, -0.05), at(hw, -0.05), at(hw, depth), at(-hw, depth)], y0, y1, color);
}

// ---------------------------------------------------------------------------
// Kit: primitives in the tower's frame

type Place = {
  /** Turn about the vertical axis, then tip about x, about the primitive's base point. */
  ry?: number;
  rx?: number;
  rz?: number;
  /** Self-lit (lamps, beacons): goes to the unlit `lights` mesh. */
  light?: boolean;
  /** Cylinders only: leave the ends open (a sheet of water). */
  open?: boolean;
};

/** The planted parts of a planter or bed, drawn as instanced foliage (world/plaza/Planting.tsx). */
export type PlantKind = "hedge" | "shrub" | "bloom" | "grass";
/** One plant: its world transform (unit plant scaled to size) and a tint (petal colour for blooms). */
export type PlantInstance = { kind: PlantKind; matrix: Matrix4; tint: [number, number, number] };

/** Furniture drawn from a real model (world/plaza/PlazaModels.tsx), placed by its world transform. */
export type ModelKind = "bench" | "fountain";
export type ModelInstance = { kind: ModelKind; matrix: Matrix4 };

/**
 * A box with its edges and corners cut at 45° by `r` (44 triangles), standing on its base, indexed
 * like the other primitives: six faces, twelve edge bevels, eight corner facets.
 */
function chamferBox(sx: number, sy: number, sz: number, r: number): BufferGeometry {
  const h = [sx / 2, sy / 2, sz / 2];
  const c = Math.min(r, h[0] * 0.95, h[1] * 0.95, h[2] * 0.95);
  const i = h.map((v) => v - c);
  // The point of face `axis` (sign s) at the corner (sa, sb) of that face.
  const fp = (axis: number, s: number, sa: number, sb: number): number[] => {
    const p = [0, 0, 0];
    p[axis] = s * h[axis];
    p[(axis + 1) % 3] = sa * i[(axis + 1) % 3];
    p[(axis + 2) % 3] = sb * i[(axis + 2) % 3];
    return p;
  };
  const pos: number[] = [];
  const tri = (a: number[], b: number[], d: number[]) => {
    // Wind outward: the triangle's normal points away from the centre.
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = n[0] * (a[0] + b[0] + d[0]) + n[1] * (a[1] + b[1] + d[1]) + n[2] * (a[2] + b[2] + d[2]) >= 0;
    pos.push(...a, ...(out ? b : d), ...(out ? d : b));
  };
  const quad = (a: number[], b: number[], d: number[], e: number[]) => {
    tri(a, b, d);
    tri(a, d, e);
  };
  for (let axis = 0; axis < 3; axis++)
    for (const s of [-1, 1]) quad(fp(axis, s, -1, -1), fp(axis, s, 1, -1), fp(axis, s, 1, 1), fp(axis, s, -1, 1));
  // Edge bevels: between face (a, sa) and face (b, sb), running along the third axis.
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    for (const sa of [-1, 1])
      for (const sb of [-1, 1]) {
        // On face a, axis b is its first in-plane axis; on face b, axis a is its second.
        quad(fp(a, sa, sb, -1), fp(a, sa, sb, 1), fp(b, sb, 1, sa), fp(b, sb, -1, sa));
      }
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) tri(fp(0, x, y, z), fp(1, y, z, x), fp(2, z, x, y));
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return mergeVertices(g).translate(0, sy / 2, 0);
}

export class Kit {
  readonly solid: BufferGeometry[] = [];
  readonly lights: BufferGeometry[] = [];
  readonly plants: PlantInstance[] = [];
  readonly models: ModelInstance[] = [];
  private stack: Matrix4[];
  private m = new Matrix4();
  private t = new Matrix4();

  constructor(frame: Frame) {
    this.stack = [frame.matrix.clone()];
  }

  /** Runs `build` with everything placed relative to (x, y, z), turned by ry. */
  at(x: number, y: number, z: number, ry: number, build: () => void) {
    const top = this.stack[this.stack.length - 1];
    this.stack.push(top.clone().multiply(this.t.makeTranslation(x, y, z)).multiply(this.m.makeRotationY(ry)));
    build();
    this.stack.pop();
  }

  private add(g: BufferGeometry, x: number, y: number, z: number, color: Color, o: Place = {}) {
    const m = this.m.copy(this.stack[this.stack.length - 1]).multiply(this.t.makeTranslation(x, y, z));
    if (o.ry) m.multiply(this.t.makeRotationY(o.ry));
    if (o.rx) m.multiply(this.t.makeRotationX(o.rx));
    if (o.rz) m.multiply(this.t.makeRotationZ(o.rz));
    g.applyMatrix4(m);
    g.deleteAttribute("uv");
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
    g.setAttribute("color", new BufferAttribute(colors, 3));
    (o.light ? this.lights : this.solid).push(g);
  }

  /** A hand-made geometry (with its own normals) placed at (x, y, z), in one colour. */
  shape(g: BufferGeometry, x: number, y: number, z: number, color: Color, o?: Place) {
    this.add(g, x, y, z, color, o);
  }

  /** Box with bevelled edges standing on (x, y, z): stone copings, planters, kerbs. */
  rbox(x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, color: Color, o?: Place) {
    this.add(chamferBox(sx, sy, sz, r), x, y, z, color, o);
  }

  /** A model standing on (x, y, z), turned by ry and scaled by (sx, sy, sz). Drawn elsewhere, not merged. */
  model(kind: ModelKind, x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1) {
    const matrix = this.stack[this.stack.length - 1]
      .clone()
      .multiply(this.t.makeTranslation(x, y, z))
      .multiply(this.t.makeRotationY(ry))
      .multiply(this.t.makeScale(sx, sy, sz));
    this.models.push({ kind, matrix });
  }

  /**
   * A plant standing on (x, y, z), turned by ry: the unit plant of its kind (about 1 m across)
   * scaled by (sx, sy, sz). Drawn by the planting system, not merged here.
   */
  plant(kind: PlantKind, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, tint: [number, number, number] = [1, 1, 1]) {
    const matrix = this.stack[this.stack.length - 1]
      .clone()
      .multiply(this.t.makeTranslation(x, y, z))
      .multiply(this.t.makeRotationY(ry))
      .multiply(this.t.makeScale(sx, sy, sz));
    this.plants.push({ kind, matrix, tint });
  }

  /** Box standing on (x, y, z): sx wide, sy tall, sz deep. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: Color, o?: Place) {
    this.add(new BoxGeometry(sx, sy, sz).translate(0, sy / 2, 0), x, y, z, color, o);
  }

  /** Beam from its pivot at (x, y, z) along +z (before rotation), `back` of it behind the pivot. */
  beam(x: number, y: number, z: number, thick: number, length: number, back: number, color: Color, o?: Place) {
    this.add(new BoxGeometry(thick, thick, length).translate(0, 0, length / 2 - back), x, y, z, color, o);
  }

  /** Cylinder (or cone frustum) standing on (x, y, z). */
  cyl(x: number, y: number, z: number, rTop: number, rBottom: number, h: number, color: Color, seg = 12, o?: Place) {
    this.add(new CylinderGeometry(rTop, rBottom, h, seg, 1, o?.open ?? false).translate(0, h / 2, 0), x, y, z, color, o);
  }

  /** Sphere centred on (x, y, z). */
  ball(x: number, y: number, z: number, r: number, color: Color, o?: Place) {
    this.add(new SphereGeometry(r, 10, 8), x, y, z, color, o);
  }

  /** Flat ring lying at height y, facing up. */
  ring(x: number, y: number, z: number, rIn: number, rOut: number, color: Color, seg = 32) {
    this.add(new RingGeometry(rIn, rOut, seg).rotateX(-Math.PI / 2), x, y, z, color);
  }
}
