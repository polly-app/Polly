// The Visual_Bounds of every furniture type: the box the piece fills as drawn, in its placement
// frame (facing +z, centred on the placement point, y up from the floor). Collision uses these
// instead of the nominal FURNITURE_SIZE, so the body stops at the furniture it sees, not at an
// invisible box round it. Pure.
//
// Kit pieces fill their FURNITURE_SIZE box (the kit test checks they stay inside it). Model pieces
// are measured from the models after the `modelKit.ts` fit: run `__interior.dumpBounds()` in the
// dev build and paste its output into MEASURED; in development each model's measured bounds are
// compared with this table when it loads, and a mismatch over 2 cm is logged.

import { BOWLING, FURNITURE_SIZE } from "./furniture";
import type { LocalBounds } from "./footprint";
import type { FurnitureType } from "./types";

export type VisualBounds = LocalBounds & { h: number };

/** Measured bounds of the model pieces, rounded to the centimetre. */
export const MEASURED: Partial<Record<FurnitureType, VisualBounds>> = {
  planter: { minX: -0.77, maxX: 0.79, minZ: -0.34, maxZ: 0.32, h: 0.93 },
  tallPlant: { minX: -0.41, maxX: 0.41, minZ: -0.44, maxZ: 0.44, h: 1.85 },
  plant: { minX: -0.42, maxX: 0.42, minZ: -0.39, maxZ: 0.39, h: 1 },
  sofa: { minX: -1, maxX: 1, minZ: -0.45, maxZ: 0.45, h: 0.8 },
  armchair: { minX: -0.4, maxX: 0.4, minZ: -0.47, maxZ: 0.47, h: 0.92 },
  coffeeTable: { minX: -0.6, maxX: 0.6, minZ: -0.3, maxZ: 0.3, h: 0.4 },
  shelf: { minX: -0.9, maxX: 0.9, minZ: -0.2, maxZ: 0.2, h: 1.9 },
  chair: { minX: -0.43, maxX: 0.43, minZ: -0.42, maxZ: 0.42, h: 1.1 },
  desk: { minX: -0.8, maxX: 0.8, minZ: -0.4, maxZ: 0.4, h: 0.75 },
  executiveDesk: { minX: -1.48, maxX: 1.48, minZ: -1.14, maxZ: 1.14, h: 0.78 },
  executiveChair: { minX: -0.39, maxX: 0.39, minZ: -0.4, maxZ: 0.4, h: 1.16 },
  guestChair: { minX: -0.34, maxX: 0.34, minZ: -0.41, maxZ: 0.41, h: 0.86 },
  meetingChair: { minX: -0.34, maxX: 0.34, minZ: -0.41, maxZ: 0.41, h: 0.86 },
  leatherSofa: { minX: -1.02, maxX: 1.02, minZ: -0.46, maxZ: 0.46, h: 0.8 },
  loungeChair: { minX: -0.43, maxX: 0.43, minZ: -0.51, maxZ: 0.51, h: 1 },
  sideTable: { minX: -0.27, maxX: 0.27, minZ: -0.22, maxZ: 0.22, h: 0.55 },
  credenza: { minX: -1, maxX: 1, minZ: -0.23, maxZ: 0.23, h: 0.62 },
  bookcase: { minX: -0.62, maxX: 0.62, minZ: -0.21, maxZ: 0.21, h: 1.8 },
};

/**
 * Kit pieces that block less than their box: the bowling lane is walked on in front of its foul
 * line (the approach, where the bowler stands), so it blocks only from the foul line back.
 */
const kitBounds = (type: FurnitureType): VisualBounds | undefined =>
  type === "bowlingLane"
    ? { minX: -BOWLING.width / 2, maxX: BOWLING.width / 2, minZ: -BOWLING.depth / 2, maxZ: BOWLING.foulZ, h: FURNITURE_SIZE.bowlingLane.h }
    : undefined;

const cache = new Map<FurnitureType, VisualBounds>();

/** The Visual_Bounds of a type. */
export function visualBoundsOf(type: FurnitureType): VisualBounds {
  let v = cache.get(type);
  if (!v) {
    const { w, d, h } = FURNITURE_SIZE[type];
    v = MEASURED[type] ?? kitBounds(type) ?? { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, h };
    cache.set(type, v);
  }
  return v;
}
