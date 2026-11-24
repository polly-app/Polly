// Who sits where in a studio's tower. The studio's own residents, and the agents hired into it,
// fill its first floors (four workplaces a floor). Then each team with members whose work needs
// this studio gets floors of its own, named after the team, as its floor in the HQ is: the team's
// name is the floor's name in every building it works in. A team that works all in one studio has
// its Lead there too (the backend sets the Lead's `studio`). Floors have no top; a floor past the
// tower's storeys is drawn in one of them (interior/officeLevels.ts). Pure: no React, Three.js or
// DOM imports.

import { STUDIO_DESKS } from "../interior/deptLayouts";
import type { Team } from "../teams/types";
import type { Department, DepartmentKind } from "./types";

/** A floor of the tower. `teamId` null: one of the studio's own floors. */
export type TowerFloor = { level: number; name: string; teamId: string | null };
/** Where an agent sits in the tower: the level, the workplace on it, and what it does there. */
export type TowerSeat = { level: number; desk: number; name: string; title: string; teamId: string | null };
export type TowerPlan = { floors: TowerFloor[]; seats: Map<string, TowerSeat> };

/** A hired resident as the backend sends it: with a `teamId` when a team brought it in. */
type Extra = { agentId: string; spec?: { name?: string; title?: string }; teamId?: string };

/** The agents hired into a department, from its record (the backend sends `extraResidents`). */
export const extrasOf = (dept: Department): Extra[] => ((dept as Department & { extraResidents?: Extra[] }).extraResidents ?? []).filter((e) => typeof e?.agentId === "string");

/** The people of a team who work in the studio of `kindId` (the Lead too, when the whole team does), in the team's order. */
export const studioPeople = (team: Team, kindId: string): Team["people"] => team.people.filter((p) => p.studio === kindId);

/** Every agent seated in a studio's tower rather than the HQ: residents, hired residents and team members there. */
export function towerAgentIds(departments: readonly Department[], teams: readonly Team[]): Set<string> {
  const out = new Set<string>();
  for (const dept of departments) {
    for (const id of dept.residentIds) out.add(id);
    for (const e of extrasOf(dept)) out.add(e.agentId);
  }
  for (const team of teams) for (const p of team.people) if (p.studio) out.add(p.id);
  return out;
}

/**
 * The tower's floors and seats. The studio's own floors come first (at least one, so the tower
 * always has a floor to ride to), then each team in the order of its HQ floor, one floor per four
 * people: "Launch Team", then "Launch Team 2" if it needs a second.
 */
export function towerPlan(dept: Department, kind: DepartmentKind | undefined, teams: readonly Team[]): TowerPlan {
  const seats = new Map<string, TowerSeat>();
  const floors: TowerFloor[] = [];
  const own: { id: string; name: string; title: string }[] = [
    ...dept.residentIds.map((id, i) => ({ id, name: kind?.residents[i]?.name ?? "", title: kind?.residents[i]?.title ?? "" })),
    ...extrasOf(dept)
      .filter((e) => !e.teamId)
      .map((e) => ({ id: e.agentId, name: e.spec?.name ?? "", title: e.spec?.title ?? "" })),
  ];
  const ownFloors = Math.max(1, Math.ceil(own.length / STUDIO_DESKS));
  for (let i = 0; i < ownFloors; i++) floors.push({ level: i + 1, name: dept.name, teamId: null });
  own.forEach((r, i) => seats.set(r.id, { level: 1 + Math.floor(i / STUDIO_DESKS), desk: i % STUDIO_DESKS, name: r.name, title: r.title, teamId: null }));

  let next = ownFloors + 1;
  for (const team of [...teams].sort((a, b) => a.floor - b.floor || a.createdAt - b.createdAt)) {
    const people = studioPeople(team, dept.kindId);
    if (people.length === 0) continue;
    const count = Math.ceil(people.length / STUDIO_DESKS);
    for (let i = 0; i < count; i++) floors.push({ level: next + i, name: i === 0 ? team.name : `${team.name} ${i + 1}`, teamId: team.id });
    people.forEach((p, i) => seats.set(p.id, { level: next + Math.floor(i / STUDIO_DESKS), desk: i % STUDIO_DESKS, name: p.name, title: p.title, teamId: team.id }));
    next += count;
  }
  return { floors, seats };
}

/** The floor of a team in a studio's tower, or null when none of its people work there. */
export const teamFloorIn = (plan: TowerPlan, teamId: string): TowerFloor | null => plan.floors.find((f) => f.teamId === teamId) ?? null;
