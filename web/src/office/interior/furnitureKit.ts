// The furniture kit: one merged, vertex-coloured geometry per furniture type, built from the
// palette of a theme and cached per theme for the whole session (never disposed), plus the pure
// `buildInstanceGroups` that turns a layout into one instance list per type.
//
// Every geometry is centred on its footprint with y = 0 on the floor, and faces its local +z (a
// sofa's seat, a screen, an arcade cabinet's screen; a desk's modesty panel and a chair's open
// side). Sizes come from `FURNITURE_SIZE` and triangle limits from `FURNITURE_TRIANGLES`.

import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial, SphereGeometry, type Color } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FURNITURE_SIZE } from "./furniture";
import { paletteFor, type Palette } from "./palette";
import { triangleCount } from "./shellGeometry";
import type { Theme } from "./themes";
import type { FloorLayout, FurnitureType } from "./types";

export { triangleCount };

/** Every furniture type, in a fixed order. */
export const FURNITURE_TYPES: readonly FurnitureType[] = [
  "desk",
  "chair",
  "monitor",
  "meetingTable",
  "sofa",
  "kitchenCounter",
  "plant",
  "receptionDesk",
  "executiveDesk",
  "wallScreen",
  "coffeeTable",
  "diningTable",
  "gameTable",
  "arcadeCabinet",
];

/** A monitor stands on a desk: its geometry starts at this height (the desk top). */
export const MONITOR_BASE_Y = 0.75;

type Span = readonly [number, number];

/** Gives every vertex of a geometry one colour. */
function paint(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return g;
}

/** A box given by its three extents (x, y, z ranges). 12 triangles. */
function cube(c: Color, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span): BufferGeometry {
  return paint(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), c);
}

/** Four square legs at the corners of a w x d top, `inset` from the edge, `leg` wide, up to `top`. */
function legs(c: Color, w: number, d: number, top: number, leg: number, inset: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (w / 2 - inset - leg / 2);
      const cz = sz * (d / 2 - inset - leg / 2);
      out.push(cube(c, [cx - leg / 2, cx + leg / 2], [0, top], [cz - leg / 2, cz + leg / 2]));
    }
  }
  return out;
}

type Builder = (p: Palette, w: number, d: number, h: number) => BufferGeometry[];

const BUILDERS: Record<FurnitureType, Builder> = {
  desk: (p, w, d, h) => [
    cube(p.deskTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.05, 0.04),
    cube(p.deskLeg, [-w / 2 + 0.1, w / 2 - 0.1], [0.25, h - 0.04], [d / 2 - 0.1, d / 2 - 0.08]),
  ],
  chair: (p, w, d, h) => [
    cube(p.chair, [-w / 2, w / 2], [0.42, 0.47], [-d / 2, d / 2]),
    cube(p.chair, [-w / 2, w / 2], [0.47, h], [-d / 2, -d / 2 + 0.05]),
    ...legs(p.deskLeg, w, d, 0.42, 0.04, 0.03),
  ],
  monitor: (p, w, d) => [
    cube(p.monitor, [-0.12, 0.12], [MONITOR_BASE_Y, MONITOR_BASE_Y + 0.02], [-d / 2 + 0.02, 0.06]),
    cube(p.monitor, [-0.025, 0.025], [MONITOR_BASE_Y + 0.02, MONITOR_BASE_Y + 0.18], [-0.04, 0.0]),
    cube(p.monitor, [-w / 2, w / 2], [MONITOR_BASE_Y + 0.15, MONITOR_BASE_Y + 0.45], [-0.04, 0.0]),
    cube(p.screen, [-w / 2 + 0.02, w / 2 - 0.02], [MONITOR_BASE_Y + 0.17, MONITOR_BASE_Y + 0.43], [0.0, 0.01]),
  ],
  meetingTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.08, 0.12),
  ],
  sofa: (p, w, d, h) => [
    cube(p.sofa, [-w / 2, w / 2], [0.05, 0.3], [-d / 2, d / 2]),
    cube(p.sofa, [-w / 2, w / 2], [0.3, h], [-d / 2, -d / 2 + 0.2]),
    cube(p.sofa, [-w / 2, -w / 2 + 0.15], [0.3, 0.6], [-d / 2 + 0.2, d / 2]),
    cube(p.sofa, [w / 2 - 0.15, w / 2], [0.3, 0.6], [-d / 2 + 0.2, d / 2]),
    cube(p.sofa, [-w / 2 + 0.15, w / 2 - 0.15], [0.3, 0.4], [-d / 2 + 0.2, d / 2]),
  ],
  kitchenCounter: (p, w, d, h) => [
    cube(p.counter, [-w / 2, w / 2], [0, h - 0.04], [-d / 2, d / 2 - 0.01]),
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    cube(p.cabinet, [-w / 2 + 0.1, w / 2 - 0.1], [0.1, h - 0.1], [d / 2 - 0.01, d / 2]),
  ],
  plant: (p) => [
    paint(new CylinderGeometry(0.2, 0.16, 0.4, 8, 1).translate(0, 0.2, 0), p.pot),
    paint(new SphereGeometry(0.24, 8, 4).scale(1, 1.4, 1).translate(0, 0.75, 0), p.leaf),
    paint(new SphereGeometry(0.17, 8, 4).scale(1, 1.2, 1).translate(0, 0.98, 0), p.leaf),
  ],
  receptionDesk: (p, w, d, h) => [
    cube(p.reception, [-w / 2, w / 2], [0, h - 0.1], [-d / 2, d / 2]),
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.1, h], [-d / 2, d / 2]),
    cube(p.deskLeg, [-w / 2 + 0.1, w / 2 - 0.1], [0.15, h - 0.2], [d / 2 - 0.02, d / 2]),
  ],
  executiveDesk: (p, w, d, h) => [
    cube(p.deskTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    cube(p.deskLeg, [-w / 2 + 0.05, -0.45], [0, h - 0.04], [-d / 2 + 0.05, d / 2 - 0.05]),
    cube(p.deskLeg, [0.45, w / 2 - 0.05], [0, h - 0.04], [-d / 2 + 0.05, d / 2 - 0.05]),
    cube(p.deskLeg, [-0.45, 0.45], [0.2, h - 0.04], [d / 2 - 0.07, d / 2 - 0.04]),
    cube(p.cabinet, [-w / 2 + 0.1, -0.5], [0.45, 0.65], [d / 2 - 0.05, d / 2 - 0.03]),
    cube(p.cabinet, [0.5, w / 2 - 0.1], [0.45, 0.65], [d / 2 - 0.05, d / 2 - 0.03]),
  ],
  wallScreen: (p, w, d, h) => [
    cube(p.cabinet, [-w / 2 + 0.1, w / 2 - 0.1], [0, 0.9], [-d / 2 + 0.01, d / 2 - 0.01]),
    cube(p.monitor, [-w / 2, w / 2], [0.9, h], [-d / 2, d / 2]),
  ],
  coffeeTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.05, 0.06),
  ],
  diningTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    cube(p.deskLeg, [-0.06, 0.06], [0.03, h - 0.04], [-0.06, 0.06]),
    cube(p.deskLeg, [-0.4, 0.4], [0, 0.03], [-0.3, 0.3]),
  ],
  gameTable: (p, w, d, h) => {
    const rim = 0.08;
    return [
      cube(p.cabinet, [-w / 2, w / 2], [0.2, 0.7], [-d / 2, d / 2]),
      cube(p.felt, [-w / 2 + rim, w / 2 - rim], [0.7, 0.72], [-d / 2 + rim, d / 2 - rim]),
      cube(p.cabinet, [-w / 2, w / 2], [0.7, h], [-d / 2, -d / 2 + rim]),
      cube(p.cabinet, [-w / 2, w / 2], [0.7, h], [d / 2 - rim, d / 2]),
      cube(p.cabinet, [-w / 2, -w / 2 + rim], [0.7, h], [-d / 2 + rim, d / 2 - rim]),
      cube(p.cabinet, [w / 2 - rim, w / 2], [0.7, h], [-d / 2 + rim, d / 2 - rim]),
      ...legs(p.deskLeg, w, d, 0.2, 0.1, 0.02),
    ];
  },
  arcadeCabinet: (p, w, d, h) => [
    cube(p.cabinet, [-w / 2, w / 2], [0, 0.95], [-d / 2, d / 2]),
    cube(p.monitor, [-w / 2, w / 2], [0.95, 1.05], [-d / 2, d / 2]),
    cube(p.cabinet, [-w / 2, w / 2], [1.05, h], [-d / 2, -0.1]),
    cube(p.screen, [-w / 2 + 0.1, w / 2 - 0.1], [1.15, 1.65], [-0.1, -0.07]),
    cube(p.liftTrim, [-w / 2, w / 2], [h - 0.1, h], [-0.1, 0.1]),
  ],
};

export type Kit = { theme: Theme; geometries: Record<FurnitureType, BufferGeometry>; material: MeshStandardMaterial };

const kits = new Map<Theme, Kit>();

function buildKit(theme: Theme): Kit {
  const palette = paletteFor(theme);
  const geometries = {} as Record<FurnitureType, BufferGeometry>;
  for (const type of FURNITURE_TYPES) {
    const { w, d, h } = FURNITURE_SIZE[type];
    const parts = BUILDERS[type](palette, w, d, h);
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error(`furnitureKit: could not merge the parts of ${type}`);
    geometries[type] = merged;
  }
  return { theme, geometries, material: new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }) };
}

/**
 * The kit of a theme, built from `paletteFor(theme)` on first use and kept for the session. At
 * most one kit per theme exists, so a theme change never grows the cache past two kits.
 */
export function kitFor(theme: Theme): Kit {
  let kit = kits.get(theme);
  if (!kit) {
    kit = buildKit(theme);
    kits.set(theme, kit);
  }
  return kit;
}

export type InstanceGroup = {
  type: FurnitureType;
  /** One column-major 4x4 matrix (16 numbers) per placement, in placement order. */
  matrices: number[][];
};

/** cos and sin of a quarter turn, exact so a turned footprint stays exact. */
const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;

/**
 * Groups the placements of a layout by type, in order of first appearance: one group per
 * distinct type, and the matrix counts add up to the number of placements. Each matrix turns
 * about +y by `rot` quarter turns and moves to (x, 0, z); the caller adds the floor height.
 */
export function buildInstanceGroups(layout: FloorLayout): InstanceGroup[] {
  const groups = new Map<FurnitureType, InstanceGroup>();
  for (const p of layout.furniture) {
    let group = groups.get(p.type);
    if (!group) {
      group = { type: p.type, matrices: [] };
      groups.set(p.type, group);
    }
    const c = COS[p.rot];
    const s = SIN[p.rot];
    group.matrices.push([c, 0, s === 0 ? 0 : -s, 0, 0, 1, 0, 0, s, 0, c, 0, p.x, 0, p.z, 1]);
  }
  return [...groups.values()];
}
