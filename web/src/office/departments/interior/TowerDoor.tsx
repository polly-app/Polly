// The way out of a department's tower: walking onto the doormat inside its front doors takes the
// player back out onto the doorstep (interior/towerVisit.ts). Only stepping onto it counts, so
// arriving next to it, or standing on it when the fade clears, does nothing. A department that
// moves out (or stops being ready) while the player is inside takes the player out with it.
// Mounted with the department world; it does nothing unless the player is in a department's tower.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { playerPose } from "../../explore/Explorer";
import { modeStore } from "../../explore/mode";
import { currentBuilding, isHq } from "../../interior/building";
import { lobbyDoor } from "../../interior/deptLayouts";
import { rectContains } from "../../interior/geom";
import { worldToLocal } from "../../interior/hqFrame";
import { interiorSession } from "../../interior/interiorStore";
import { towerVisit } from "../../interior/towerVisit";
import { departmentStore } from "../departmentStore";

export function TowerDoor() {
  const was = useRef(true);
  useFrame(() => {
    const b = currentBuilding();
    if (isHq(b) || towerVisit.get().busy) {
      was.current = true;
      return;
    }
    const dept = b.deptId ? departmentStore.get().data.departments[b.deptId] : undefined;
    if (interiorSession.active && !interiorSession.ride && dept?.status !== "ready") {
      void towerVisit.leave();
      return;
    }
    if (!interiorSession.active || interiorSession.level !== 0 || interiorSession.ride) {
      was.current = true;
      return;
    }
    const [x, z] = worldToLocal(playerPose.x, playerPose.z);
    const on = rectContains(lobbyDoor(b).exit, x, z);
    if (on && !was.current && modeStore.get() === "explore") void towerVisit.leave();
    was.current = on;
  });
  return null;
}
