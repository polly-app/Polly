// What the player collides with, read for the dev tools (scene_query, the "collision" debug
// view). Read-only: the same functions movement uses, nothing is changed.
//
// Three kinds, as the app keeps them:
// - Interior blockers: `layout.walkable.blockers` of the floor the player is on, HQ-local
//   rects with an optional turn and a height (explore/interiorObstacles.ts), moved to world
//   metres here. Exact: these boxes are what the body slides against indoors.
// - Interior walls: the wall octagon's segments (the same file), from the floor up.
// - Mesh colliders: static meshes registered with world/colliders.ts. Their list is private;
//   colliderQueue's `isBuilt(mesh)` says whether a mesh's BVH is built, so a mesh still queued
//   is not found. The BVH is per triangle; the dev tools show its world box only.
// - Tower footprints outdoors (explore/outdoorObstacles.ts `towerObstacles`), from lot data.

import type { Mesh, Object3D } from "three";
import { playerPose } from "../explore/Explorer";
import { blockerBox, interiorWallSegments, toWorld } from "../explore/interiorObstacles";
import { towerObstacles } from "../explore/outdoorObstacles";
import type { Obstacle } from "../explore/slide";
import { clearHeight, floorY } from "../interior/dimensions";
import { frameLot, localToWorld } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { layoutFor } from "../interior/layouts";
import { isBuilt } from "../world/colliderQueue";
import { type Aabb, aabbOverlap, round, yawBoxExtent } from "./devMath";

export type DevBlocker = {
  kind: string;
  /** World centre, half sizes in the box's own frame, and its turn (three.js rotation.y). */
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  yaw: number;
  y0: number;
  y1: number;
};

export type DevWall = { ax: number; az: number; bx: number; bz: number; y0: number; y1: number };

/** The current floor's blockers in world metres, or none outdoors. */
export function interiorBlockers(): DevBlocker[] {
  if (!interiorSession.active) return [];
  const layout = layoutFor(interiorSession.level, interiorSession.seed);
  const y0 = floorY(interiorSession.level, frameLot().baseY);
  return layout.walkable.blockers.map((b) => {
    const w = toWorld({ kind: "box", box: blockerBox(b) });
    const box = w.kind === "box" ? w.box : { cx: 0, cz: 0, hx: 0, hz: 0, yaw: 0 };
    return { kind: b.glass ? "glass" : b.partition ? "partition" : b.kind, ...box, y0, y1: y0 + b.height };
  });
}

/** The current floor's wall segments in world metres, floor to ceiling. */
export function interiorWalls(): DevWall[] {
  if (!interiorSession.active) return [];
  const layout = layoutFor(interiorSession.level, interiorSession.seed);
  const y0 = floorY(interiorSession.level, frameLot().baseY);
  const y1 = y0 + clearHeight(interiorSession.level);
  return interiorWallSegments(layout).map(([ax, az, bx, bz]) => {
    const [wax, waz] = localToWorld(ax, az);
    const [wbx, wbz] = localToWorld(bx, bz);
    return { ax: wax, az: waz, bx: wbx, bz: wbz, y0, y1 };
  });
}

/** Tower footprints within `range` of (x, z), outdoors (lot outlines; no height in the data). */
export const towerFootprints = (x: number, z: number, range: number): Obstacle[] => towerObstacles(x, z, range);

/** Whether a mesh is a static collider with its BVH built (a queued one reads false). */
export const isMeshCollider = (o: Object3D): boolean => (o as Mesh).isMesh === true && isBuilt(o);

/** The world box of a blocker (its turn taken into account). */
export function blockerAabb(b: DevBlocker): Aabb {
  const [ex, ez] = yawBoxExtent(b.hx, b.hz, b.yaw);
  return { min: [b.cx - ex, b.y0, b.cz - ez], max: [b.cx + ex, b.y1, b.cz + ez] };
}

/** A blocker as small JSON. */
export const blockerJson = (b: DevBlocker) => ({
  kind: b.kind,
  center: [round(b.cx), round((b.y0 + b.y1) / 2), round(b.cz)],
  size: [round(b.hx * 2), round(b.y1 - b.y0), round(b.hz * 2)],
  yawDeg: Math.round((b.yaw * 180) / Math.PI),
});

/**
 * The collision this object has, cheaply: whether it is a built mesh collider, and up to three
 * interior blockers of the current floor that overlap its world box (nearest centre first).
 * Null when it has neither. `blockers` is passed in so a query reads the layout once.
 */
export function colliderOf(o: Object3D, box: Aabb | null, blockers: readonly DevBlocker[]) {
  const mesh = isMeshCollider(o);
  let near: DevBlocker[] = [];
  if (box && blockers.length) {
    const cx = (box.min[0] + box.max[0]) / 2;
    const cz = (box.min[2] + box.max[2]) / 2;
    near = blockers
      .filter((b) => aabbOverlap(box, blockerAabb(b)))
      .sort((a, b) => Math.hypot(a.cx - cx, a.cz - cz) - Math.hypot(b.cx - cx, b.cz - cz))
      .slice(0, 3);
  }
  if (!mesh && near.length === 0) return null;
  return { ...(mesh ? { mesh: "BVH built (box in bbox)" } : {}), ...(near.length ? { blockers: near.map(blockerJson) } : {}) };
}

/** Where outdoor footprints are drawn: the player's feet, for the "collision" view. */
export const groundY = (): number => playerPose.y;
