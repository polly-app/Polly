// The department kit in the 3D world: the towers departments moved into (with their dressing) and
// the free towers' signs, from the department store. Mounted once in the island scene
// (`OfficeScene.tsx`). It also tells the tablet which tower's entrance the player stands at, checked
// 5 times a second on a timer (never per frame), outdoors on foot only.

import { useEffect, useMemo, useRef } from "react";
import { playerPose } from "../../explore/Explorer";
import { modeStore } from "../../explore/mode";
import { interiorSession } from "../../interior/interiorStore";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { freePlots, nearestPlot, PLOTS, plotById } from "../plots";
import { DepartmentTower } from "./DepartmentTower";
import { VacantTowers } from "./VacantTowers";

/** How close the player must be to a tower's entrance plaza for E to work. */
const REACH = 11;

export function DepartmentsWorld() {
  const { data, status } = useDepartments();
  useEffect(() => departmentStore.start(), []);

  const depts = useMemo(() => Object.values(data.departments).filter((d) => d.status !== "removing"), [data.departments]);
  const free = useMemo(() => freePlots(depts), [depts]);
  // Departments that were already there when the office loaded stand still; new ones move in.
  const known = useRef<Set<string> | null>(null);
  if (known.current === null && status !== "connecting") known.current = new Set(depts.map((d) => d.id));

  useEffect(() => {
    const timer = setInterval(() => {
      const outside = modeStore.get() === "explore" && !interiorSession.active;
      const plot = outside ? nearestPlot(playerPose.x, playerPose.z, REACH, PLOTS) : null;
      deptUi.setNearPlot(plot?.id ?? null);
    }, 200);
    return () => clearInterval(timer);
  }, []);

  if (status === "connecting") return null;
  return (
    <>
      <VacantTowers plots={free} />
      {depts.map((d) => {
        const plot = plotById(d.plotId);
        const kind = kindOf(data, d);
        if (!plot || !kind) return null;
        const moveIn = !known.current?.has(d.id);
        return <DepartmentTower key={d.id} plot={plot} look={kind.look.model} accent={kind.look.accent} sign={kind.look.sign} name={d.name} moveIn={moveIn} />;
      })}
    </>
  );
}
