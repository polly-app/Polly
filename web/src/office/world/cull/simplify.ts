// LOD1 geometry, generated once at load from the LOD0 mesh. Pure: typed arrays in, typed arrays
// out, no three.js import.
//
// Two methods, because tree parts are two kinds of mesh:
// - Foliage is thousands of small disconnected leaf clusters or cards. Edge-collapse simplifiers
//   (meshoptimizer included) cannot reduce a two-triangle card, and collapsing whole clusters
//   leaves holes. `pruneClusters` does stochastic pruning instead (Cook, Halstead, Planck,
//   Ryu 2007): it keeps a seeded random share of the clusters and scales each kept one about its
//   centre so the total leaf area, and with it the canopy's coverage and colour, stays the same.
// - Bark and other solid parts are connected surfaces. `clusterVertices` does vertex clustering
//   (Rossignac and Borrel): vertices in the same grid cell and facing the same way merge, and
//   triangles that collapse are dropped. It is fast, deterministic and keeps the silhouette to
//   within one cell.

export type IndexedMesh = { positions: Float32Array; index: Uint32Array };

function find(parent: Int32Array, x: number): number {
  while (parent[x] !== x) {
    parent[x] = parent[parent[x]];
    x = parent[x];
  }
  return x;
}

/**
 * Connected components of the triangles (by shared vertex index, and by shared position, so UV
 * seams do not split a cluster). Returns the component of each triangle and the component count.
 */
export function triangleComponents(mesh: IndexedMesh): { comp: Int32Array; count: number } {
  const { positions, index } = mesh;
  const nv = positions.length / 3;
  const parent = new Int32Array(nv);
  for (let i = 0; i < nv; i++) parent[i] = i;
  const union = (a: number, b: number) => {
    const ra = find(parent, a);
    const rb = find(parent, b);
    if (ra !== rb) parent[rb] = ra;
  };
  // Weld by exact position.
  const byPos = new Map<string, number>();
  for (let v = 0; v < nv; v++) {
    const key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`;
    const first = byPos.get(key);
    if (first === undefined) byPos.set(key, v);
    else union(first, v);
  }
  for (let t = 0; t < index.length; t += 3) {
    union(index[t], index[t + 1]);
    union(index[t], index[t + 2]);
  }
  const nt = index.length / 3;
  const comp = new Int32Array(nt);
  const ids = new Map<number, number>();
  for (let t = 0; t < nt; t++) {
    const r = find(parent, index[t * 3]);
    let id = ids.get(r);
    if (id === undefined) {
      id = ids.size;
      ids.set(r, id);
    }
    comp[t] = id;
  }
  return { comp, count: ids.size };
}

/** A deterministic hash of (seed, n) to [0, 1). */
export function hash01(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Keeps about `keep` (0..1] of the clusters, chosen by a seeded hash, and scales each kept cluster
 * about its centroid by 1 / sqrt(keep) so the summed area is unchanged. Returns new positions
 * (only kept clusters move) and an index with the kept triangles.
 */
export function pruneClusters(mesh: IndexedMesh, keep: number, seed: number): IndexedMesh {
  const { positions, index } = mesh;
  if (keep >= 1) return { positions: positions.slice(), index: index.slice() };
  const { comp, count } = triangleComponents(mesh);
  const kept = new Uint8Array(count);
  for (let c = 0; c < count; c++) kept[c] = hash01(seed, c) < keep ? 1 : 0;
  // Never drop everything: a mesh with few clusters keeps at least one.
  if (count > 0 && !kept.some((k) => k === 1)) kept[0] = 1;
  const sx = new Float64Array(count), sy = new Float64Array(count), sz = new Float64Array(count), sn = new Float64Array(count);
  const nt = index.length / 3;
  const vertComp = new Int32Array(positions.length / 3).fill(-1);
  for (let t = 0; t < nt; t++) {
    const c = comp[t];
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k];
      if (vertComp[v] === -1) {
        vertComp[v] = c;
        sx[c] += positions[v * 3];
        sy[c] += positions[v * 3 + 1];
        sz[c] += positions[v * 3 + 2];
        sn[c]++;
      }
    }
  }
  const scale = 1 / Math.sqrt(Math.max(keep, 1e-3));
  const out = positions.slice();
  for (let v = 0; v < vertComp.length; v++) {
    const c = vertComp[v];
    if (c < 0 || !kept[c]) continue;
    const cx = sx[c] / sn[c], cy = sy[c] / sn[c], cz = sz[c] / sn[c];
    out[v * 3] = cx + (positions[v * 3] - cx) * scale;
    out[v * 3 + 1] = cy + (positions[v * 3 + 1] - cy) * scale;
    out[v * 3 + 2] = cz + (positions[v * 3 + 2] - cz) * scale;
  }
  const idx: number[] = [];
  for (let t = 0; t < nt; t++) if (kept[comp[t]]) idx.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
  return { positions: out, index: Uint32Array.from(idx) };
}

/**
 * Vertex clustering on a grid of `cell` metres. Vertices whose positions fall in the same cell
 * (and, when `normals` are given, whose normals point into the same octant) merge into the first
 * such vertex (which keeps its own attributes, so UVs stay valid), moved to the cell's mean
 * position. Without normals, parts thinner than a cell (twigs) collapse and drop out. Triangles with two corners
 * in one cluster are dropped, and so are exact duplicates.
 */
export function clusterVertices(mesh: IndexedMesh & { normals?: Float32Array }, cell: number): IndexedMesh {
  const { positions, index, normals } = mesh;
  const nv = positions.length / 3;
  const rep = new Int32Array(nv);
  const keyOf = new Map<string, number>();
  const sum = new Map<number, [number, number, number, number]>();
  for (let v = 0; v < nv; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let key = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    if (normals) key += `|${normals[v * 3] >= 0 ? 1 : 0}${normals[v * 3 + 1] >= 0 ? 1 : 0}${normals[v * 3 + 2] >= 0 ? 1 : 0}`;
    let r = keyOf.get(key);
    if (r === undefined) {
      r = v;
      keyOf.set(key, v);
      sum.set(v, [0, 0, 0, 0]);
    }
    rep[v] = r;
    const s = sum.get(r)!;
    s[0] += x; s[1] += y; s[2] += z; s[3]++;
  }
  const out = positions.slice();
  for (const [r, s] of sum) {
    out[r * 3] = s[0] / s[3];
    out[r * 3 + 1] = s[1] / s[3];
    out[r * 3 + 2] = s[2] / s[3];
  }
  const seen = new Set<string>();
  const idx: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = rep[index[t]], b = rep[index[t + 1]], c = rep[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    // Same triangle with the same winding, whichever corner it starts at.
    const m = Math.min(a, b, c);
    const key = m === a ? `${a},${b},${c}` : m === b ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    idx.push(a, b, c);
  }
  return { positions: out, index: Uint32Array.from(idx) };
}

/** Summed triangle area (for tests and logging). */
export function totalArea(mesh: IndexedMesh): number {
  const { positions: p, index } = mesh;
  let area = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return area;
}
