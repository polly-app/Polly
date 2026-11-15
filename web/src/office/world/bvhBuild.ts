// The collision BVH: a median-split bounding volume hierarchy over world-space triangles (leaf
// size 6), and the ray query over it. No three.js import, so the collider Worker and the main
// thread run the very same code and build identical trees (Requirement 19.4).

export type Bvh = {
  /** Triangle vertices, 9 floats per triangle, in world space, in leaf order. */
  tris: Float32Array;
  /** Per node: minX, minY, minZ, maxX, maxY, maxZ. */
  bounds: Float32Array;
  /** Per node: for a leaf, first triangle and count (count > 0); for an inner node, right child index and 0. */
  nodes: Uint32Array;
};

export const LEAF = 6;

/** Builds the BVH of a triangle soup (9 floats per triangle). */
export function build(raw: Float32Array): Bvh {
  const n = raw.length / 9;
  const order = new Uint32Array(n);
  const cx = new Float32Array(n);
  const cy = new Float32Array(n);
  const cz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    const o = i * 9;
    cx[i] = (raw[o] + raw[o + 3] + raw[o + 6]) / 3;
    cy[i] = (raw[o + 1] + raw[o + 4] + raw[o + 7]) / 3;
    cz[i] = (raw[o + 2] + raw[o + 5] + raw[o + 8]) / 3;
  }
  const maxNodes = 2 * n + 1;
  const bounds = new Float32Array(maxNodes * 6);
  const nodes = new Uint32Array(maxNodes * 2);
  let used = 0;

  const stack: [number, number, number][] = []; // node, start, end
  const root = used++;
  stack.push([root, 0, n]);
  while (stack.length) {
    const [node, start, end] = stack.pop()!;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let a0 = Infinity, b0 = Infinity, c0 = Infinity, a1 = -Infinity, b1 = -Infinity, c1 = -Infinity;
    for (let i = start; i < end; i++) {
      const t = order[i];
      const o = t * 9;
      for (let k = 0; k < 9; k += 3) {
        const x = raw[o + k], y = raw[o + k + 1], z = raw[o + k + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      if (cx[t] < a0) a0 = cx[t]; if (cx[t] > a1) a1 = cx[t];
      if (cy[t] < b0) b0 = cy[t]; if (cy[t] > b1) b1 = cy[t];
      if (cz[t] < c0) c0 = cz[t]; if (cz[t] > c1) c1 = cz[t];
    }
    bounds.set([x0, y0, z0, x1, y1, z1], node * 6);
    const count = end - start;
    const ex = a1 - a0, ey = b1 - b0, ez = c1 - c0;
    if (count <= LEAF || Math.max(ex, ey, ez) < 1e-6) {
      nodes[node * 2] = start;
      nodes[node * 2 + 1] = count;
      continue;
    }
    // Split at the middle of the longest centroid axis (partition in place).
    const axis = ex >= ey && ex >= ez ? cx : ey >= ez ? cy : cz;
    const mid = ex >= ey && ex >= ez ? (a0 + a1) / 2 : ey >= ez ? (b0 + b1) / 2 : (c0 + c1) / 2;
    let i = start;
    let j = end - 1;
    while (i <= j) {
      if (axis[order[i]] < mid) i++;
      else {
        const t = order[i];
        order[i] = order[j];
        order[j] = t;
        j--;
      }
    }
    let split = i;
    if (split === start || split === end) split = (start + end) >> 1;
    const left = used++;
    const right = used++;
    // Children are allocated as a pair, so the left one is always right - 1.
    nodes[node * 2] = right;
    nodes[node * 2 + 1] = 0;
    stack.push([right, split, end], [left, start, split]);
  }

  const tris = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) tris.set(raw.subarray(order[i] * 9, order[i] * 9 + 9), i * 9);
  return { tris, bounds: bounds.slice(0, used * 6), nodes: nodes.slice(0, used * 2) };
}

/** Slab test: distance along the ray where it enters the box, or Infinity if it misses within maxT. */
export function boxEnter(b: ArrayLike<number>, o: number, ox: number, oy: number, oz: number, ix: number, iy: number, iz: number, maxT: number): number {
  let t0 = (b[o] - ox) * ix, t1 = (b[o + 3] - ox) * ix;
  let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
  t0 = (b[o + 1] - oy) * iy; t1 = (b[o + 4] - oy) * iy;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
  t0 = (b[o + 2] - oz) * iz; t1 = (b[o + 5] - oz) * iz;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
  if (tmax < Math.max(tmin, 0) || tmin > maxT) return Infinity;
  return Math.max(tmin, 0);
}

/** Möller–Trumbore, double-sided. Distance or Infinity. */
export function triHit(t: Float32Array, o: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const ax = t[o], ay = t[o + 1], az = t[o + 2];
  const e1x = t[o + 3] - ax, e1y = t[o + 4] - ay, e1z = t[o + 5] - az;
  const e2x = t[o + 6] - ax, e2y = t[o + 7] - ay, e2z = t[o + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-9) return Infinity;
  const inv = 1 / det;
  const sx = ox - ax, sy = oy - ay, sz = oz - az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return Infinity;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return d > 0 ? d : Infinity;
}

const nodeStack = new Uint32Array(512);

/**
 * Distance along the ray (unit direction d, inverse direction i) to the nearest triangle hit
 * closer than `best`, or `best` when nothing nearer is hit.
 */
export function raycastBvh(
  bvh: Bvh,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ix: number, iy: number, iz: number,
  best: number,
): number {
  const { bounds, nodes, tris } = bvh;
  let sp = 0;
  nodeStack[sp++] = 0;
  while (sp > 0) {
    const node = nodeStack[--sp];
    if (boxEnter(bounds, node * 6, ox, oy, oz, ix, iy, iz, best) === Infinity) continue;
    const a = nodes[node * 2];
    const count = nodes[node * 2 + 1];
    if (count > 0) {
      for (let i = a; i < a + count; i++) {
        const d = triHit(tris, i * 9, ox, oy, oz, dx, dy, dz);
        if (d < best) best = d;
      }
    } else if (sp < nodeStack.length - 2) {
      nodeStack[sp++] = a; // right
      nodeStack[sp++] = a - 1; // left
    }
  }
  return best;
}
