// The Visual_Bounds of every furniture type: the box the piece fills as drawn, in its placement
// frame (facing +z, centred on the placement point, y up from the floor). Collision uses these
// instead of the nominal FURNITURE_SIZE, so the body stops at the furniture it sees, not at an
// invisible box round it. Pure.
//
// Kit pieces fill their FURNITURE_SIZE box (the kit test checks they stay inside it). Model pieces
// are measured from the models after the `modelKit.ts` fit: run `__interior.dumpBounds()` in the
// dev build and paste its output into MEASURED; in development each model's measured bounds are
// compared with this table when it loads, and a mismatch over 2 cm is logged.

import { FURNITURE_SIZE } from "./furniture";
import type { LocalBounds } from "./footprint";
import type { FurnitureType } from "./types";

export type VisualBounds = LocalBounds & { h: number };

/** Measured bounds of the model pieces, rounded to the centimetre. */
export const MEASURED: Partial<Record<FurnitureType, VisualBounds>> = {};

const cache = new Map<FurnitureType, VisualBounds>();

/** The Visual_Bounds of a type. */
export function visualBoundsOf(type: FurnitureType): VisualBounds {
  let v = cache.get(type);
  if (!v) {
    const { w, d, h } = FURNITURE_SIZE[type];
    v = MEASURED[type] ?? { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, h };
    cache.set(type, v);
  }
  return v;
}
