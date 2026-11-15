// Culling and level-of-detail selection for Cull_Units (trees, bush chunks, city detail).
// Pure: no React, three.js or DOM imports, so fast-check can drive it without a renderer.
//
// A Cull_Unit is a bounding sphere. Units are stored as a struct of arrays (`centers` holds x, y, z
// per unit, `radii` one radius per unit) so `selectAll` iterates typed arrays without allocating.
//
// Levels: LOD0 is the full model, LOD1 a simplified mesh, LOD2 the far level (an impostor or a
// coarse mesh). The distance used is from the camera to the nearest point of the unit's sphere,
// so a unit counts as near as soon as any part of it is near.
//
// Each LOD boundary k (k = 0 between LOD0 and LOD1 at `near`, k = 1 between LOD1 and LOD2 at
// `far`) has a transition band [start_k, start_k + band] that lies entirely outside the boundary
// distance, so everything closer than `near` is pure LOD0. Inside a band both levels draw with
// complementary dither weights that depend on distance only: the picture never pops. The held
// level (`lod`) changes with hysteresis: it moves up only past the band's centre plus
// `hysteresis` and back down only below the centre minus `hysteresis`. The held level is what
// discrete choices use (which mesh casts the shadow), so they never flicker at a boundary.

export type Sphere = { x: number; y: number; z: number; r: number };
/** A frustum plane. A point p is inside when nx * p.x + ny * p.y + nz * p.z + d >= 0. */
export type Plane = { nx: number; ny: number; nz: number; d: number };
/**
 * `near`: LOD0 everywhere closer than this (the Near_Zone, 25 m). `far`: where the LOD1 to LOD2
 * transition starts. `band`: crossfade width (at least 2 m). `hysteresis`: half-width of the band
 * around each transition's centre in which the held level does not change (1 m). `band` is
 * widened to `2 * hysteresis` when smaller, so the held level only changes inside a crossfade.
 */
export type LodBands = { near: number; far: number; band: number; hysteresis: number };
export type Lod = 0 | 1 | 2;
export type LodPick = {
  /** The held level, with hysteresis. */
  lod: Lod;
  /** The weight the held level draws with, in [0, 1]. 1 when no transition is under way. */
  fade: number;
  /** The level blended with `lod` in a transition band; equals `lod` outside any band. */
  nextLod: Lod;
};

/** A unit set: `count` spheres, centres interleaved (x, y, z) in `centers`. */
export type UnitSet = { centers: Float32Array; radii: Float32Array; count: number };

/** Frustum planes packed as (nx, ny, nz, d) per plane. */
export type PackedPlanes = Float32Array;

export const NEAR_ZONE = 25;

export function packPlanes(planes: readonly Plane[], out: Float32Array = new Float32Array(planes.length * 4)): Float32Array {
  planes.forEach((p, i) => {
    out[i * 4] = p.nx;
    out[i * 4 + 1] = p.ny;
    out[i * 4 + 2] = p.nz;
    out[i * 4 + 3] = p.d;
  });
  return out;
}

/** True unless the sphere lies entirely on the outside of one of the planes. */
export function sphereInFrustum(s: Sphere, planes: readonly Plane[]): boolean {
  for (const p of planes) if (p.nx * s.x + p.ny * s.y + p.nz * s.z + p.d < -s.r) return false;
  return true;
}

function sphereInPacked(x: number, y: number, z: number, r: number, planes: PackedPlanes): boolean {
  for (let i = 0; i < planes.length; i += 4) {
    if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -r) return false;
  }
  return true;
}

/** Start of the crossfade band of boundary k (0: LOD0/LOD1, 1: LOD1/LOD2). */
function bandStart(k: 0 | 1, bands: LodBands): number {
  return k === 0 ? bands.near : Math.max(bands.far, bands.near + bandWidth(bands));
}
function bandWidth(bands: LodBands): number {
  return Math.max(bands.band, 2 * bands.hysteresis);
}

/**
 * The level for a unit at `distance` (to the nearest point of its sphere) that held `prev`.
 * See the file comment for the rules.
 */
export function selectLod(distance: number, prev: Lod, bands: LodBands): LodPick {
  const w = bandWidth(bands);
  const h = Math.min(bands.hysteresis, w / 2);
  const c0 = bandStart(0, bands) + w / 2;
  const c1 = bandStart(1, bands) + w / 2;
  let lod: Lod = prev;
  if (lod === 0 && distance > c0 + h) lod = 1;
  if (lod === 1 && distance > c1 + h) lod = 2;
  if (lod === 2 && distance < c1 - h) lod = 1;
  if (lod === 1 && distance < c0 - h) lod = 0;
  // Crossfade by distance alone: weight of the upper level of the band the distance lies in.
  for (const k of [0, 1] as const) {
    const s = bandStart(k, bands);
    if (distance > s && distance < s + w) {
      const upper = (distance - s) / w;
      const low = k as Lod;
      const high = (k + 1) as Lod;
      if (lod === low) return { lod, fade: 1 - upper, nextLod: high };
      if (lod === high) return { lod, fade: upper, nextLod: low };
    }
  }
  return { lod, fade: 1, nextLod: lod };
}

/** Distance from the point to the nearest point of the sphere (0 inside it). */
function surfaceDistance(cx: number, cy: number, cz: number, x: number, y: number, z: number, r: number): number {
  const dx = x - cx;
  const dy = y - cy;
  const dz = z - cz;
  return Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - r);
}

/**
 * Culls and picks levels for every unit. `prev` holds the held level of each unit from the last
 * call and is updated in place (it is the hysteresis state). Units not in the frustum still get
 * their held level updated, so a unit that comes into view already has the right one.
 * `out.next` and `out.fade` follow `selectLod`. Allocation-free.
 */
export function selectAll(
  camera: { x: number; y: number; z: number; planes: PackedPlanes },
  units: UnitSet,
  prev: Uint8Array,
  bands: LodBands,
  out: { lod: Uint8Array; next: Uint8Array; visible: Uint8Array; fade: Float32Array },
): void {
  const { centers, radii, count } = units;
  for (let i = 0; i < count; i++) {
    const x = centers[i * 3];
    const y = centers[i * 3 + 1];
    const z = centers[i * 3 + 2];
    const r = radii[i];
    out.visible[i] = sphereInPacked(x, y, z, r, camera.planes) ? 1 : 0;
    const pick = selectLod(surfaceDistance(camera.x, camera.y, camera.z, x, y, z, r), prev[i] as Lod, bands);
    prev[i] = pick.lod;
    out.lod[i] = pick.lod;
    out.next[i] = pick.nextLod;
    out.fade[i] = pick.fade;
  }
}

/**
 * Marks the units whose sphere intersects the shadow cascade's volume (given as planes), whether
 * or not they are in the camera frustum: a tree behind the camera still shades the ground in front.
 */
export function selectShadowCasters(cascadePlanes: PackedPlanes, units: UnitSet, out: Uint8Array): void {
  const { centers, radii, count } = units;
  for (let i = 0; i < count; i++) {
    out[i] = sphereInPacked(centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2], radii[i], cascadePlanes) ? 1 : 0;
  }
}

/**
 * Horizontal Detail_Cull gate (Interior_Active): keeps units whose bounding circle comes within
 * `dist` of (px, pz). Same rule as `detailCullCore.selectVisible`. Writes 0 into `visible` for
 * the units it removes.
 */
export function detailGate(units: UnitSet, px: number, pz: number, dist: number, visible: Uint8Array): void {
  const { centers, radii, count } = units;
  for (let i = 0; i < count; i++) {
    const d = Math.hypot(centers[i * 3] - px, centers[i * 3 + 2] - pz);
    if (Math.max(0, d - radii[i]) > dist) visible[i] = 0;
  }
}

/**
 * The dither code for one drawn copy of a unit, as written into the per-instance `aDither`
 * attribute. 0 draws every pixel. A positive value t hides the pixels whose Bayer threshold is at
 * least 1 - t (the lower level of a band); a negative value -s hides those below s (the upper
 * level). Lower level weight w and upper level weight 1 - w give t = 1 - w and s = w: the two
 * copies cover complementary pixel sets, so the sum is always exactly one full unit.
 */
export function ditherCode(level: Lod, otherLevel: Lod, weight: number): number {
  if (weight >= 1 || level === otherLevel) return 0;
  if (level < otherLevel) return 1 - weight; // lower level, keeps threshold < weight
  return -(1 - weight); // upper level, keeps threshold >= 1 - weight
}

/** The 4x4 Bayer threshold at pixel (x, y), in (0, 1). Matches the GLSL in ditherMaterial.ts. */
export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;
export function bayer4(x: number, y: number): number {
  return (BAYER4[(x & 3) + (y & 3) * 4] + 0.5) / 16;
}

/** Whether a pixel with Bayer threshold b is drawn for dither code `code` (see `ditherCode`). */
export function ditherKeeps(code: number, b: number): boolean {
  if (code > 0) return b < 1 - code;
  if (code < 0) return b >= -code;
  return true;
}
