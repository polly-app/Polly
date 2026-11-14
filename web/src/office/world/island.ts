// Procedural island: height field, road layout, terrain mesh and the height map the water reads.
// Everything is deterministic (fixed seeds), so the island looks the same on every launch.

import {
  BufferAttribute,
  CatmullRomCurve3,
  Color,
  DataTexture,
  LinearFilter,
  PlaneGeometry,
  RedFormat,
  UnsignedByteType,
  Vector3,
} from "three";
import { createNoise2D, fbm, lerp, smoothstep } from "./noise";

export const ISLAND_RADIUS = 260;
export const TERRAIN_SIZE = 900;
export const TERRAIN_SEGMENTS = 360;
export const PLAZA_RADIUS = 50;
export const PLAZA_HEIGHT = 4;
export const ROAD_WIDTH = 9;
export const HEIGHT_MIN = -30;
export const HEIGHT_MAX = 25;

const coastNoise = createNoise2D(11);
const hillNoise = createNoise2D(23);
const bumpNoise = createNoise2D(37);
const patchNoise = createNoise2D(51);

/** Where trees cluster into woods (and the ground under them darkens). */
export const forestAmount = (x: number, z: number) => fbm(patchNoise, x * 0.012, z * 0.012, 3);

// Height by normalised distance from the centre: flat inland, sandy shelf, then the sea floor.
const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 3],
  [0.78, 3.2],
  [0.86, 1.9],
  [0.95, 0.35],
  [1.0, -1.0],
  [1.1, -5],
  [1.3, -17],
  [1.7, HEIGHT_MIN],
];

function profile(c: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const [c1, h1] = PROFILE[i];
    if (c <= c1) {
      const [c0, h0] = PROFILE[i - 1];
      return lerp(h0, h1, (c - c0) / (c1 - c0));
    }
  }
  return HEIGHT_MIN;
}

function rawHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  const coast = ISLAND_RADIUS * (1 + 0.17 * fbm(coastNoise, x * 0.0045, z * 0.0045, 3));
  const c = d / coast + 0.025 * coastNoise(x * 0.03, z * 0.03);
  let h = profile(c);
  // Gentle, wide rolling ground: low amplitude, low frequency, few octaves.
  const inland = 1 - smoothstep(0.45, 0.8, c);
  const hills = fbm(hillNoise, x * 0.0045, z * 0.0045, 2) * 0.5 + 0.5;
  h += hills * hills * 4.5 * inland;
  h += 0.08 * bumpNoise(x * 0.05, z * 0.05) * (1 - smoothstep(0.9, 1.1, c));
  return h;
}

/** Terrain with the central office plot levelled. */
function baseHeight(x: number, z: number): number {
  const t = 1 - smoothstep(PLAZA_RADIUS + 2, PLAZA_RADIUS + 28, Math.hypot(x, z));
  return lerp(rawHeight(x, z), PLAZA_HEIGHT, t);
}

// ---------------------------------------------------------------------------
// Roads

/** `heights` is the road surface height at each point: smoothed along the road so it never bumps. */
export type Road = { id: string; points: Vector3[]; heights: number[]; closed: boolean; major: boolean; width?: number };

const TAU = Math.PI * 2;
const polar = (a: number, r: number) => new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
const ringRadius = (a: number) => 150 + 14 * Math.sin(3 * a + 1) + 8 * Math.sin(5 * a + 2);

function sampleCurve(curve: CatmullRomCurve3, spacing: number): Vector3[] {
  return curve.getSpacedPoints(Math.max(2, Math.round(curve.getLength() / spacing)));
}

function buildRoads(): Road[] {
  const roads: Omit<Road, "heights">[] = [];
  const ringCtrl = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * TAU;
    return polar(a, ringRadius(a));
  });
  roads.push({ id: "ring", points: sampleCurve(new CatmullRomCurve3(ringCtrl, true), 3), closed: true, major: true });

  // Avenues from the office plaza out to the ring road.
  [0.35, 2.45, 4.4].forEach((a, i) => {
    const r1 = ringRadius(a);
    const ctrl = [polar(a, PLAZA_RADIUS - 8), polar(a + 0.05, (PLAZA_RADIUS + r1) / 2), polar(a, r1)];
    roads.push({ id: `avenue-${i}`, points: sampleCurve(new CatmullRomCurve3(ctrl, false, "centripetal"), 3), closed: false, major: false });
  });

  // Beach access roads: from the ring outward until the ground turns to sand.
  [1.35, 3.95].forEach((a, i) => {
    const r0 = ringRadius(a);
    let r = r0 + 10;
    while (r < ISLAND_RADIUS * 1.4 && baseHeight(Math.cos(a) * r, Math.sin(a) * r) > 2.4) r += 2;
    const ctrl = [polar(a, r0), polar(a - 0.04, (r0 + r) / 2), polar(a - 0.02, r - 2)];
    roads.push({ id: `beach-${i}`, points: sampleCurve(new CatmullRomCurve3(ctrl, false, "centripetal"), 3), closed: false, major: false });
  });
  return levelRoads(roads);
}

/** Box-blur heights along the road (wrapping for loops), several passes. */
function smoothAlong(h: number[], closed: boolean, radius: number, passes: number): number[] {
  const n = h.length;
  let cur = h;
  for (let p = 0; p < passes; p++) {
    const next = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let cnt = 0;
      for (let k = -radius; k <= radius; k++) {
        let j = i + k;
        if (closed) j = ((j % (n - 1)) + (n - 1)) % (n - 1);
        else if (j < 0 || j >= n) continue;
        sum += cur[j];
        cnt++;
      }
      next[i] = sum / cnt;
    }
    cur = next;
  }
  return cur;
}

/** Give each road a smooth height profile; side roads are pinned to meet the plaza and ring exactly. */
function levelRoads(raw: Omit<Road, "heights">[]): Road[] {
  const ring = raw[0];
  const ringH = smoothAlong(ring.points.map((p) => baseHeight(p.x, p.z)), true, 24, 4);
  ringH[ringH.length - 1] = ringH[0];
  const ringAt = (p: Vector3) => {
    let best = 0;
    let bd = Infinity;
    ring.points.forEach((q, i) => {
      const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return ringH[best];
  };
  return raw.map((road, idx) => {
    if (idx === 0) return { ...road, heights: ringH };
    const pts = road.points;
    const n = pts.length;
    const h = smoothAlong(pts.map((p) => baseHeight(p.x, p.z)), false, 12, 4);
    const start = road.id.startsWith("avenue") ? PLAZA_HEIGHT : ringAt(pts[0]);
    const end = road.id.startsWith("avenue") ? ringAt(pts[n - 1]) : h[n - 1];
    const d0 = start - h[0];
    const d1 = end - h[n - 1];
    return { ...road, heights: h.map((v, i) => v + lerp(d0, d1, i / (n - 1))) };
  });
}

export const ROADS = buildRoads();

// Spatial hash of road segments so per-vertex "distance to nearest road" stays cheap.
const CELL = 20;
export const ROAD_INFLUENCE = ROAD_WIDTH / 2 + 14;
type Seg = readonly [number, number, number, number, number, number];
const cells = new Map<number, Seg[]>();
const cellKey = (ix: number, iz: number) => (ix + 512) * 1024 + (iz + 512);

function indexRoad(road: Road) {
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i];
    const b = road.points[i + 1];
    const seg: Seg = [a.x, a.z, b.x, b.z, road.heights[i], road.heights[i + 1]];
    const x0 = Math.floor((Math.min(a.x, b.x) - ROAD_INFLUENCE) / CELL);
    const x1 = Math.floor((Math.max(a.x, b.x) + ROAD_INFLUENCE) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - ROAD_INFLUENCE) / CELL);
    const z1 = Math.floor((Math.max(a.z, b.z) + ROAD_INFLUENCE) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = cellKey(ix, iz);
        const list = cells.get(k);
        if (list) list.push(seg);
        else cells.set(k, [seg]);
      }
    }
  }
}
ROADS.forEach(indexRoad);

/**
 * Adds roads laid out after the island (driveways to the towers). Must run before the terrain
 * mesh is built so the ground is carved under them too.
 */
export function addRoads(extra: Road[]) {
  for (const road of extra) {
    if (ROADS.some((r) => r.id === road.id)) continue; // already added (hot reload)
    ROADS.push(road);
    indexRoad(road);
  }
}

const nearest = { d: Infinity, x: 0, z: 0, h: 0 };

/** Distance to the nearest road centreline (Infinity when far away), the closest point on it and the road height there. */
export function nearestRoad(x: number, z: number): { d: number; x: number; z: number; h: number } {
  nearest.d = Infinity;
  const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return nearest;
  for (const [ax, az, bx, bz, ha, hb] of list) {
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / len2, 0), 1);
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < nearest.d) {
      nearest.d = d;
      nearest.x = px;
      nearest.z = pz;
      nearest.h = lerp(ha, hb, t);
    }
  }
  return nearest;
}

/** Final ground height: base terrain with a flat corridor carved under every road. */
export function groundHeight(x: number, z: number): number {
  const base = baseHeight(x, z);
  const n = nearestRoad(x, z);
  if (n.d >= ROAD_INFLUENCE) return base;
  return lerp(base, n.h, 1 - smoothstep(ROAD_WIDTH / 2 + 3, ROAD_INFLUENCE, n.d));
}

// ---------------------------------------------------------------------------
// Terrain mesh

const C = {
  sandDry: new Color("#ecdcb2"),
  sandWet: new Color("#cdb68b"),
  sandUnder: new Color("#d8c59a"),
  grassA: new Color("#5b8a35"),
  grassB: new Color("#86a34a"),
  grassDark: new Color("#3f6a28"),
  dirt: new Color("#7d6c55"),
};

export type TerrainData = { geometry: PlaneGeometry; heightTexture: DataTexture };

let terrainCache: TerrainData | null = null;

export function getTerrain(): TerrainData {
  if (terrainCache) return terrainCache;
  const geometry = new PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  const count = pos.count;
  const heights = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const h = groundHeight(pos.getX(i), pos.getZ(i));
    pos.setY(i, h);
    heights[i] = h;
  }
  geometry.computeVertexNormals();

  const normals = geometry.attributes.normal;
  const colors = new Float32Array(count * 3);
  const grass = new Color();
  const sand = new Color();
  const out = new Color();
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = heights[i];
    const fine = bumpNoise(x * 0.25, z * 0.25);

    grass.copy(C.grassA).lerp(C.grassB, smoothstep(-0.4, 0.6, patchNoise(x * 0.02, z * 0.02)));
    grass.lerp(C.grassDark, smoothstep(0.05, 0.5, forestAmount(x, z)) * 0.65);

    if (h < 0.2) sand.copy(C.sandUnder).lerp(C.sandWet, smoothstep(-2, 0.2, h));
    else sand.copy(C.sandWet).lerp(C.sandDry, smoothstep(0.2, 0.9, h));

    out.copy(grass).lerp(sand, 1 - smoothstep(2.15, 2.6, h + fine * 0.3));
    out.lerp(C.dirt, smoothstep(0.9, 0.75, normals.getY(i)) * 0.8);
    const road = nearestRoad(x, z).d;
    out.lerp(C.dirt, (1 - smoothstep(ROAD_WIDTH / 2 + 2, ROAD_WIDTH / 2 + 4, road)) * 0.35 * smoothstep(2.2, 2.8, h));
    out.multiplyScalar(0.94 + 0.06 * fine);
    colors[i * 3] = out.r;
    colors[i * 3 + 1] = out.g;
    colors[i * 3 + 2] = out.b;
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));

  // Height map for the water shader (depth tint and shore foam). Row 0 is z = -size/2,
  // matching uv = xz / size + 0.5 in the shader.
  const side = TERRAIN_SEGMENTS + 1;
  const data = new Uint8Array(side * side);
  for (let i = 0; i < count; i++) {
    const t = (heights[i] - HEIGHT_MIN) / (HEIGHT_MAX - HEIGHT_MIN);
    data[i] = Math.round(Math.min(Math.max(t, 0), 1) * 255);
  }
  const heightTexture = new DataTexture(data, side, side, RedFormat, UnsignedByteType);
  heightTexture.unpackAlignment = 1;
  heightTexture.minFilter = LinearFilter;
  heightTexture.magFilter = LinearFilter;
  heightTexture.needsUpdate = true;

  terrainCache = { geometry, heightTexture };
  return terrainCache;
}
