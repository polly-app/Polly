// Tileable 3D noise volume the cloud shader samples while marching through the cloud layer.
// R: Perlin-Worley, the large billowy cloud shapes. G: Worley fBm, the small puffs that erode
// their edges. Both channels wrap seamlessly on every axis and are stretched to the full 0..1.

import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from "three";
import { mulberry32 } from "./noise";

const SIZE = 64;

/** One random feature point per cell of a cells³ grid, as offsets inside the cell. */
function featurePoints(cells: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const pts = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = rand();
  return pts;
}

/** Inverted Worley noise (1 at feature points, 0 far from them), tiling every `cells` cells. */
function worley(pts: Float32Array, cells: number, x: number, y: number, z: number): number {
  const px = x * cells, py = y * cells, pz = z * cells;
  const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
  let best = 9;
  for (let dz = -1; dz <= 1; dz++) {
    const wz = (cz + dz + cells) % cells;
    for (let dy = -1; dy <= 1; dy++) {
      const wy = (cy + dy + cells) % cells;
      for (let dx = -1; dx <= 1; dx++) {
        const wx = (cx + dx + cells) % cells;
        const i = ((wz * cells + wy) * cells + wx) * 3;
        const ex = cx + dx + pts[i] - px;
        const ey = cy + dy + pts[i + 1] - py;
        const ez = cz + dz + pts[i + 2] - pz;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < best) best = d;
      }
    }
  }
  return 1 - Math.min(Math.sqrt(best), 1);
}

/** Random unit gradients on a period³ lattice for tileable Perlin noise. */
function gradients(period: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const g = new Float32Array(period * period * period * 3);
  for (let i = 0; i < g.length; i += 3) {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    g[i] = r * Math.cos(a);
    g[i + 1] = r * Math.sin(a);
    g[i + 2] = z;
  }
  return g;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function perlin(g: Float32Array, period: number, x: number, y: number, z: number): number {
  const px = x * period, py = y * period, pz = z * period;
  const x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz);
  const fx = px - x0, fy = py - y0, fz = pz - z0;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const corner = (ix: number, iy: number, iz: number) => {
    const i = ((((z0 + iz) % period) * period + ((y0 + iy) % period)) * period + ((x0 + ix) % period)) * 3;
    return g[i] * (fx - ix) + g[i + 1] * (fy - iy) + g[i + 2] * (fz - iz);
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  return lerp(
    lerp(lerp(corner(0, 0, 0), corner(1, 0, 0), u), lerp(corner(0, 1, 0), corner(1, 1, 0), u), v),
    lerp(lerp(corner(0, 0, 1), corner(1, 0, 1), u), lerp(corner(0, 1, 1), corner(1, 1, 1), u), v),
    w,
  );
}

function stretch(data: Float32Array): void {
  let lo = Infinity, hi = -Infinity;
  for (const v of data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  for (let i = 0; i < data.length; i++) data[i] = (data[i] - lo) / (hi - lo);
}

let cached: Data3DTexture | null = null;

export function cloudNoiseTexture(): Data3DTexture {
  if (cached) return cached;
  const shapeCells = [4, 8, 16];
  const detailCells = [5, 10, 20];
  const shapePts = shapeCells.map((c, i) => featurePoints(c, 101 + i));
  const detailPts = detailCells.map((c, i) => featurePoints(c, 201 + i));
  const perlinPeriods = [4, 8, 16];
  const grads = perlinPeriods.map((p, i) => gradients(p, 301 + i));

  const n = SIZE * SIZE * SIZE;
  const shape = new Float32Array(n);
  const detail = new Float32Array(n);
  let i = 0;
  for (let z = 0; z < SIZE; z++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++, i++) {
        const u = (x + 0.5) / SIZE, v = (y + 0.5) / SIZE, w = (z + 0.5) / SIZE;
        let p = 0;
        for (let o = 0; o < 3; o++) p += perlin(grads[o], perlinPeriods[o], u, v, w) * 0.5 ** o;
        p = Math.min(Math.max(p * 0.6 + 0.5, 0), 1);
        const w0 = worley(shapePts[0], shapeCells[0], u, v, w);
        const w1 = worley(shapePts[1], shapeCells[1], u, v, w);
        const w2 = worley(shapePts[2], shapeCells[2], u, v, w);
        // Perlin gives the connected mass, Worley rounds it into cauliflower lumps.
        const perlinWorley = w0 + p * (1 - w0);
        const fbm = w0 * 0.625 + w1 * 0.25 + w2 * 0.125;
        shape[i] = Math.max((perlinWorley - (fbm - 1)) / (2 - fbm), 0);
        detail[i] =
          worley(detailPts[0], detailCells[0], u, v, w) * 0.625 +
          worley(detailPts[1], detailCells[1], u, v, w) * 0.25 +
          worley(detailPts[2], detailCells[2], u, v, w) * 0.125;
      }
    }
  }
  stretch(shape);
  stretch(detail);

  const bytes = new Uint8Array(n * 4);
  for (let k = 0; k < n; k++) {
    bytes[k * 4] = Math.round(shape[k] * 255);
    bytes[k * 4 + 1] = Math.round(detail[k] * 255);
    bytes[k * 4 + 3] = 255;
  }
  const tex = new Data3DTexture(bytes, SIZE, SIZE, SIZE);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  cached = tex;
  return tex;
}
