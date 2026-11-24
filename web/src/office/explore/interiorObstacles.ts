// The one place explore reads the HQ interior's collision data. Pure: no React, no three.js.
//
// Movement: the wall octagon and the walkable extensions (the entrance corridor) become wall
// segments along the outline of their union, and every blocker of `layout.walkable.blockers`
// becomes an oriented box at its real size. The body keeps BODY_RADIUS from all of them, with no
// extra margin, so it can walk right up to what it sees.
//
// Camera: a copy of the layout without the blockers that should not push the camera in (low or
// thin pieces), for `interiorCast`.

import { BODY_RADIUS } from "./constants";
import type { World } from "./movement";
import { type Box2, type Obstacle, obstaclesNear } from "./slide";
import { isCameraOccluder } from "./occlusionEase";
import { currentBuilding, entranceDrop } from "../interior/building";
import { floorY, WALL_INSET } from "../interior/dimensions";
import { insideOctagon, rectContains } from "../interior/geom";
import { frameLot, localToWorld, worldToLocal } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { layoutFor } from "../interior/layouts";
import { plateFor } from "../interior/specialFloors";
import type { Blocker, FloorLayout, Rect } from "../interior/types";

/**
 * A blocker may carry a turn about its rect's centre (radians, a three.js `rotation.y`), with
 * `rect` its unturned extent. Layouts without it are axis-aligned.
 */
type MaybeTurned = Blocker & { angle?: number };

type Seg = [number, number, number, number];

/** Corners of a plate's wall octagon (the glass line inset by WALL_INSET), counter-clockwise from +x. */
function octagonCorners(level: number): [number, number][] {
  const plate = plateFor(level);
  const h = plate.half - WALL_INSET;
  const k = plate.diag - WALL_INSET * Math.SQRT2 - h; // where a straight face meets a diagonal
  return [
    [h, -k], [h, k], [k, h], [-k, h],
    [-h, k], [-h, -k], [-k, -h], [k, -h],
  ];
}

const EPS = 1e-6;

/** A convex region that reports the parameter interval of segment a->b lying strictly inside it, or null. */
type Region = { clip(ax: number, az: number, bx: number, bz: number): [number, number] | null };

function rectRegion(r: Rect): Region {
  return {
    clip(ax, az, bx, bz) {
      let t0 = 0;
      let t1 = 1;
      const slab = (a: number, b: number, lo: number, hi: number): boolean => {
        const d = b - a;
        if (Math.abs(d) < 1e-12) return a > lo + EPS && a < hi - EPS;
        let u = (lo + EPS - a) / d;
        let v = (hi - EPS - a) / d;
        if (u > v) [u, v] = [v, u];
        t0 = Math.max(t0, u);
        t1 = Math.min(t1, v);
        return t0 < t1;
      };
      return slab(ax, bx, r.x0, r.x1) && slab(az, bz, r.z0, r.z1) ? [t0, t1] : null;
    },
  };
}

function octagonRegion(level: number): Region {
  const plate = plateFor(level);
  return {
    clip(ax, az, bx, bz) {
      // The octagon is the intersection of 8 half-planes: clip against each.
      const h = plate.half - WALL_INSET;
      const d = plate.diag - WALL_INSET * Math.SQRT2;
      const planes: [number, number, number][] = [
        [1, 0, h], [-1, 0, h], [0, 1, h], [0, -1, h],
        [1, 1, d], [1, -1, d], [-1, 1, d], [-1, -1, d],
      ];
      let t0 = 0;
      let t1 = 1;
      for (const [nx, nz, off] of planes) {
        const scale = Math.hypot(nx, nz);
        const fa = (nx * ax + nz * az) / scale - (off / scale - EPS);
        const fb = (nx * bx + nz * bz) / scale - (off / scale - EPS);
        // Inside where f < 0.
        if (fa >= 0 && fb >= 0) return null;
        if (fa >= 0 || fb >= 0) {
          const t = fa / (fa - fb);
          if (fa >= 0) t0 = Math.max(t0, t);
          else t1 = Math.min(t1, t);
        }
      }
      return t0 < t1 ? [t0, t1] : null;
    },
  };
}

/** The parts of a segment that lie outside every region. */
function subtract(seg: Seg, regions: readonly Region[]): Seg[] {
  const [ax, az, bx, bz] = seg;
  const cuts: [number, number][] = [];
  for (const r of regions) {
    const c = r.clip(ax, az, bx, bz);
    if (c) cuts.push(c);
  }
  cuts.sort((p, q) => p[0] - q[0]);
  const keep: Seg[] = [];
  let t = 0;
  const at = (u: number): [number, number] => [ax + (bx - ax) * u, az + (bz - az) * u];
  for (const [c0, c1] of cuts) {
    if (c0 > t + EPS) keep.push([...at(t), ...at(c0)]);
    t = Math.max(t, c1);
  }
  if (t < 1 - EPS) keep.push([...at(t), ...at(1)]);
  return keep;
}

/**
 * The walls of a floor in HQ-local coordinates: the outline of (wall octagon union walkable
 * extensions). Each piece's edges, minus whatever lies inside another piece.
 */
export function interiorWallSegments(layout: FloorLayout): Seg[] {
  const corners = octagonCorners(layout.level);
  const octEdges: Seg[] = corners.map((p, i) => {
    const q = corners[(i + 1) % corners.length];
    return [p[0], p[1], q[0], q[1]];
  });
  const extRegions = layout.walkable.extensions.map(rectRegion);
  const out: Seg[] = [];
  for (const e of octEdges) out.push(...subtract(e, extRegions));
  const oct = octagonRegion(layout.level);
  layout.walkable.extensions.forEach((r, i) => {
    const edges: Seg[] = [
      [r.x0, r.z0, r.x1, r.z0],
      [r.x1, r.z0, r.x1, r.z1],
      [r.x1, r.z1, r.x0, r.z1],
      [r.x0, r.z1, r.x0, r.z0],
    ];
    const others = [oct, ...extRegions.filter((_, j) => j !== i)];
    for (const e of edges) out.push(...subtract(e, others));
  });
  return out;
}

/** A blocker's footprint as an oriented box, HQ-local. */
export function blockerBox(b: MaybeTurned): Box2 {
  const { x0, z0, x1, z1 } = b.rect;
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, yaw: b.angle ?? 0 };
}

/** Every obstacle of a floor in HQ-local coordinates. */
export function interiorObstaclesLocal(layout: FloorLayout): Obstacle[] {
  const out: Obstacle[] = interiorWallSegments(layout).map(([ax, az, bx, bz]) => ({ kind: "segment", ax, az, bx, bz }));
  for (const b of layout.walkable.blockers) out.push({ kind: "box", box: blockerBox(b) });
  return out;
}

/** The same obstacles moved into world coordinates (the HQ frame is a rotation by HQ.ry plus a shift). */
export function toWorld(o: Obstacle): Obstacle {
  if (o.kind === "segment") {
    const [ax, az] = localToWorld(o.ax, o.az);
    const [bx, bz] = localToWorld(o.bx, o.bz);
    return { kind: "segment", ax, az, bx, bz };
  }
  if (o.kind === "circle") {
    const [x, z] = localToWorld(o.x, o.z);
    return { kind: "circle", x, z, r: o.r };
  }
  const [cx, cz] = localToWorld(o.box.cx, o.box.cz);
  return { kind: "box", box: { ...o.box, cx, cz, yaw: o.box.yaw + frameLot().ry } };
}

const worldCache = new WeakMap<FloorLayout, Obstacle[]>();

/** Every obstacle of a floor in world coordinates, built once per layout object. */
export function interiorObstacles(layout: FloorLayout): Obstacle[] {
  let all = worldCache.get(layout);
  if (!all) {
    all = interiorObstaclesLocal(layout).map(toWorld);
    worldCache.set(layout, all);
  }
  return all;
}

/** True when HQ-local (x, z) is on the floor at all: inside the wall octagon or a walkable extension. */
export function onInteriorFloor(layout: FloorLayout, x: number, z: number): boolean {
  return insideOctagon(x, z, 0, plateFor(layout.level)) || layout.walkable.extensions.some((r) => rectContains(r, x, z));
}

/**
 * Blockers other features put up for a while, in world coordinates, on the floor the player is on
 * (the meeting hall's doorways for someone not invited, office/meeting/hallGate.ts). Empty
 * almost always; the owner clears it.
 */
export const extraObstacles: Obstacle[] = [];

/**
 * The movement controller's view of the HQ interior while Interior_Active: walls and blockers
 * as slide obstacles at Body_Radius, a flat floor.
 */
export const interiorSlideWorld: World = {
  isWalkable(x, z) {
    const [lx, lz] = worldToLocal(x, z);
    return onInteriorFloor(layoutFor(interiorSession.level, interiorSession.seed), lx, lz);
  },
  // Flat, but for the steps up from a tower's vestibule into its lobby (building.ts).
  groundHeight(x, z) {
    const floor = floorY(interiorSession.level, frameLot().baseY);
    if (interiorSession.level !== 0) return floor;
    return floor - entranceDrop(currentBuilding(), worldToLocal(x, z)[1]);
  },
  obstacles(x, _y, z, range) {
    const near = obstaclesNear(interiorObstacles(layoutFor(interiorSession.level, interiorSession.seed)), x, z, range);
    return extraObstacles.length ? near.concat(obstaclesNear(extraObstacles, x, z, range)) : near;
  },
  radius: BODY_RADIUS,
};

// --- Camera ----------------------------------------------------------------------------------

const cameraCache = new WeakMap<FloorLayout, FloorLayout>();

/**
 * The layout as the follow camera sees it: the same walls, core and floor, without the blockers
 * that sit below chest height or are too small to matter (chairs, stools, plants, low tables).
 * A shallow copy; the original layout is not touched.
 */
export function cameraLayout(layout: FloorLayout): FloorLayout {
  let cam = cameraCache.get(layout);
  if (!cam) {
    const blockers = layout.walkable.blockers.filter((b) =>
      isCameraOccluder({ top: b.height, extentX: b.rect.x1 - b.rect.x0, extentZ: b.rect.z1 - b.rect.z0, interior: true }),
    );
    cam = { ...layout, walkable: { ...layout.walkable, blockers } };
    cameraCache.set(layout, cam);
  }
  return cam;
}
