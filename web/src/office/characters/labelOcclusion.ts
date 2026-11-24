// Whether a character's head can be seen from the camera, for its name tag. A ray from the camera
// to the head against what the follow camera already collides with: inside a building its floor
// (walls, the Core, partitions, floor and ceiling, no chairs or low tables), outdoors the
// buildings. In the Dollhouse the cut-away tower hides nothing, so nothing is tested. The player's
// own body hides tags too (`behindPlayer`): a tag never draws over the player's head.

import type { Vector3 } from "three";
import type { RayWorld } from "../explore/followCamera";
import { interiorCameraWorld } from "../explore/interiorCamera";
import { buildingKey } from "../interior/building";
import { interiorSession } from "../interior/interiorStore";
import { raycastBuildings } from "../world/colliders";

/** Metres short of the head the ray stops, so the head's own surroundings (a high chair back) never count. */
const SHORT = 0.35;

let world: { key: string; world: RayWorld } | null = null;

function interiorWorld(): RayWorld {
  const key = `${buildingKey()}${interiorSession.level}:${interiorSession.seed}`;
  if (world?.key !== key) world = { key, world: interiorCameraWorld(interiorSession.level, interiorSession.seed) };
  return world.world;
}

/** True when something solid stands between the camera at `from` and the head at `to`. */
export function headHidden(from: Vector3, to: Vector3): boolean {
  if (interiorSession.active && interiorSession.dollhouse) return false;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  const reach = len - SHORT;
  if (reach <= 0) return false;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const hit = interiorSession.active
    ? interiorWorld().cast(from.x, from.y, from.z, ux, uy, uz, reach)
    : raycastBuildings(from.x, from.y, from.z, ux, uy, uz, reach);
  return hit < reach - 1e-3;
}

/**
 * The player's body as an upright cylinder: feet at (x, y, z), `height` tall (shorter seated, so a
 * tag across a meeting table is not hidden by the seated player). Written by Explorer every frame;
 * `on` is false until then. The radius and height are a little generous (the height reaches ~0.4 m
 * over the crown, about half a tag at follow distance), so a tag that would graze the head or
 * shoulders on screen also hides.
 */
export const playerBody = { x: 0, y: 0, z: 0, height: 2.2, on: false };
/** The body's height standing, and seated (crown at about 1.3 m, plus the same margin). */
export const STANDING_BODY_HEIGHT = 2.2;
export const SEATED_BODY_HEIGHT = 1.6;
const BODY = { radius: 0.32 } as const;

/**
 * True when the segment from `from` to `to` passes through the player's body. The near point
 * (the camera) is never inside the body: the follow camera keeps its distance.
 */
export function behindPlayer(from: Vector3, to: Vector3): boolean {
  if (!playerBody.on) return false;
  const ox = from.x - playerBody.x;
  const oz = from.z - playerBody.z;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  // Where the segment is within the radius of the body's axis, in xz: a <= t <= b.
  const a2 = dx * dx + dz * dz;
  if (a2 < 1e-9) return false;
  const b = ox * dx + oz * dz;
  const c = ox * ox + oz * oz - BODY.radius * BODY.radius;
  const disc = b * b - a2 * c;
  if (disc <= 0) return false;
  const sq = Math.sqrt(disc);
  const t0 = Math.max((-b - sq) / a2, 0);
  const t1 = Math.min((-b + sq) / a2, 1);
  if (t0 > t1) return false;
  // Over that stretch the segment's height runs between these two; the body spans feet to crown.
  const y0 = from.y + (to.y - from.y) * t0;
  const y1 = from.y + (to.y - from.y) * t1;
  return Math.min(y0, y1) <= playerBody.y + playerBody.height && Math.max(y0, y1) >= playerBody.y;
}
