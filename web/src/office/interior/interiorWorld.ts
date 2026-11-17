// The explore movement controller's view of the HQ interior. `stepPlayer` takes a `World`; while
// the player is inside, Explorer passes this one instead of `realWorld`. Walls and furniture are
// already in `isWalkable`, so there is no `blocked` hook, and the floor is flat (a step rise of 0).

import type { World } from "../explore/movement";
import { floorY } from "./dimensions";
import { frameLot, worldToLocal } from "./hqFrame";
import { interiorSession } from "./interiorStore";
import { isInteriorWalkable } from "./interiorWalkable";

export const interiorWorld: World = {
  isWalkable(x, z) {
    const [lx, lz] = worldToLocal(x, z);
    return isInteriorWalkable(lx, lz, interiorSession.level, interiorSession.seed);
  },
  groundHeight: () => floorY(interiorSession.level, frameLot().baseY),
};
