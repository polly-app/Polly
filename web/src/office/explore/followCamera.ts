// Third-person camera maths: the orbit rig, collision, and the flight between camera modes.
import { Vector3 } from "three";
import { CAM } from "./constants";
import { rayToTowers, surfaceHeight } from "./walkable";
import { raycastBuildings } from "../world/colliders";

/** Camera orbit around the character: yaw (forward is (sin yaw, cos yaw)), pitch above the horizon, distance. */
export type Rig = { yaw: number; pitch: number; dist: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function defaultRig(yaw: number): Rig {
  return { yaw, pitch: CAM.defaultPitch, dist: CAM.defaultDist };
}

/** Mouse look: dx/dy in pixels. */
export function lookRig(r: Rig, dx: number, dy: number): Rig {
  return {
    yaw: wrapAngle(r.yaw - dx * CAM.lookSpeed),
    pitch: clamp(r.pitch + dy * CAM.lookSpeed, CAM.minPitch, CAM.maxPitch),
    dist: r.dist,
  };
}

/** Frame-rate independent blend factor for a time constant. */
export function damp(dt: number, tau: number): number {
  return tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
}

const dir = new Vector3();

/**
 * What the camera collides with. The default (no `RayWorld`) is the outdoor world: the building
 * colliders, the coarse tower prisms and the terrain. The HQ interior passes its own: a ray
 * cast against the floor's layout, with no towers and no terrain.
 */
export type RayWorld = {
  /** Distance along a unit ray to the first obstacle, or `maxDist` when there is none. */
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number;
  terrain: boolean;
  towers: boolean;
};

/** Unit vector from the orbit point towards the camera. */
export function backDirection(yaw: number, pitch: number, out: Vector3): Vector3 {
  const h = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * h, Math.sin(pitch), -Math.cos(yaw) * h);
}

const side = new Vector3();
const up = new Vector3();
const hits: number[] = [0, 0, 0, 0, 0];
const OFFSETS: [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
/** Half the width of the ray bundle, about the camera's near-plane size. */
const BUNDLE = 0.24;
/** Gap kept between the camera and a surface it would otherwise touch. */
const SURFACE_GAP = 0.3;
/**
 * How far past the nearest surface the camera itself may be while easing in: less than the near
 * plane distance (0.3 m), so the near plane is still on the player's side and the surface is
 * clipped away rather than drawn from behind.
 */
const NEAR_SLACK = 0.2;

/**
 * How far the camera can sit from `from` along unit `d` before it would be inside a building or
 * under the ground, as two numbers. `distance`: where it should sit, from a bundle of five
 * parallel rays (so the near plane doesn't slice into a wall at a grazing angle) where the
 * second-nearest hit counts, so one thin lamp post doesn't yank the camera in. `limit`: the
 * farthest it may sit right now while its near plane stays in front of that same surface. The occlusion easing eases toward `distance` and never goes past `limit`.
 */
export function clearSpan(from: Vector3, d: Vector3, maxDist: number, world?: RayWorld): { distance: number; limit: number } {
  const cast = world ? world.cast : raycastBuildings;
  side.set(-d.z, 0, d.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  up.crossVectors(side, d).normalize();
  for (let i = 0; i < OFFSETS.length; i++) {
    const [a, b] = OFFSETS[i];
    const ox = from.x + (side.x * a + up.x * b) * BUNDLE;
    const oy = from.y + (side.y * a + up.y * b) * BUNDLE;
    const oz = from.z + (side.z * a + up.z * b) * BUNDLE;
    hits[i] = cast(ox, oy, oz, d.x, d.y, d.z, maxDist + SURFACE_GAP);
  }
  hits.sort((x, y) => x - y);
  let dist = Math.min(hits[1] - SURFACE_GAP, hits[0] < 0.2 ? hits[0] : Infinity, maxDist);
  // Same rule for the limit: one ray grazing a thin post doesn't count.
  let limit = hits[1] < maxDist + SURFACE_GAP ? hits[1] + NEAR_SLACK : Infinity;
  // Coarse tower prisms too, in case a tower's mesh is still being indexed.
  if (!world || world.towers) {
    const tower = rayToTowers(from.x, from.y, from.z, d.x, d.y, d.z, maxDist, 0.2);
    dist = Math.min(dist, tower);
    if (tower < maxDist) limit = Math.min(limit, tower + NEAR_SLACK);
  }
  dist = Math.max(dist, 0);
  if (world && !world.terrain) return { distance: dist, limit: Math.max(limit, dist) };
  // Terrain: march the ray and stop before it goes under the ground.
  const steps = Math.ceil(dist / 0.5);
  for (let i = 1; i <= steps; i++) {
    const t = (dist * i) / steps;
    const x = from.x + d.x * t;
    const z = from.z + d.z * t;
    if (from.y + d.y * t < Math.max(surfaceHeight(x, z), 0) + CAM.floorClearance) {
      dist = Math.max(t - dist / steps, 0);
      // The ground rises smoothly: it bounds the camera as hard as a wall does.
      limit = Math.min(limit, dist + NEAR_SLACK);
      break;
    }
  }
  return { distance: dist, limit: Math.max(limit, dist) };
}

/** Where the camera should sit along `d`: `clearSpan(...).distance`. Used by the camera flights. */
export function clearDistance(from: Vector3, d: Vector3, maxDist: number, world?: RayWorld): number {
  return clearSpan(from, d, maxDist, world).distance;
}

/**
 * The shoulder pivot: the orbit point moved to the camera's right, but never through a wall
 * (hugging a tower on the right pulls the shoulder offset in).
 */
export function shoulderPivot(head: Vector3, yaw: number, out: Vector3, cast: RayWorld["cast"] = raycastBuildings): Vector3 {
  dir.set(-Math.cos(yaw), 0, Math.sin(yaw));
  const room = cast(head.x, head.y, head.z, dir.x, dir.y, dir.z, CAM.shoulder + 0.5);
  const offset = Math.max(Math.min(CAM.shoulder, room - 0.4), 0);
  return out.copy(head).addScaledVector(dir, offset);
}

/** Spherical offset of a camera position from a point, as a rig. */
export function rigFrom(point: Vector3, camera: Vector3): Rig {
  const dx = camera.x - point.x;
  const dy = camera.y - point.y;
  const dz = camera.z - point.z;
  const h = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.max(h, 1e-6)), dist: Math.max(Math.hypot(h, dy), 0.01) };
}

/** Interpolates two rigs: shortest way round in yaw, logarithmic in distance (a smooth dolly). */
export function mixRig(a: Rig, b: Rig, k: number): Rig {
  return {
    yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * k,
    pitch: a.pitch + (b.pitch - a.pitch) * k,
    dist: Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * k),
  };
}

const outDir = new Vector3();
/**
 * The yaw to fly out to world view along: straight behind (`yaw`) when that way is clear, else the
 * nearest clear way round, trying both sides in growing steps. With nothing clear (rare: towers
 * on every side), the way with the most room. Stops a fly-out behind a player who stands with
 * their back to a tower (the HQ doors) from ending a few metres out, against the glass.
 */
export function clearOutYaw(
  from: Vector3,
  yaw: number,
  pitch: number,
  dist: number,
  clear: (from: Vector3, d: Vector3, maxDist: number) => number = clearDistance,
): number {
  const want = dist * 0.9;
  let best = yaw;
  let bestRoom = -1;
  for (let i = 0; i <= 24; i++) {
    const offset = (Math.ceil(i / 2) * (Math.PI / 12)) * (i % 2 === 0 ? 1 : -1);
    const y = yaw + offset;
    const room = clear(from, backDirection(y, pitch, outDir), dist);
    if (room >= want) return wrapAngle(y);
    if (room > bestRoom) {
      bestRoom = room;
      best = y;
    }
  }
  return wrapAngle(best);
}

/** Smooth start and stop. */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
