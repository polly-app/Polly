// The follow camera's view of the HQ interior: `interiorCast` against the floor's layout with
// the low and small blockers left out (see `cameraLayout`), moved into world space. Same frame
// transform as `interior/interiorRayWorld.ts`: a rigid transform, so distances carry over, with
// y measured up from the floor of the level.

import type { RayWorld } from "./followCamera";
import { cameraLayout } from "./interiorObstacles";
import { floorY } from "../interior/dimensions";
import { frameLot } from "../interior/hqFrame";
import { interiorCast } from "../interior/interiorRay";
import { layoutFor } from "../interior/layouts";

export function interiorCameraWorld(level: number, seed: number): RayWorld {
  const layout = cameraLayout(layoutFor(level, seed));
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
