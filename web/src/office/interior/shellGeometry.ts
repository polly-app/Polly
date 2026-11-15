// Geometry of a plate shell: the floor and ceiling caps, the sill bands and the merged partition
// walls. Imports three but no React, so Node can build it and count triangles. Everything is
// cached for the whole session (a plate has one shape, so the caches never grow past 3 plates and
// 2 floors), and nothing here is ever disposed.

import { BoxGeometry, BufferGeometry, Shape, ShapeGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { wallLineCorners } from "./panelPosts";
import type { Plate } from "./specialFloors";
import type { FloorLayout } from "./types";

/** Sill band along the foot of the glass, and the post cross-section. */
export const SILL = { height: 0.9, thickness: 0.06 } as const;
export const POST_SIZE = 0.08;

export const triangleCount = (g: BufferGeometry): number => (g.index ? g.index.count : (g.getAttribute("position")?.count ?? 0)) / 3;

const caps = new Map<string, ShapeGeometry>();

/** The floor (`up`) or ceiling (`down`) cap of a plate: its wall octagon, in the plane y = 0. */
export function octagonPlate(plate: Plate, facing: "up" | "down"): ShapeGeometry {
  const key = `${plate.index}:${facing}`;
  let g = caps.get(key);
  if (!g) {
    const pts = wallLineCorners(plate);
    const shape = new Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) shape.lineTo(p[0], p[1]);
    shape.closePath();
    g = new ShapeGeometry(shape).rotateX(facing === "up" ? -Math.PI / 2 : Math.PI / 2);
    caps.set(key, g);
  }
  return g;
}

const sills = new Map<string, BufferGeometry | null>();

/**
 * The sill bands of a plate as one merged geometry, resting on y = 0. With `skipFront` the front
 * face (the CEO office's Big_Window) has no sill. Returns null when there is nothing to draw.
 */
export function sillGeometry(plate: Plate, skipFront: boolean): BufferGeometry | null {
  const key = `${plate.index}:${skipFront}`;
  if (sills.has(key)) return sills.get(key) ?? null;
  const corners = wallLineCorners(plate);
  const parts: BufferGeometry[] = [];
  for (let k = 0; k < 8; k++) {
    if (skipFront && k === 4) continue;
    const [ax, az] = corners[k];
    const [bx, bz] = corners[(k + 1) % 8];
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    // Inward normal: the back edge runs along +x at z = -half, and inward is +z.
    const nx = -dz / length;
    const nz = dx / length;
    const inset = SILL.thickness / 2;
    parts.push(
      new BoxGeometry(length, SILL.height, SILL.thickness)
        .rotateY(-Math.atan2(dz, dx))
        .translate((ax + bx) / 2 + nx * inset, SILL.height / 2, (az + bz) / 2 + nz * inset),
    );
  }
  const merged = parts.length ? mergeGeometries(parts) : null;
  for (const p of parts) p.dispose();
  sills.set(key, merged);
  return merged;
}

const partitions = new WeakMap<FloorLayout, { solid: BufferGeometry | null; glass: BufferGeometry | null; frame: BufferGeometry | null }>();

/** A thin glass wall's frame: a head rail, a base strip and a post at each end. */
function glassFrame(rect: { x0: number; z0: number; x1: number; z1: number }, height: number): BoxGeometry[] {
  const alongX = rect.x1 - rect.x0 >= rect.z1 - rect.z0;
  const len = alongX ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  const t = 0.06;
  const bar = (h: number, y: number) =>
    (alongX ? new BoxGeometry(len, h, t) : new BoxGeometry(t, h, len)).translate(cx, y, cz);
  const post = (s: number) =>
    new BoxGeometry(t, height, t).translate(alongX ? cx + (s * len) / 2 : cx, height / 2, alongX ? cz : cz + (s * len) / 2);
  return [bar(0.06, height - 0.03), bar(0.08, 0.04), post(-1), post(1)];
}

/**
 * The layout's partition walls as merged geometries resting on y = 0: the solid walls, the glass
 * panes and the frames of the glass walls. Each is null when there is none.
 */
export function partitionGeometry(layout: FloorLayout): { solid: BufferGeometry | null; glass: BufferGeometry | null; frame: BufferGeometry | null } {
  const hit = partitions.get(layout);
  if (hit) return hit;
  const box = ({ rect, height }: { rect: { x0: number; z0: number; x1: number; z1: number }; height: number }) =>
    new BoxGeometry(rect.x1 - rect.x0, height, rect.z1 - rect.z0).translate((rect.x0 + rect.x1) / 2, height / 2, (rect.z0 + rect.z1) / 2);
  const walls = layout.walkable.blockers.filter((b) => b.partition);
  const solidParts = walls.filter((b) => !b.glass).map(box);
  const glassParts = walls.filter((b) => b.glass).map(box);
  const frameParts = walls.filter((b) => b.glass).flatMap((b) => glassFrame(b.rect, b.height));
  const merge = (parts: BufferGeometry[]) => {
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const p of parts) p.dispose();
    return merged;
  };
  const out = { solid: merge(solidParts), glass: merge(glassParts), frame: merge(frameParts) };
  partitions.set(layout, out);
  return out;
}
