// Lightmap unwrap: gives a set of geometries a second UV set (`uv1`) that lays every flat face out
// once, without overlaps, in one shared atlas. Pure (three only) and deterministic: the bake script
// (Node) and the app compute the same `uv1` from the same geometry, so the UVs never ship; only the
// baked image does.
//
// Charts: triangles sharing a plane (normal and offset) and touching each other form one chart,
// projected flat onto that plane. Horizontal charts keep x along u and z along v, unscaled and
// unturned, so anything lying on the floor (rugs, zone patches) can reuse the floor's mapping.
//
// Packing: shelves, tallest charts first, at one texel size for the whole atlas (a binary search
// finds the smallest that fits). A part can ask for a coarser density (thin slats need few texels).
// Every chart keeps `PAD` texels of margin on each side, which the bake fills (its margin).

import { BufferAttribute, BufferGeometry, Vector3 } from "three";

/** Margin round each chart, in texels. */
export const PAD = 2;

export type UnwrapPart = { geometry: BufferGeometry; /** Texel density multiplier (1 = full). */ density?: number };
/** Atlas mapping of a horizontal plane: uv1 = (u0 + x * su, v0 + z * sv). */
export type PlaneMap = { u0: number; v0: number; su: number; sv: number };
export type UnwrapResult = {
  /** The parts' geometries, non-indexed, with `uv1` added. Same order as the input. */
  geometries: BufferGeometry[];
  /** Metres per texel at density 1. */
  texel: number;
  /** For each part, the mapping of its largest horizontal chart, if it has one. */
  planes: (PlaneMap | null)[];
  charts: number;
  /** Fraction of the atlas covered by chart interiors. */
  fill: number;
  /** Fingerprint of the chart layout: a bake is only valid for the layout it was made with. */
  layoutKey: string;
};

type Chart = {
  part: number;
  tris: number[];
  /** Projection basis. */
  u: Vector3;
  v: Vector3;
  horizontal: boolean;
  /** Horizontal, with u along x and v along z (not turned to fit a diagonal piece). */
  aligned: boolean;
  min: [number, number];
  size: [number, number];
  density: number;
  // Placement (texels): interior origin, and whether u/v are swapped.
  x: number;
  y: number;
  turned: boolean;
  w: number;
  h: number;
};

const q = (v: number, step: number) => Math.round(v / step);

/** Groups the triangles of a non-indexed geometry into planar, connected charts. */
function chartsOf(g: BufferGeometry, part: number, density: number): Chart[] {
  const pos = g.getAttribute("position");
  const n = pos.count / 3;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const nrm = new Vector3();
  const planeKey: string[] = [];
  const normals: Vector3[] = [];
  for (let t = 0; t < n; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    nrm.subVectors(c, b).cross(new Vector3().subVectors(a, b));
    const len = nrm.length();
    if (len < 1e-12) {
      planeKey.push("degenerate");
      normals.push(new Vector3(0, 1, 0));
      continue;
    }
    nrm.divideScalar(len);
    const d = nrm.dot(a);
    planeKey.push(`${q(nrm.x, 1e-3)},${q(nrm.y, 1e-3)},${q(nrm.z, 1e-3)},${q(d, 1e-3)}`);
    normals.push(nrm.clone());
  }
  // Union-find over triangles that share a vertex position within the same plane.
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const seen = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const i = t * 3 + k;
      const key = `${planeKey[t]}|${q(pos.getX(i), 1e-4)},${q(pos.getY(i), 1e-4)},${q(pos.getZ(i), 1e-4)}`;
      const other = seen.get(key);
      if (other === undefined) seen.set(key, t);
      else {
        const ra = find(t);
        const rb = find(other);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const r = find(t);
    const list = groups.get(r);
    if (list) list.push(t);
    else groups.set(r, [t]);
  }
  const out: Chart[] = [];
  const p = new Vector3();
  /** A chart of these triangles, projected on their plane. */
  const chart = (tris: number[]): { c: Chart; area: number; centroids: [number, number][] } => {
    const normal = normals[tris[0]];
    const horizontal = Math.abs(normal.y) > 0.99;
    let u: Vector3;
    let v: Vector3;
    if (horizontal) {
      u = new Vector3(1, 0, 0);
      v = new Vector3(0, 0, 1);
    } else {
      u = new Vector3(0, 1, 0).cross(normal).normalize();
      if (u.lengthSq() < 0.5) u = new Vector3(1, 0, 0);
      v = new Vector3().crossVectors(normal, u).normalize();
    }
    let aligned = horizontal;
    const bounds = (bu: Vector3, bv: Vector3) => {
      let u0 = Infinity;
      let v0 = Infinity;
      let u1 = -Infinity;
      let v1 = -Infinity;
      for (const t of tris)
        for (let k = 0; k < 3; k++) {
          p.fromBufferAttribute(pos, t * 3 + k);
          u0 = Math.min(u0, p.dot(bu));
          v0 = Math.min(v0, p.dot(bv));
          u1 = Math.max(u1, p.dot(bu));
          v1 = Math.max(v1, p.dot(bv));
        }
      return [u0, v0, u1, v1] as const;
    };
    if (horizontal) {
      // A diagonal strip (a chamfer's sill or soffit) gets axes along its longest edge instead.
      let best = 0;
      const e = new Vector3();
      for (const t of tris)
        for (let k = 0; k < 3; k++) {
          e.fromBufferAttribute(pos, t * 3 + ((k + 1) % 3)).sub(p.fromBufferAttribute(pos, t * 3 + k));
          e.y = 0;
          const l = e.lengthSq();
          if (l > best + 1e-9) {
            best = l;
            u = e.clone().normalize();
          }
        }
      if (aligned && best > 0) {
        const ru = u;
        const rv = new Vector3(-ru.z, 0, ru.x);
        const a0 = bounds(new Vector3(1, 0, 0), new Vector3(0, 0, 1));
        const r0 = bounds(ru, rv);
        if ((r0[2] - r0[0]) * (r0[3] - r0[1]) < 0.7 * (a0[2] - a0[0]) * (a0[3] - a0[1])) {
          v = rv;
          aligned = false;
        } else u = new Vector3(1, 0, 0);
      } else u = new Vector3(1, 0, 0);
    }
    const [u0, v0, u1, v1] = bounds(u, v);
    let area = 0;
    const centroids: [number, number][] = [];
    for (const t of tris) {
      const pts: [number, number][] = [];
      for (let k = 0; k < 3; k++) {
        p.fromBufferAttribute(pos, t * 3 + k);
        pts.push([p.dot(u), p.dot(v)]);
      }
      area += Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[2][0] - pts[0][0]) * (pts[1][1] - pts[0][1])) / 2;
      centroids.push([(pts[0][0] + pts[1][0] + pts[2][0]) / 3, (pts[0][1] + pts[1][1] + pts[2][1]) / 3]);
    }
    const c: Chart = { part, tris, u, v, horizontal, aligned, min: [u0, v0], size: [u1 - u0, v1 - v0], density, x: 0, y: 0, turned: false, w: 0, h: 0 };
    return { c, area, centroids };
  };
  /**
   * Rings and frames (the soffit's underside, the sill tops) are one connected plane with a hole:
   * as one chart they would waste the hole's texels. Such sparse charts split in two across their
   * longer side, by triangle centre, until each piece fills its box.
   */
  const add = (tris: number[], depth: number) => {
    const { c, area, centroids } = chart(tris);
    const box = c.size[0] * c.size[1];
    if (tris.length < 2 || depth >= 8 || box < 1e-9 || area / box > 0.45) {
      out.push(c);
      return;
    }
    const axis = c.size[0] >= c.size[1] ? 0 : 1;
    const order = tris.map((t, i) => [t, centroids[i][axis]] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const half = order.length >> 1;
    add(order.slice(0, half).map((o) => o[0]), depth + 1);
    add(order.slice(half).map((o) => o[0]), depth + 1);
  };
  for (const tris of groups.values()) add(tris, 0);
  return out;
}

/** Interior size of a chart in texels at `texel` metres per texel. */
const texels = (metres: number, texel: number, density: number) => Math.max(1, Math.ceil(metres / (texel / density) - 1e-6));

/** Shelf-packs the charts into width x height. Returns false if they do not fit. */
function pack(charts: Chart[], texel: number, width: number, height: number): boolean {
  for (const c of charts) {
    let w = texels(c.size[0], texel, c.density);
    let h = texels(c.size[1], texel, c.density);
    // Vertical charts may turn so they lie flat on a shelf; horizontal ones keep their axes.
    c.turned = !c.aligned && h > w;
    if (c.turned) [w, h] = [h, w];
    c.w = w;
    c.h = h;
  }
  const order = [...charts].sort((p, q2) => q2.h - p.h || q2.w - p.w);
  // Skyline, bottom-left: the top edge of everything placed so far, as segments left to right.
  let sky: { x: number; y: number; w: number }[] = [{ x: 0, y: 0, w: width }];
  for (const c of order) {
    const W = c.w + 2 * PAD;
    const H = c.h + 2 * PAD;
    if (W > width) return false;
    let bestY = Infinity;
    let bestX = 0;
    for (let i = 0; i < sky.length; i++) {
      const x = sky[i].x;
      if (x + W > width) break;
      let y = 0;
      for (let j = i; j < sky.length && sky[j].x < x + W; j++) y = Math.max(y, sky[j].y);
      if (y < bestY) {
        bestY = y;
        bestX = x;
      }
    }
    if (bestY + H > height) return false;
    c.x = bestX + PAD;
    c.y = bestY + PAD;
    // The new segment replaces whatever it covers; the segment it ends inside is cut.
    const next: { x: number; y: number; w: number }[] = [];
    for (const s of sky) {
      const s1 = s.x + s.w;
      if (s1 <= bestX || s.x >= bestX + W) next.push(s);
      else {
        if (s.x < bestX) next.push({ x: s.x, y: s.y, w: bestX - s.x });
        if (s1 > bestX + W) next.push({ x: bestX + W, y: s.y, w: s1 - bestX - W });
      }
    }
    next.push({ x: bestX, y: bestY + H, w: W });
    next.sort((a, b) => a.x - b.x);
    sky = [];
    for (const s of next) {
      const last = sky[sky.length - 1];
      if (last && last.y === s.y && last.x + last.w === s.x) last.w += s.w;
      else sky.push({ ...s });
    }
  }
  return true;
}

/**
 * Unwraps the parts into one atlas of `width` x `height` texels. Throws if even a coarse texel
 * size does not fit (too many charts for the atlas).
 */
export function unwrap(parts: readonly UnwrapPart[], width: number, height: number, fixedTexel?: number): UnwrapResult {
  const geometries = parts.map((p) => (p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone()));
  const charts = geometries.flatMap((g, i) => chartsOf(g, i, parts[i].density ?? 1));
  let texel = fixedTexel ?? 0;
  if (!fixedTexel) {
    // Binary search on the texel size (metres): the smallest that packs. Then 1% of slack,
    // rounded to 0.1 mm, so the bake script and the app (another JS engine) never land on
    // either side of a fit by a rounding error. The bake records it; the app reuses it.
    let lo = 0.001;
    let hi = 2;
    if (!pack(charts, hi, width, height)) throw new Error(`unwrap: ${charts.length} charts do not fit ${width}x${height}`);
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (pack(charts, mid, width, height)) hi = mid;
      else lo = mid;
    }
    texel = Math.ceil(hi * 1.01 * 1e4) / 1e4;
  }
  if (!pack(charts, texel, width, height)) throw new Error(`unwrap: ${charts.length} charts do not fit ${width}x${height} at ${texel} m per texel`);

  const uv1 = geometries.map((g) => new Float32Array(g.getAttribute("position").count * 2));
  const planes: (PlaneMap | null)[] = parts.map(() => null);
  const planeArea: number[] = parts.map(() => 0);
  const p = new Vector3();
  let covered = 0;
  for (const c of charts) {
    const pos = geometries[c.part].getAttribute("position");
    // The chart's interior spans exactly its texels: texels per metre along its own u and v.
    const kx = c.size[0] > 1e-9 ? (c.turned ? c.h : c.w) / c.size[0] : 0;
    const ky = c.size[1] > 1e-9 ? (c.turned ? c.w : c.h) / c.size[1] : 0;
    covered += c.w * c.h;
    const out = uv1[c.part];
    for (const tri of c.tris)
      for (let k = 0; k < 3; k++) {
        const i = tri * 3 + k;
        p.fromBufferAttribute(pos, i);
        // Texels from the chart's corner along its own axes (degenerate axes sit mid-texel).
        const a = c.size[0] > 1e-9 ? (p.dot(c.u) - c.min[0]) * kx : 0.5;
        const b = c.size[1] > 1e-9 ? (p.dot(c.v) - c.min[1]) * ky : 0.5;
        const [tx, ty] = c.turned ? [b, a] : [a, b];
        out[i * 2] = (c.x + tx) / width;
        out[i * 2 + 1] = (c.y + ty) / height;
      }
    if (c.aligned && c.size[0] * c.size[1] > planeArea[c.part]) {
      planeArea[c.part] = c.size[0] * c.size[1];
      // u = (c.x + (x - min0) * kx) / width ; v = (c.y + (z - min1) * ky) / height.
      planes[c.part] = { u0: (c.x - c.min[0] * kx) / width, su: kx / width, v0: (c.y - c.min[1] * ky) / height, sv: ky / height };
    }
  }
  geometries.forEach((g, i) => g.setAttribute("uv1", new BufferAttribute(uv1[i], 2)));
  // Integers only (chart rectangles, vertex counts), so both JS engines agree on it.
  let h = 2166136261 >>> 0;
  const mix = (v: number) => {
    h ^= v | 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  for (const g of geometries) mix(g.getAttribute("position").count);
  for (const c of charts) [c.part, c.x, c.y, c.w, c.h, c.tris.length].forEach(mix);
  return { geometries, texel, planes, charts: charts.length, fill: covered / (width * height), layoutKey: h.toString(16).padStart(8, "0") };
}

/** Adds `uv1` to a geometry lying in a horizontal plane, from a plane mapping. */
export function planeUv1(g: BufferGeometry, map: PlaneMap): BufferGeometry {
  const pos = g.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = map.u0 + pos.getX(i) * map.su;
    uv[i * 2 + 1] = map.v0 + pos.getZ(i) * map.sv;
  }
  g.setAttribute("uv1", new BufferAttribute(uv, 2));
  return g;
}
