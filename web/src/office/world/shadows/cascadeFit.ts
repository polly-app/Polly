// The fitted Shadow_Cascade: where it sits, how big its texels are, when it must re-render and
// how it blends into the Static_Shadow_Map. Pure: no React or three.js imports.
//
// Light space uses the same basis three.js builds for a DirectionalLight's shadow camera that
// looks from `target + lightDir * distance` at `target` with up (0, 1, 0):
//   Z = lightDir, X = normalize(cross(up, Z)), Y = cross(Z, X).
// Snapping the cascade centre's X and Y to whole texels therefore puts the shadow map's texel
// grid at fixed world positions, so static shadows do not shimmer as the cascade follows the
// player (Requirement 11.3).

export type Vec3 = { x: number; y: number; z: number };
export type CascadeFit = { centerLs: Vec3; halfExtent: number; texel: number };
export type LightBasis = { X: Vec3; Y: Vec3; Z: Vec3 };

/** The cascade the ShadowSystem uses. `halfExtent` 40 m on a 2048² map gives 3.9 cm texels. */
export const CASCADE = {
  mapSize: 2048,
  halfExtent: 40,
  /** Requirement 11.2: texels never larger than this. */
  maxTexel: 0.08,
  /** Near_Zone radius the cascade must cover around the camera. */
  nearZone: 25,
  /** Width of the border band over which the cascade blends into the static map (>= 2 m). */
  band: 2.5,
  /** The shadow camera sits this far from the centre, toward the sun. */
  lightDistance: 700,
  near: 1,
  far: 1400,
} as const;

/** The Static_Shadow_Map: the same island area the old single shadow camera covered. */
export const STATIC_SHADOW = { mapSize: 4096, halfExtent: 330, near: 1, far: 1400, lightDistance: 1000 } as const;

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

export function lightBasis(lightDir: Vec3): LightBasis {
  const l = Math.hypot(lightDir.x, lightDir.y, lightDir.z) || 1;
  const Z = { x: lightDir.x / l, y: lightDir.y / l, z: lightDir.z / l };
  // cross((0, 1, 0), Z) = (Z.z, 0, -Z.x); straight overhead, three.js nudges Z, so use +X.
  let X = { x: Z.z, y: 0, z: -Z.x };
  const xl = Math.hypot(X.x, X.z);
  X = xl < 1e-9 ? { x: 1, y: 0, z: 0 } : { x: X.x / xl, y: 0, z: X.z / xl };
  const Y = { x: Z.y * X.z - Z.z * X.y, y: Z.z * X.x - Z.x * X.z, z: Z.x * X.y - Z.y * X.x };
  return { X, Y, Z };
}

export function toLightSpace(p: Vec3, b: LightBasis): Vec3 {
  return { x: dot(p, b.X), y: dot(p, b.Y), z: dot(p, b.Z) };
}

export function fromLightSpace(p: Vec3, b: LightBasis): Vec3 {
  return {
    x: b.X.x * p.x + b.Y.x * p.y + b.Z.x * p.z,
    y: b.X.y * p.x + b.Y.y * p.y + b.Z.y * p.z,
    z: b.X.z * p.x + b.Y.z * p.y + b.Z.z * p.z,
  };
}

/** Rounds the light-space X and Y of the centre to whole texels. Z is left as it is. */
export function snapToTexel(centerLs: Vec3, texel: number): Vec3 {
  return { x: Math.round(centerLs.x / texel) * texel, y: Math.round(centerLs.y / texel) * texel, z: centerLs.z };
}

/**
 * Fits the cascade. The centre is the midpoint of camera and player when the square of side
 * 2 * halfExtent then covers the Near_Zone around the camera (plus one texel of snapping slack)
 * and the player; otherwise (the camera far from the player, e.g. the world-view orbit) it is the
 * player. `halfExtent` is clamped so a texel is at most `maxTexel`.
 */
export function fitCascade(
  camera: Vec3,
  player: Vec3,
  lightDir: Vec3,
  opts: { nearZone: number; mapSize: number; maxTexel: number; halfExtent?: number },
): CascadeFit {
  const b = lightBasis(lightDir);
  const halfExtent = Math.min(opts.halfExtent ?? CASCADE.halfExtent, (opts.maxTexel * opts.mapSize) / 2);
  const texel = (2 * halfExtent) / opts.mapSize;
  const c = toLightSpace(camera, b);
  const p = toLightSpace(player, b);
  const sep = Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y));
  const fits = sep / 2 + opts.nearZone + texel <= halfExtent;
  const centre = fits ? { x: (c.x + p.x) / 2, y: (c.y + p.y) / 2, z: (c.z + p.z) / 2 } : p;
  return { centerLs: snapToTexel(centre, texel), halfExtent, texel };
}

/**
 * Distance in metres from a point to the cascade's edge, measured inward in light space (the
 * square is what the shadow map covers). Negative outside.
 */
export function cascadeEdgeDistance(fit: CascadeFit, pointLs: Vec3): number {
  return fit.halfExtent - Math.max(Math.abs(pointLs.x - fit.centerLs.x), Math.abs(pointLs.y - fit.centerLs.y));
}

/**
 * How much of a point's shadow comes from the cascade, by its distance to the cascade edge: 1 at
 * least `band` inside, 0 at or outside the edge, smoothstep in between (continuous, monotonic).
 * The GLSL in shadowChunks.ts computes the same thing in shadow-map UV.
 */
export function cascadeBlend(distToEdge: number, band: number): number {
  if (distToEdge >= band) return 1;
  if (distToEdge <= 0) return 0;
  const t = distToEdge / band;
  return t * t * (3 - 2 * t);
}

/** False only when the snapped centre and extent are unchanged and no Dynamic_Caster moved. */
export function cascadeNeedsRender(prev: CascadeFit | null, next: CascadeFit, dynamicMoved: boolean): boolean {
  if (!prev || dynamicMoved) return true;
  return (
    prev.centerLs.x !== next.centerLs.x ||
    prev.centerLs.y !== next.centerLs.y ||
    prev.halfExtent !== next.halfExtent
  );
}

/**
 * The cascade's volume as six planes (inside when n·p + d >= 0), packed (nx, ny, nz, d): the
 * light-space square in X and Y, and in Z the shadow camera's depth range.
 */
export function cascadePlanes(
  fit: CascadeFit,
  b: LightBasis,
  depth: { lightDistance: number; near: number; far: number } = CASCADE,
  out: Float32Array = new Float32Array(24),
): Float32Array {
  const { x: cx, y: cy, z: cz } = fit.centerLs;
  const h = fit.halfExtent;
  const pz = cz + depth.lightDistance; // the camera's own Z
  const set = (i: number, n: Vec3, s: number, d: number) => {
    out[i * 4] = n.x * s;
    out[i * 4 + 1] = n.y * s;
    out[i * 4 + 2] = n.z * s;
    out[i * 4 + 3] = d;
  };
  set(0, b.X, 1, -(cx - h));
  set(1, b.X, -1, cx + h);
  set(2, b.Y, 1, -(cy - h));
  set(3, b.Y, -1, cy + h);
  set(4, b.Z, 1, -(pz - depth.far));
  set(5, b.Z, -1, pz - depth.near);
  return out;
}
