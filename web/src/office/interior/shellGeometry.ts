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
  const key = `${plate.id}:${facing}`;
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
  const key = `${plate.id}:${skipFront}`;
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

const curtains = new Map<string, BufferGeometry>();

/**
 * A department tower's own curtain glass along the wall line, from y = 0 to `height`, as thin
 * panes (both faces). The HQ's plates need none: its facade is the glass. With `doorHalf` the front
 * face keeps a doorway that wide open in the middle (a tower's lobby).
 */
export function curtainGeometry(plate: Plate, height: number, doorHalf = 0): BufferGeometry {
  const key = `${plate.id}:${height}:${doorHalf}`;
  let g = curtains.get(key);
  if (!g) {
    const corners = wallLineCorners(plate);
    const spans: [number, number, number, number][] = [];
    for (let k = 0; k < 8; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 8];
      // Edge 4 is the front face, from +x to -x at z = +half.
      if (k === 4 && doorHalf > 0) {
        spans.push([ax, az, doorHalf, bz], [-doorHalf, az, bx, bz]);
      } else spans.push([ax, az, bx, bz]);
    }
    const parts = spans.map(([ax, az, bx, bz]) =>
      new BoxGeometry(Math.hypot(bx - ax, bz - az), height, 0.012).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, height / 2, (az + bz) / 2),
    );
    g = mergeGeometries(parts) as BufferGeometry;
    for (const p of parts) p.dispose();
    curtains.set(key, g);
  }
  return g;
}

/** Glass partitions: mullion spacing limit, frame sizes and the frosted bands at eye height. */
export const GLASS_FRAME = { maxSpan: 1.5, post: 0.04, depth: 0.06, head: 0.05, shoe: 0.07 } as const;
export const FROST_BANDS: readonly [number, number][] = [[1.0, 1.12], [1.42, 1.48]];

export type PartitionGeometry = {
  solid: BufferGeometry | null;
  glass: BufferGeometry | null;
  frame: BufferGeometry | null;
  frost: BufferGeometry | null;
};

const partitions = new WeakMap<FloorLayout, PartitionGeometry>();

type R = { x0: number; z0: number; x1: number; z1: number };

/** Mullion positions along a glass wall of `len` metres: both ends and every <= maxSpan between. */
export function mullionOffsets(len: number): number[] {
  const n = Math.max(1, Math.ceil(len / GLASS_FRAME.maxSpan - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => -len / 2 + (len * i) / n);
}

/** A thin glass wall's aluminium frame: a head rail, a base shoe and the mullions. */
function glassFrame(rect: R, height: number): BoxGeometry[] {
  const alongX = rect.x1 - rect.x0 >= rect.z1 - rect.z0;
  const len = alongX ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  const { post, depth, head, shoe } = GLASS_FRAME;
  const bar = (h: number, y: number) => (alongX ? new BoxGeometry(len, h, depth) : new BoxGeometry(depth, h, len)).translate(cx, y, cz);
  const mullion = (o: number) => new BoxGeometry(alongX ? post : depth, height, alongX ? depth : post).translate(alongX ? cx + o : cx, height / 2, alongX ? cz : cz + o);
  return [bar(head, height - head / 2), bar(shoe, shoe / 2), ...mullionOffsets(len).map(mullion)];
}

/** The frosted manifestation bands of a glass wall. */
function frostBands(rect: R): BoxGeometry[] {
  const alongX = rect.x1 - rect.x0 >= rect.z1 - rect.z0;
  const len = alongX ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  const t = 0.014;
  return FROST_BANDS.map(([y0, y1]) => (alongX ? new BoxGeometry(len, y1 - y0, t) : new BoxGeometry(t, y1 - y0, len)).translate(cx, (y0 + y1) / 2, cz));
}

/** The pane of a glass wall: 12 mm thick, between the shoe and the head rail. */
function pane(rect: R, height: number): BoxGeometry {
  const alongX = rect.x1 - rect.x0 >= rect.z1 - rect.z0;
  const len = alongX ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const h = height - GLASS_FRAME.head - GLASS_FRAME.shoe;
  const y = GLASS_FRAME.shoe + h / 2;
  const t = 0.012;
  return (alongX ? new BoxGeometry(len, h, t) : new BoxGeometry(t, h, len)).translate((rect.x0 + rect.x1) / 2, y, (rect.z0 + rect.z1) / 2);
}

/**
 * The layout's partition walls as merged geometries resting on y = 0: any solid walls (none in
 * the current layouts), the glass panes, the frames of the glass walls and their frosted bands.
 * Each is null when there is none.
 */
export function partitionGeometry(layout: FloorLayout): PartitionGeometry {
  const hit = partitions.get(layout);
  if (hit) return hit;
  const box = ({ rect, height }: { rect: R; height: number }) =>
    new BoxGeometry(rect.x1 - rect.x0, height, rect.z1 - rect.z0).translate((rect.x0 + rect.x1) / 2, height / 2, (rect.z0 + rect.z1) / 2);
  const walls = layout.walkable.blockers.filter((b) => b.partition);
  const glassWalls = walls.filter((b) => b.glass);
  const merge = (parts: BufferGeometry[]) => {
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const p of parts) p.dispose();
    return merged;
  };
  const out = {
    solid: merge(walls.filter((b) => !b.glass).map(box)),
    glass: merge(glassWalls.map((b) => pane(b.rect, b.height))),
    frame: merge(glassWalls.flatMap((b) => glassFrame(b.rect, b.height))),
    frost: merge(glassWalls.flatMap((b) => frostBands(b.rect))),
  };
  partitions.set(layout, out);
  return out;
}
