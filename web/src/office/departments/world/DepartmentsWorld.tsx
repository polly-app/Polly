// The department kit in the 3D world: the towers departments moved into (with their dressing) and
// the free towers' signs, from the department store. Mounted once in the island scene
// (`OfficeScene.tsx`). It also tells the tablet which tower's entrance the player stands at, checked
// 5 times a second on a timer (never per frame), outdoors on foot only.

import { useEffect, useMemo, useRef, useState } from "react";
import { playerPose } from "../../explore/Explorer";
import { modeStore } from "../../explore/mode";
import { interiorSession } from "../../interior/interiorStore";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { freeTowers, nearestPlot, PLOTS, plotById } from "../plots";
import { TowerDoor } from "../interior/TowerDoor";
import { DepartmentTower } from "./DepartmentTower";
import { TowerPeople } from "./TowerPeople";
import { VacantTowers } from "./VacantTowers";

/** How close the player must be to a tower's entrance plaza for E to work. */
const REACH = 11;
/** Within this distance of a taken tower's door, its residents stand outside (and cost frames). */
const PEOPLE_REACH = 70;

export function DepartmentsWorld() {
  const { data, status } = useDepartments();
  useEffect(() => departmentStore.start(), []);

  const depts = useMemo(() => Object.values(data.departments).filter((d) => d.status !== "removing"), [data.departments]);
  const free = useMemo(() => freeTowers(depts), [depts]);
  // E works at a free tower a department can move into, and at every taken one.
  const reachable = useMemo(() => PLOTS.filter((p) => p.interior || depts.some((d) => d.plotId === p.id)), [depts]);
  const reachableRef = useRef(reachable);
  reachableRef.current = reachable;
  // Departments that were already there when the office loaded stand still; new ones move in.
  const known = useRef<Set<string> | null>(null);
  if (known.current === null && status !== "connecting") known.current = new Set(depts.map((d) => d.id));

  // The towers whose residents are out by the door: only near the player, outdoors.
  const [peopleAt, setPeopleAt] = useState("");
  useEffect(() => {
    const timer = setInterval(() => {
      const outside = modeStore.get() === "explore" && !interiorSession.active;
      const plot = outside ? nearestPlot(playerPose.x, playerPose.z, REACH, reachableRef.current) : null;
      deptUi.setNearPlot(plot?.id ?? null);
      const near = outside
        ? PLOTS.filter((p) => Math.hypot(p.door.x - playerPose.x, p.door.z - playerPose.z) < PEOPLE_REACH)
            .map((p) => p.id)
            .join(",")
        : "";
      setPeopleAt((was) => (was === near ? was : near));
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
        return (
          <group key={d.id}>
            <DepartmentTower plot={plot} look={kind.look.model} accent={kind.look.accent} sign={kind.look.sign} name={d.name} moveIn={moveIn} />
            {peopleAt.split(",").includes(plot.id) && d.status === "ready" && <TowerPeople plot={plot} residentIds={d.residentIds} names={kind.residents.map((r) => r.name)} />}
          </group>
        );
      })}
    </>
  );
}
