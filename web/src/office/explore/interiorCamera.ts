// The follow camera's view of the interior (the HQ's or a department tower's): `interiorCast`
// against the floor's layout with the low and small blockers left out (see `cameraLayout`), and
// the slat rafts hung under the ceiling (`raftRects`), so the camera stops under a raft rather
// than rising into its slats; moved into world space. Same frame transform as
// `interior/interiorRayWorld.ts`: a rigid transform, so distances carry over, with y measured up
// from the floor of the level.

import type { RayWorld } from "./followCamera";
import { cameraLayout } from "./interiorObstacles";
import { floorY } from "../interior/dimensions";
import { frameLot } from "../interior/hqFrame";
import { currentBuilding, isHq } from "../interior/building";
import { type Hung, interiorCast } from "../interior/interiorRay";
import { layoutFor } from "../interior/layouts";
import { clearHeight } from "../interior/shell";
import { RAFT_UNDERSIDE, raftRects } from "../interior/shellFinish";

/** The rafts hung under a floor's ceiling, as boxes from their underside up. A tower's follow its own plate. */
export function raftsOf(layout: ReturnType<typeof layoutFor>): Hung[] {
  const b = currentBuilding();
  const y0 = clearHeight(layout.level) - RAFT_UNDERSIDE;
  return raftRects(layout, isHq(b) ? undefined : b.plates[0]).map((rect) => ({ rect, y0 }));
}

export function interiorCameraWorld(level: number, seed: number): RayWorld {
  const full = layoutFor(level, seed);
  const layout = cameraLayout(full);
  const rafts = raftsOf(full);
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
      return interiorCast(layout, c * px - s * pz, oy - floor, s * px + c * pz, c * dx - s * dz, dy, s * dx + c * dz, maxDist, rafts);
    },
  };
}
