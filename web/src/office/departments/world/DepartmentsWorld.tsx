// The department kit in the 3D world: the towers departments moved into (with their dressing) and
// the free towers' signs, from the department store. Mounted once in the island scene
// (`OfficeScene.tsx`). It also tells the tablet which tower's entrance the player stands at, checked
// 5 times a second on a timer (never per frame), outdoors on foot only, except at walk-in towers. The residents are not
// drawn out here: they sit at their desks on the studio floors (interior/DeptFloor.tsx). It tells
// the interior which towers can be walked into (`setWalkInTowers`): InteriorRuntime moves the
// interior into the one the camera comes near.

import { useEffect, useMemo, useRef } from "react";
import { playerPose } from "../../explore/Explorer";
import { type Building, setWalkInTowers } from "../../interior/building";
import { modeStore } from "../../explore/mode";
import { interiorSession } from "../../interior/interiorStore";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { freeTowers, nearestPlot, PLOTS, plotById } from "../plots";
import { TowerDoor } from "../interior/TowerDoor";
import { towerBuildingOf } from "../interior/towerBuilding";
import { DepartmentTower } from "./DepartmentTower";
import { VacantTowers } from "./VacantTowers";

/** How close the player must be to a tower's entrance plaza for E to work. */
const REACH = 11;

export function DepartmentsWorld() {
  const { data, status } = useDepartments();
  useEffect(() => departmentStore.start(), []);

  const depts = useMemo(() => Object.values(data.departments).filter((d) => d.status !== "removing"), [data.departments]);
  const free = useMemo(() => freeTowers(depts), [depts]);
  // The ready departments whose towers can be walked into, by department id.
  const walkIn = useMemo(() => {
    const out = new Map<string, Building>();
    for (const d of depts) {
      const b = d.status === "ready" ? towerBuildingOf(data, d) : null;
      if (b) out.set(d.id, b);
    }
    return out;
  }, [depts, data]);
  useEffect(() => {
    setWalkInTowers([...walkIn.values()]);
    return () => setWalkInTowers([]);
  }, [walkIn]);
  // E works only at a taken tower that can't be walked into. A walk-in studio is entered through
  // its doorway and a free tower has nothing to open, so neither has an E prompt.
  const reachable = useMemo(() => {
    const taken = new Set(depts.filter((d) => !walkIn.has(d.id)).map((d) => d.plotId));
    return PLOTS.filter((p) => taken.has(p.id));
  }, [depts, walkIn]);
  const reachableRef = useRef(reachable);
  reachableRef.current = reachable;
  // Departments that were already there when the office loaded stand still; new ones move in.
  const known = useRef<Set<string> | null>(null);
  if (known.current === null && status !== "connecting") known.current = new Set(depts.map((d) => d.id));

  useEffect(() => {
    const timer = setInterval(() => {
      const outside = modeStore.get() === "explore" && !interiorSession.active;
      const plot = outside ? nearestPlot(playerPose.x, playerPose.z, REACH, reachableRef.current) : null;
      deptUi.setNearPlot(plot?.id ?? null);
    }, 200);
    return () => clearInterval(timer);
  }, []);

  if (status === "connecting") return null;
  return (
    <>
      <VacantTowers plots={free} />
      <TowerDoor />
      {depts.map((d) => {
        const plot = plotById(d.plotId);
        const kind = kindOf(data, d);
        if (!plot || !kind) return null;
        const moveIn = !known.current?.has(d.id);
        return <DepartmentTower key={d.id} plot={plot} look={kind.look.model} accent={kind.look.accent} sign={kind.look.sign} name={d.name} moveIn={moveIn} walkIn={walkIn.has(d.id)} />;
      })}
    </>
  );
}
