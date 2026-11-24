// Sizes of the furniture kit and how a placement is built from them. Pure.
//
// Two rectangles per placement: the nominal `footprint` from FURNITURE_SIZE (what the layout
// planners space pieces by) and the collision blocker from the piece's Visual_Bounds (what the
// body and the camera meet, see visualBounds.ts), turned with the placement.

import { footprintFromBounds, rectOfBox, turn } from "./footprint";
import { cellAt } from "./shell";
import type { Blocker, CellId, FurnitureType, Placement, Rect } from "./types";
import { visualBoundsOf } from "./visualBounds";

/** Footprint (w along x, d along z, before rotation) and height of each type, in metres. */
export const FURNITURE_SIZE: Record<FurnitureType, { w: number; d: number; h: number }> = {
  desk: { w: 1.6, d: 0.8, h: 0.75 },
  chair: { w: 0.55, d: 0.55, h: 0.9 },
  monitor: { w: 0.5, d: 0.2, h: 0.45 },
  meetingTable: { w: 2.4, d: 1.2, h: 0.75 },
  sofa: { w: 2.0, d: 0.9, h: 0.8 },
  kitchenCounter: { w: 2.4, d: 0.7, h: 0.9 },
  plant: { w: 0.56, d: 0.56, h: 1.2 },
  receptionDesk: { w: 3.0, d: 0.9, h: 1.1 },
  // An L: a 2.96 m main run along the front, a return on the sitter's left; the chair sits in the notch.
  executiveDesk: { w: 2.96, d: 2.29, h: 0.78 },
  // A 0.9 m cabinet with the screen panel above it (the dashboard plane is WallScreen.tsx's).
  wallScreen: { w: 3.8, d: 0.12, h: 3.0 },
  coffeeTable: { w: 1.2, d: 0.6, h: 0.45 },
  diningTable: { w: 1.6, d: 0.9, h: 0.75 },
  // A regulation table-tennis table (2.74 x 1.525 m, its top at 0.76 m); `h` is the top of the net.
  gameTable: { w: 2.74, d: 1.525, h: 0.9125 },
  rug: { w: 3.2, d: 2.2, h: 0.012 },
  rugAlt: { w: 3.2, d: 2.2, h: 0.012 },
  armchair: { w: 0.85, d: 0.85, h: 0.8 },
  planter: { w: 1.6, d: 0.5, h: 1.0 },
  tallPlant: { w: 0.82, d: 0.82, h: 2.0 },
  shelf: { w: 1.8, d: 0.4, h: 1.9 },
  booth: { w: 2.1, d: 0.95, h: 1.45 },
  fridge: { w: 0.75, d: 0.7, h: 1.9 },
  whiteboard: { w: 1.8, d: 0.5, h: 1.9 },
  stool: { w: 0.4, d: 0.4, h: 0.75 },
  kiosk: { w: 1.0, d: 0.4, h: 2.1 },
  executiveChair: { w: 0.77, d: 0.79, h: 1.16 },
  // The CEO suite's pieces (models from Poly Haven, see modelKit.ts).
  leatherSofa: { w: 2.04, d: 0.92, h: 0.8 },
  loungeChair: { w: 0.86, d: 1.0, h: 1.0 },
  guestChair: { w: 0.7, d: 0.84, h: 0.86 },
  credenza: { w: 2.0, d: 0.46, h: 0.62 },
  bookcase: { w: 1.25, d: 0.43, h: 1.8 },
  sideTable: { w: 0.5, d: 0.5, h: 0.55 },
  rugLarge: { w: 4.4, d: 3.2, h: 0.014 },
  // The Meeting floor's round table for 12: 5.2 m across, its top at 0.74 m.
  roundTable: { w: 5.2, d: 5.2, h: 0.74 },
  roundCoffeeTable: { w: 1.1, d: 1.1, h: 0.42 },
  meetingChair: { w: 0.7, d: 0.84, h: 0.86 },
};

/**
 * A booth (`booth`) in its frame (it faces +z): a two-seat sofa in a high upholstered back and side
 * wings. `seat` is how far forward of the centre a sitter's hips are and the cushion's height;
 * `seats` are the two places along its length.
 */
export const POD = {
  seat: { z: 0.06, y: 0.46 },
  seats: [-0.5, 0.5],
} as const;

/** Triangle budget per type for the code-built kit pieces (rounded edges included). */
export const FURNITURE_TRIANGLES: Record<FurnitureType, number> = {
  armchair: 3000,
  booth: 5500,
  chair: 1950,
  coffeeTable: 1900,
  desk: 1900,
  diningTable: 1150,
  executiveDesk: 1550,
  fridge: 450,
  gameTable: 5800,
  kiosk: 1150,
  executiveChair: 1950,
  kitchenCounter: 1200,
  meetingTable: 1900,
  monitor: 800,
  plant: 150,
  planter: 500,
  receptionDesk: 2200,
  rug: 50,
  rugAlt: 50,
  shelf: 4900,
  sofa: 1900,
  stool: 150,
  tallPlant: 200,
  wallScreen: 750,
  whiteboard: 3200, // the planning board: frame and castors, ~40 flat cards and strokes
  leatherSofa: 1900,
  loungeChair: 3000,
  guestChair: 3000,
  credenza: 1200,
  bookcase: 4900,
  sideTable: 600,
  rugLarge: 50,
  roundTable: 2500,
  roundCoffeeTable: 600,
  meetingChair: 3000,
};

/**
 * A monitor stands on a desk, a rug lies flat under other pieces, and the executive chair sits in
 * the notch of its L-desk (whose footprint already covers it): none of them blocks anyone.
 */
const NO_FOOTPRINT: ReadonlySet<FurnitureType> = new Set(["monitor", "rug", "rugAlt", "rugLarge", "executiveChair"]);

export type Rot = 0 | 1 | 2 | 3;

/** The yaw a placement is drawn with: its free `yaw`, else its quarter turns. */
export const yawOfPlacement = (p: Pick<Placement, "rot" | "yaw">): number => p.yaw ?? (p.rot * Math.PI) / 2;

/**
 * Nominal footprint of a type centred on (x, z), turned by `rot` quarter turns (or by `yaw`
 * radians, as the axis-aligned box round the turned rectangle).
 */
export function footprintOf(type: FurnitureType, x: number, z: number, rot: Rot, yaw?: number): Rect {
  const { w, d } = FURNITURE_SIZE[type];
  if (yaw !== undefined) {
    const [ax, az] = turn(w / 2, d / 2, yaw);
    const [bx, bz] = turn(w / 2, -d / 2, yaw);
    const hx = Math.max(Math.abs(ax), Math.abs(bx));
    const hz = Math.max(Math.abs(az), Math.abs(bz));
    return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz };
  }
  const [hw, hd] = rot % 2 === 0 ? [w / 2, d / 2] : [d / 2, w / 2];
  return { x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd };
}

/**
 * Builds a placement. `cell` defaults to the cell containing the position. A free `yaw` (radians)
 * turns the piece by that instead of `rot`, which then only names the nearest quarter turn.
 */
export function place(type: FurnitureType, x: number, z: number, rot: Rot, cell?: CellId, yaw?: number): Placement {
  const found = cell ?? cellAt(x, z);
  if (!found) throw new RangeError(`furniture at (${x}, ${z}) is not in a cell`);
  const out: Placement = {
    type,
    x,
    z,
    rot,
    cell: found,
    footprint: NO_FOOTPRINT.has(type) ? null : footprintOf(type, x, z, rot, yaw),
    height: FURNITURE_SIZE[type].h,
  };
  if (yaw !== undefined) out.yaw = yaw;
  return out;
}

/**
 * The collision blocker of a placement: its Visual_Bounds turned with it (Requirement 20 of the
 * performance spec), or null for the pieces that block nobody (rugs, monitors, the executive
 * chair in the notch of its desk).
 */
export function visualBlocker(p: Placement): Blocker | null {
  if (!p.footprint) return null;
  const v = visualBoundsOf(p.type);
  const box = footprintFromBounds(v, 1, 0, { x: p.x, z: p.z, yaw: yawOfPlacement(p) });
  const { rect, angle } = rectOfBox(box);
  const out: Blocker = { rect, height: v.h, kind: "furniture" };
  if (angle !== undefined) out.angle = angle;
  return out;
}

/** Collision blocks for the placements that have a footprint, in placement order. */
export function furnitureBlockers(placements: readonly Placement[]): Blocker[] {
  const out: Blocker[] = [];
  for (const p of placements) {
    const b = visualBlocker(p);
    if (b) out.push(b);
  }
  return out;
}
