// Adapts the pure interior ray cast to the follow camera's `RayWorld`: world-space rays are
// moved into HQ-local space (a rigid transform, so distances carry over), with y measured up from
// the floor of the level.

import type { RayWorld } from "../explore/followCamera";
import { floorY } from "./dimensions";
import { frameLot } from "./hqFrame";
import { interiorCast } from "./interiorRay";
import { layoutFor } from "./layouts";

export function interiorRayWorld(level: number, seed: number): RayWorld {
  const layout = layoutFor(level, seed);
  const HQ = frameLot();
  const floor = floorY(level, HQ.baseY);
  const c = Math.cos(HQ.ry);
  const s = Math.sin(HQ.ry);
  return {
    terrain: false,
    towers: false,
    cast(ox, oy, oz, dx, dy, dz, maxDist) {
      const px = ox - HQ.x;
      const pz = oz - HQ.z;
      return interiorCast(layout, c * px - s * pz, oy - floor, s * px + c * pz, c * dx - s * dz, dy, s * dx + c * dz, maxDist);
    },
  };
}
