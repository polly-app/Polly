// The HQ's front entrance geometry, in tower-local metres (front is +z). Shared by Buildings.tsx
// and the tests. The doorway is 4 m clear and 3.4 m high, centred on the front.

import { rect, type Pt, type WallOpening } from "./towerKit";

/** Doorway through the HQ's lowest tier and base course. `edge: 4` is the +z face of `chamfer`. */
export const HQ_DOORWAY: WallOpening = { edge: 4, center: 0.5, width: 4, top: 3.4 };

/**
 * The glass porch in front of the facade, flush with it (z 17 to 19.3): no wall across the back
 * (edge 0, it is the facade) and the 4 m doorway in the front (edge 2).
 */
export const HQ_PORCH_OPENINGS: WallOpening[] = [
  { edge: 0, center: 0.5, width: 7, top: 3.4 },
  { edge: 2, center: 0.5, width: 4, top: 3.4 },
];

/** Porch glazing footprint and its roof block, for a tower whose half depth is `half`. */
export const hqPorch = (half: number): Pt[] => rect(6.4, 2.3, 0, half + 1.15);
export const hqPorchRoof = (half: number): Pt[] => rect(6.8, 2.5, 0, half + 1.25);
