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
 * The sill bands of a plate as one merged geometry, resting on y = 0. With `skipBack` the back
 * face (the CEO office's Big_Window) has no sill. Returns null when there is nothing to draw.
 */
export function sillGeometry(plate: Plate, skipBack: boolean): BufferGeometry | null {
  const key = `${plate.index}:${skipBack}`;
  if (sills.has(key)) return sills.get(key) ?? null;
  const corners = wallLineCorners(plate);
  const parts: BufferGeometry[] = [];
  for (let k = 0; k < 8; k++) {
    if (skipBack && k === 0) continue;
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

const partitions = new WeakMap<FloorLayout, BufferGeometry | null>();

/** The layout's partition walls as one merged geometry resting on y = 0, or null when it has none. */
export function partitionGeometry(layout: FloorLayout): BufferGeometry | null {
  if (partitions.has(layout)) return partitions.get(layout) ?? null;
  const parts = layout.walkable.blockers
    .filter((b) => b.partition)
    .map(({ rect, height }) =>
      new BoxGeometry(rect.x1 - rect.x0, height, rect.z1 - rect.z0).translate((rect.x0 + rect.x1) / 2, height / 2, (rect.z0 + rect.z1) / 2),
    );
  const merged = parts.length ? mergeGeometries(parts) : null;
  for (const p of parts) p.dispose();
  partitions.set(layout, merged);
  return merged;
}
