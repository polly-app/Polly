// Where each floor finish goes: the base finish of a level and the zone patches laid over it.
// The office floors are light white oak, with smoked oak under the lounges, the libraries, the
// commons and the arrival in front of the lift, and polished concrete under the kitchens. The
// lobby is Carrara with a terrazzo walkway and light oak under its lounges; the Game Room the game
// carpet with light oak under its lounges and the snack bar; the CEO office smoked oak herringbone
// throughout; the Meeting floor light oak throughout. Pure: no React, Three.js or DOM imports.

import { growRect, clipRectToOctagon } from "./geom";
import { isHq } from "./building";
import { liftFrame } from "./liftFrame";
import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL, plateFor } from "./specialFloors";
import type { CellId, FloorLayout, Rect, ZoneType } from "./types";

export type Finish =
  | "stone"
  | "oak"
  | "smoked"
  | "herringbone"
  | "terrazzo"
  | "concrete"
  | "carpet"
  // The Game Room (docs/plans/game-room-v3.md): dark concrete field, dark herringbone, carpet, rubber.
  | "concreteDark"
  | "herringboneDark"
  | "carpetDark"
  | "rubber";

/** The finish of the floor cap of a level. */
export const baseFinish = (level: number): Finish =>
  level === 0 ? "stone" : level === AMENITY_LEVEL ? "concreteDark" : level === CEO_LEVEL ? "herringbone" : "oak";

/** The finishes of the floor caps, and of the patches laid over them (for the prewarm). */
export const BASE_FINISHES: readonly Finish[] = ["stone", "oak", "concreteDark", "herringbone"];
export const PATCH_FINISHES: readonly Finish[] = ["terrazzo", "oak", "smoked", "concrete", "herringboneDark", "carpetDark", "rubber"];

/** Office-floor zones with their own finish: the social ones. Work zones keep the light oak. */
const SOCIAL: ReadonlySet<ZoneType> = new Set(["kitchen", "lounge", "library", "commons", "arrival", "cafeteria"]);
/** Social zones laid in polished concrete instead of smoked oak: the kitchens. */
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
  if (!isHq()) {
    // A department's tower (deptLayouts.ts): a terrazzo walk from the doors to the lift in the
    // lobby, smoked oak under the lounges.
    if (layout.level === 0) add("terrazzo", { x0: -1.8, z0: lift.liftLobby.z0, x1: 1.8, z1: plate.half });
    for (const z of layout.zones) {
      if (z.type !== "lounge") continue;
      const e = extentOf(layout, z.cell);
      if (e) add("smoked", intersect(growRect(e, MARGIN), z.rect));
    }
    return out;
  }
  if (layout.level === 0) {
    // The lobby: a terrazzo walkway from the doorway to the lift, light oak under the lounges.
    add("terrazzo", { x0: -2.6, z0: lift.liftLobby.z0, x1: 2.6, z1: 17 });
    for (const s of [-1, 1]) {
      add("oak", s < 0 ? { x0: -13.2, z0: -5.2, x1: -5.6, z1: 0.6 } : { x0: 5.6, z0: -5.2, x1: 13.2, z1: 2.2 });
      add("oak", s < 0 ? { x0: -13.8, z0: -14.2, x1: -7.2, z1: -9.9 } : { x0: 7.2, z0: -14.2, x1: 13.8, z1: -9.9 });
    }
    return out;
  }
  if (layout.level === AMENITY_LEVEL) {
    // The Game Room: dark polished concrete throughout; dark herringbone under the bar, the chess
    // library, the drawing corner and the lounge; carpet in the retro corner, the arcade and round
    // the bowling seats; rubber under the table sports.
    for (const z of layout.zones) {
      if (z.type === "cafeteria" || z.cell === "chess" || z.cell === "drawing" || z.cell === "common") add("herringboneDark", z.rect);
      else if (z.cell === "retro") add("carpetDark", z.rect);
      else if (z.cell === "sports") add("rubber", z.rect);
      else if (z.cell === "gameRoom") add("carpetDark", { x0: 4.2, z0: -16.6, x1: 9.4, z1: -12.6 });
      else if (z.cell === "bowling") add("carpetDark", { x0: 7.6, z0: 8.6, x1: 10.0, z1: 16.6 });
    }
    return out;
  }
  if (layout.level === CEO_LEVEL) return out;
  // The Meeting floor: light oak throughout.
  if (layout.level === MEETING_LEVEL) return out;
  for (const z of layout.zones) {
    if (!SOCIAL.has(z.type)) continue;
    if (z.type === "arrival") {
      // In front of the lift: from the Core front to the ring corridor, across the cell.
      add("smoked", { x0: -4.5, z0: lift.core.z1, x1: 4.5, z1: -5.5 });
      continue;
    }
    if (z.type === "commons") {
      add("smoked", { x0: -4.5, z0: -5.5, x1: 4.5, z1: 4.5 });
      continue;
    }
    const e = extentOf(layout, z.cell);
    if (e) add(CONCRETE.has(z.type) ? "concrete" : "smoked", intersect(growRect(e, MARGIN), z.rect));
  }
  return out;
}
