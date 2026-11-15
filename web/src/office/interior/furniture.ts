// Sizes of the furniture kit and how a placement is built from them. Pure.

import { cellAt } from "./shell";
import type { Blocker, CellId, FurnitureType, Placement, Rect } from "./types";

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
  wallScreen: { w: 3.2, d: 0.12, h: 2.7 },
  coffeeTable: { w: 1.2, d: 0.6, h: 0.45 },
  diningTable: { w: 1.6, d: 0.9, h: 0.75 },
  gameTable: { w: 2.4, d: 1.2, h: 0.8 },
  arcadeCabinet: { w: 0.8, d: 0.8, h: 1.8 },
  rug: { w: 3.2, d: 2.2, h: 0.012 },
  rugAlt: { w: 3.2, d: 2.2, h: 0.012 },
  armchair: { w: 0.85, d: 0.85, h: 0.8 },
  planter: { w: 1.6, d: 0.5, h: 1.0 },
  tallPlant: { w: 0.82, d: 0.82, h: 2.0 },
  shelf: { w: 1.8, d: 0.4, h: 1.9 },
  booth: { w: 1.2, d: 1.2, h: 2.3 },
  fridge: { w: 0.75, d: 0.7, h: 1.9 },
  whiteboard: { w: 1.8, d: 0.5, h: 1.9 },
  stool: { w: 0.4, d: 0.4, h: 0.75 },
  kiosk: { w: 1.0, d: 0.4, h: 2.1 },
  executiveChair: { w: 0.77, d: 0.79, h: 1.16 },
};

/** Triangle budget per type for the code-built kit pieces (rounded edges included). */
export const FURNITURE_TRIANGLES: Record<FurnitureType, number> = {
  arcadeCabinet: 1900,
  armchair: 3000,
  booth: 2650,
  chair: 1950,
  coffeeTable: 1900,
  desk: 1900,
  diningTable: 1150,
  executiveDesk: 1550,
  fridge: 450,
  gameTable: 3400,
  kiosk: 1150,
  executiveChair: 1950,
  kitchenCounter: 1200,
  meetingTable: 1900,
  monitor: 800,
  plant: 150,
  planter: 500,
  receptionDesk: 1500,
  rug: 50,
  rugAlt: 50,
  shelf: 4900,
  sofa: 1900,
  stool: 150,
  tallPlant: 200,
  wallScreen: 750,
  whiteboard: 2700,
};

/**
 * A monitor stands on a desk, a rug lies flat under other pieces, and the executive chair sits in
 * the notch of its L-desk (whose footprint already covers it): none of them blocks anyone.
 */
const NO_FOOTPRINT: ReadonlySet<FurnitureType> = new Set(["monitor", "rug", "rugAlt", "executiveChair"]);

export type Rot = 0 | 1 | 2 | 3;

/** Footprint of a type centred on (x, z) and turned by `rot` quarter turns. */
export function footprintOf(type: FurnitureType, x: number, z: number, rot: Rot): Rect {
  const { w, d } = FURNITURE_SIZE[type];
  const [hw, hd] = rot % 2 === 0 ? [w / 2, d / 2] : [d / 2, w / 2];
  return { x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd };
}

/** Builds a placement. `cell` defaults to the cell containing the position. */
export function place(type: FurnitureType, x: number, z: number, rot: Rot, cell?: CellId): Placement {
  const found = cell ?? cellAt(x, z);
  if (!found) throw new RangeError(`furniture at (${x}, ${z}) is not in a cell`);
  return {
    type,
    x,
    z,
    rot,
    cell: found,
    footprint: NO_FOOTPRINT.has(type) ? null : footprintOf(type, x, z, rot),
    height: FURNITURE_SIZE[type].h,
  };
}

/** Collision blocks for the placements that have a footprint, in placement order. */
export function furnitureBlockers(placements: readonly Placement[]): Blocker[] {
  const out: Blocker[] = [];
  for (const p of placements) if (p.footprint) out.push({ rect: p.footprint, height: p.height, kind: "furniture" });
  return out;
}
