// A department that moves out (or stops being ready) while the player is inside its tower takes the
// player out with it, onto the doorstep (interior/towerVisit.ts). Walking out is through the front
// doorway, as at the HQ (InteriorRuntime). Mounted with the department world; it does nothing
// unless the player is in a department's tower.

import { useFrame } from "@react-three/fiber";
import { currentBuilding, isHq } from "../../interior/building";
import { interiorSession } from "../../interior/interiorStore";
import { towerVisit } from "../../interior/towerVisit";
import { departmentStore } from "../departmentStore";

export function TowerDoor() {
  useFrame(() => {
    const b = currentBuilding();
    if (isHq(b) || towerVisit.get().busy || !interiorSession.active || interiorSession.ride) return;
    const dept = b.deptId ? departmentStore.get().data.departments[b.deptId] : undefined;
    if (dept?.status !== "ready") void towerVisit.leave();
  });
  return null;
}
