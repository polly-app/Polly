// Where each floor finish goes: the base finish of a level and the zone patches laid over it
// (wood under the social zones, polished concrete under the kitchens, terrazzo along the lobby
// walkway). The Amenity floor is polished concrete throughout, with oak under its cafeteria. Pure: no React, Three.js or
// DOM imports.

import { growRect, clipRectToOctagon } from "./geom";
import { liftFrame } from "./liftFrame";
import { AMENITY_LEVEL, CEO_LEVEL, plateFor } from "./specialFloors";
import type { CellId, FloorLayout, Rect, ZoneType } from "./types";

export type Finish = "stone" | "carpet" | "wood" | "terrazzo" | "planks" | "concrete";

/** The finish of the floor cap of a level. */
export const baseFinish = (level: number): Finish =>
  level === 0 ? "stone" : level === AMENITY_LEVEL ? "concrete" : level === CEO_LEVEL ? "wood" : "carpet";

/** Office-floor zones laid in wood: the social ones. Work zones keep the carpet. */
const SOCIAL: ReadonlySet<ZoneType> = new Set(["kitchen", "lounge", "library", "commons", "arrival", "cafeteria"]);
/** Social zones laid in polished concrete instead of wood: the kitchens. */
const CONCRETE: ReadonlySet<ZoneType> = new Set(["kitchen"]);

/** How far a patch reaches past the pieces of its zone. */
const MARGIN = 0.6;

export type Patch = { finish: Finish; polygon: [number, number][] };

const union = (rects: Rect[]): Rect | null =>
  rects.length === 0
    ? null
    : rects.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), z0: Math.min(a.z0, r.z0), x1: Math.max(a.x1, r.x1), z1: Math.max(a.z1, r.z1) }));

const intersect = (a: Rect, b: Rect): Rect | null => {
  const r = { x0: Math.max(a.x0, b.x0), z0: Math.max(a.z0, b.z0), x1: Math.min(a.x1, b.x1), z1: Math.min(a.z1, b.z1) };
  return r.x1 > r.x0 && r.z1 > r.z0 ? r : null;
};

/** The pieces of a cell, as one rectangle round all their footprints (rugs included). */
function extentOf(layout: FloorLayout, cell: CellId): Rect | null {
  const rects = layout.furniture
    .filter((p) => p.cell === cell)
    .map((p) => p.footprint ?? { x0: p.x - 1.6, z0: p.z - 1.1, x1: p.x + 1.6, z1: p.z + 1.1 });
  return union(rects);
}

/** The patches of a layout, clipped to the plate's wall line. */
export function floorPatches(layout: FloorLayout): Patch[] {
  const plate = plateFor(layout.level);
  const lift = liftFrame(layout.level);
  const out: Patch[] = [];
  const add = (finish: Finish, r: Rect | null) => {
    if (!r) return;
    const polygon = clipRectToOctagon(r, 0.02, plate);
    if (polygon.length >= 3) out.push({ finish, polygon });
  };
  if (layout.level === 0) {
    // The lobby: a terrazzo walkway from the doorway to the lift, wood under the lounges.
    add("terrazzo", { x0: -2.6, z0: lift.liftLobby.z0, x1: 2.6, z1: 17 });
    for (const s of [-1, 1]) {
      add("planks", s < 0 ? { x0: -13.2, z0: -5.2, x1: -5.6, z1: 0.6 } : { x0: 5.6, z0: -5.2, x1: 13.2, z1: 2.2 });
      add("planks", s < 0 ? { x0: -13.8, z0: -14.2, x1: -7.2, z1: -9.9 } : { x0: 7.2, z0: -14.2, x1: 13.8, z1: -9.9 });
    }
    return out;
  }
  if (layout.level === AMENITY_LEVEL) {
    for (const z of layout.zones) if (z.type === "cafeteria" || z.cell === "common") add("planks", z.rect);
    return out;
  }
  if (layout.level === CEO_LEVEL) return out;
  for (const z of layout.zones) {
    if (!SOCIAL.has(z.type)) continue;
    if (z.type === "arrival") {
      // In front of the lift: from the Core front to the ring corridor, across the cell.
      add("planks", { x0: -4.5, z0: lift.core.z1, x1: 4.5, z1: -5.5 });
      continue;
    }
    if (z.type === "commons") {
      add("planks", { x0: -4.5, z0: -5.5, x1: 4.5, z1: 4.5 });
      continue;
    }
    const e = extentOf(layout, z.cell);
    if (e) add(CONCRETE.has(z.type) ? "concrete" : "planks", intersect(growRect(e, MARGIN), z.rect));
  }
  return out;
}
