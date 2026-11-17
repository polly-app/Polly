// The player's space for multiplayer: outside on the island, or a level of a building. The HQ is
// "hq"; a department's tower is named by its plot ("plot-tower-5"), not by the department, since
// departments are each person's own and the tower is the same for everyone.

import type { Space } from "../../shared/net";
import { HQ_BUILDING_ID } from "../interior/building";

export function spaceFor(active: boolean, buildingId: string, level: number): Space {
  if (!active) return { k: "island" };
  const id = buildingId === HQ_BUILDING_ID ? "hq" : buildingId.split(":")[0];
  return { k: "building", id, level };
}
