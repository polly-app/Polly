// The front entrances, in tower-local metres (front is +z). Shared by Buildings.tsx, the interior
// and the tests. The HQ's doorway is 4 m clear and 3.4 m high, centred on the front. Every other
// tower has a glass vestibule; a department's tower opens a doorway through it (interior/building.ts).

import { rect, type Pt, type WallOpening } from "./towerKit";
import { VESTIBULE } from "./vestibule";

export { VESTIBULE };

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


/** Vestibule glazing footprint and its roof block, for a tower whose half depth is `half`. */
export const vestibule = (half: number): Pt[] => rect(VESTIBULE.halfWidth * 2, VESTIBULE.front - VESTIBULE.back, 0, half + (VESTIBULE.front + VESTIBULE.back) / 2);
export const vestibuleRoof = (half: number): Pt[] => rect(VESTIBULE.halfWidth * 2 + 0.4, VESTIBULE.front - VESTIBULE.back + 0.4, 0, half + (VESTIBULE.front + VESTIBULE.back) / 2);
