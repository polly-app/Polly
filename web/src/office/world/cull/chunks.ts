// Groups small instances (bushes, rocks) into spatial chunks, each one Cull_Unit with a bounding
// sphere that holds every instance of the chunk. Pure: no React or three.js imports.

export type ChunkInput = { x: number; y: number; z: number; r: number };
export type Chunks = {
  /** Instance indices ordered chunk by chunk. */
  order: Uint32Array;
  /** Chunk c holds order[start[c]] .. order[start[c + 1] - 1]. Length = chunk count + 1. */
  start: Uint32Array;
  /** Chunk bounding spheres: x, y, z per chunk. */
  centers: Float32Array;
  radii: Float32Array;
  count: number;
};

export const CHUNK_SIZE = 16;

/**
 * Partitions instances (each a sphere) into square grid cells of `size` metres in x and z. Each
 * chunk's sphere is centred on the middle of its instances' bounding box and grown to contain
 * every instance sphere. Cells are ordered by (cell x, cell z), instances keep their order within
 * a cell, so the result is deterministic.
 */
export function buildChunks(items: readonly ChunkInput[], size = CHUNK_SIZE): Chunks {
  const cells = new Map<string, number[]>();
  const keys: [number, number, string][] = [];
  items.forEach((it, i) => {
    const cx = Math.floor(it.x / size);
    const cz = Math.floor(it.z / size);
    const key = `${cx},${cz}`;
    let list = cells.get(key);
    if (!list) {
      list = [];
      cells.set(key, list);
      keys.push([cx, cz, key]);
    }
    list.push(i);
  });
  keys.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const count = keys.length;
  const order = new Uint32Array(items.length);
  const start = new Uint32Array(count + 1);
  const centers = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  let k = 0;
  keys.forEach(([, , key], c) => {
    const list = cells.get(key)!;
    start[c] = k;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const i of list) {
      order[k++] = i;
      const it = items[i];
      x0 = Math.min(x0, it.x - it.r); x1 = Math.max(x1, it.x + it.r);
      y0 = Math.min(y0, it.y - it.r); y1 = Math.max(y1, it.y + it.r);
      z0 = Math.min(z0, it.z - it.r); z1 = Math.max(z1, it.z + it.r);
    }
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const mz = (z0 + z1) / 2;
    let r = 0;
    for (const i of list) {
      const it = items[i];
      r = Math.max(r, Math.hypot(it.x - mx, it.y - my, it.z - mz) + it.r);
    }
    centers[c * 3] = mx;
    centers[c * 3 + 1] = my;
    centers[c * 3 + 2] = mz;
    // Float32 storage rounds the centre; a hair of slack keeps every instance inside.
    radii[c] = r * (1 + 1e-5) + 1e-4;
  });
  start[count] = k;
  return { order, start, centers, radii, count };
}

/** One unit per instance (trees, city detail): the identity chunking. */
export function singleUnits(items: readonly ChunkInput[]): Chunks {
  const n = items.length;
  const order = new Uint32Array(n);
  const start = new Uint32Array(n + 1);
  const centers = new Float32Array(n * 3);
  const radii = new Float32Array(n);
  items.forEach((it, i) => {
    order[i] = i;
    start[i] = i;
    centers[i * 3] = it.x;
    centers[i * 3 + 1] = it.y;
    centers[i * 3 + 2] = it.z;
    radii[i] = it.r;
  });
  start[n] = n;
  return { order, start, centers, radii, count: n };
}
