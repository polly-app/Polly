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
  // The Game Room's models.
  airHockey: { minX: -0.6, maxX: 0.6, minZ: -1.07, maxZ: 1.07, h: 1.08 },
  poolTable: { minX: -0.7, maxX: 0.7, minZ: -1.25, maxZ: 1.25, h: 0.82 },
  arcade: { minX: -0.345, maxX: 0.345, minZ: -0.34, maxZ: 0.34, h: 1.86 },
  foosball: { minX: -0.8, maxX: 0.8, minZ: -0.71, maxZ: 0.71, h: 0.88 },
  barStool: { minX: -0.22, maxX: 0.22, minZ: -0.25, maxZ: 0.25, h: 1.02 },
  clawMachine: { minX: -0.44, maxX: 0.44, minZ: -0.54, maxZ: 0.54, h: 1.95 },
  pinball: { minX: -0.34, maxX: 0.34, minZ: -0.65, maxZ: 0.65, h: 1.92 },
  pingPong: { minX: -0.92, maxX: 0.92, minZ: -1.37, maxZ: 1.37, h: 0.93 },
  jukebox: { minX: -0.55, maxX: 0.55, minZ: -0.44, maxZ: 0.44, h: 1.55 },
  beanBag: { minX: -0.52, maxX: 0.52, minZ: -0.52, maxZ: 0.52, h: 0.62 },
  sectionalSofa: { minX: -1.91, maxX: 1.91, minZ: -2.11, maxZ: 2.11, h: 0.86 },
  poolLight: { minX: -0.62, maxX: 0.63, minZ: -0.16, maxZ: 0.16, h: 3.56 },
  pendantLight: { minX: -0.19, maxX: 0.19, minZ: -0.19, maxZ: 0.19, h: 3.56 },
  trackSpot: { minX: -0.05, maxX: 0.05, minZ: -0.06, maxZ: 0.06, h: 3.56 },
  dartboard: { minX: -0.23, maxX: 0.23, minZ: 0, maxZ: 0.03, h: 1.96 },
  dartCabinet: { minX: -0.6, maxX: 0.6, minZ: 0, maxZ: 0.25, h: 2.46 },
  backBar: { minX: -2.2, maxX: 2.2, minZ: -0.22, maxZ: 0.22, h: 2.3 },
  trophy: { minX: -0.14, maxX: 0.14, minZ: -0.09, maxZ: 0.09, h: 1.67 },
  bankersLamp: { minX: -0.16, maxX: 0.16, minZ: -0.12, maxZ: 0.13, h: 1.14 },
  barCounter: { minX: -2.12, maxX: 2.13, minZ: -0.65, maxZ: 0.65, h: 1.08 },
  sportsBag: { minX: -0.31, maxX: 0.31, minZ: -0.17, maxZ: 0.16, h: 0.39 },
  globe: { minX: -0.19, maxX: 0.19, minZ: -0.17, maxZ: 0.17, h: 1.22 },
  decanter: { minX: -0.14, maxX: 0.14, minZ: -0.06, maxZ: 0.06, h: 1.38 },
  chesterfield: { minX: -0.6, maxX: 0.6, minZ: -0.52, maxZ: 0.52, h: 0.78 },
  shoeRack: { minX: -0.75, maxX: 0.75, minZ: -0.28, maxZ: 0.28, h: 1.2 },
  bookcaseTall: { minX: -0.53, maxX: 0.53, minZ: -0.2, maxZ: 0.2, h: 2 },
  bookcaseSmall: { minX: -0.5, maxX: 0.5, minZ: -0.19, maxZ: 0.19, h: 1.25 },
  brassFloorLamp: { minX: -0.23, maxX: 0.23, minZ: -0.23, maxZ: 0.23, h: 1.65 },
  antiqueSideTable: { minX: -0.37, maxX: 0.38, minZ: -0.23, maxZ: 0.23, h: 0.72 },
  dinerBooth: { minX: -0.68, maxX: 0.68, minZ: -1.53, maxZ: 1.53, h: 1.15 },
  chalkboard: { minX: -0.95, maxX: 0.95, minZ: -0.38, maxZ: 0.38, h: 1.85 },
  drawingTable: { minX: -0.75, maxX: 0.75, minZ: -0.87, maxZ: 0.86, h: 1.6 },
  easel: { minX: -0.44, maxX: 0.44, minZ: -0.36, maxZ: 0.36, h: 1.85 },
  accentChair: { minX: -0.35, maxX: 0.35, minZ: -0.32, maxZ: 0.32, h: 0.9 },
  paintBrushes: { minX: -0.05, maxX: 0.05, minZ: -0.03, maxZ: 0.03, h: 0.66 },
  cornerBooth: { minX: -1.29, maxX: 1.29, minZ: -1.29, maxZ: 1.29, h: 1.1 },
  pouf: { minX: -0.48, maxX: 0.48, minZ: -0.48, maxZ: 0.48, h: 0.42 },
};

/**
 * Pieces that block at their pot, not at their drawn outline: the big plants' leaves spread up to
 * 2.2 m wide well above the floor, and people walk past and under them. Their table entry is the
 * footprint (FURNITURE_SIZE), and the development check does not compare their outline.
 */
export const POT_BLOCKED: ReadonlySet<FurnitureType> = new Set(["plantBanana", "plantPalm", "plantMonstera", "plantFern"]);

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
