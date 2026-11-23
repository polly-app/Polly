// Keeps each studio tower's floor list (what its lift serves) on its plan: the studio's own floors
// and its teams' floors (teamPlaces.ts). Runs while the office is open.

import { useMemo } from "react";
import { type Building, setFloorList } from "../interior/building";
import { teamsStore, useTeams } from "../teams/teamsStore";
import { departmentStore, useDepartments } from "./departmentStore";
import { kindOf } from "./departmentState";
import { type TowerPlan, towerPlan } from "./teamPlaces";
import { towerBuildingOf } from "./interior/towerBuilding";

/** Each tower's floor names by level, kept by the sync for per-frame readers (the minimap). */
const floorNames = new Map<string, Record<number, string>>();

/** The name of a tower floor ("Media Studio", "Launch Team"), or null when it is not known. */
export const towerFloorName = (buildingId: string, level: number): string | null => floorNames.get(buildingId)?.[level] ?? null;

/** Follows the departments and the teams until the returned function is called. */
export function startTowerFloorSync(): () => void {
  let last = "";
  const sync = () => {
    const { data } = departmentStore.get();
    const { teams } = teamsStore.get();
    const lists: [string, { level: number; name: string }[]][] = [];
    for (const dept of Object.values(data.departments)) {
      const b = towerBuildingOf(data, dept);
      if (!b) continue;
      lists.push([b.id, towerPlan(dept, kindOf(data, dept), teams).floors.map((f) => ({ level: f.level, name: f.name }))]);
    }
    const key = JSON.stringify(lists);
    if (key === last) return;
    last = key;
    for (const [id, floors] of lists) {
      setFloorList(id, floors.map((f) => f.level));
      floorNames.set(id, Object.fromEntries(floors.map((f) => [f.level, f.name])));
    }
  };
  sync();
  const offDepts = departmentStore.subscribe(sync);
  const offTeams = teamsStore.subscribe(sync);
  return () => {
    offDepts();
    offTeams();
  };
}

/** The plan of a department's tower, or null when there is no such department. */
export function useTowerPlan(deptId: string | null): TowerPlan | null {
  const { data } = useDepartments();
  const { teams } = useTeams();
  const dept = deptId ? data.departments[deptId] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;
  return useMemo(() => (dept ? towerPlan(dept, kind, teams) : null), [dept, kind, teams]);
}

/** Where an agent who sits in a studio's tower is: the tower, the floor and its name, the workplace. */
export type TowerSpot = { building: Building; level: number; desk: number; floorName: string; studio: string };

/** The tower spot of an agent, or null when it does not sit in a studio's tower. */
export function towerSpotOf(agentId: string): TowerSpot | null {
  const { data } = departmentStore.get();
  const { teams } = teamsStore.get();
  for (const dept of Object.values(data.departments)) {
    const plan = towerPlan(dept, kindOf(data, dept), teams);
    const seat = plan.seats.get(agentId);
    if (!seat) continue;
    const building = towerBuildingOf(data, dept);
    if (!building) return null;
    const floorName = plan.floors.find((f) => f.level === seat.level)?.name ?? dept.name;
    return { building, level: seat.level, desk: seat.desk, floorName, studio: dept.name };
  }
  return null;
}

/** "Media Studio", or "Media Studio · Launch Team": where a tower agent sits, in words. */
export function towerPlaceText(agentId: string): string | null {
  const spot = towerSpotOf(agentId);
  if (!spot) return null;
  return spot.floorName === spot.studio ? spot.studio : `${spot.studio} · ${spot.floorName}`;
}
