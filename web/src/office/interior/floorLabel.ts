// The word the tablet shows for a floor. Pure: no React, Three.js or DOM imports.

import type { AgentSpec, OfficeDepartment } from "./roster";
import { specialLabel } from "./specialFloors";

/** Ties between departments are broken in this order. */
export const DEPARTMENT_ORDER: readonly OfficeDepartment[] = ["support", "inbox", "marketing", "research", "design"];

/** The level a Desk_Id such as "L3-D07" names, or null. */
function levelOfDesk(id: string): number | null {
  const m = /^L(\d+)-D\d+$/.exec(id);
  return m ? Number(m[1]) : null;
}

/**
 * The label of a level. The special floors keep their names (they have no desks). Otherwise:
 * "Lobby" for 0, the department with the most occupants on that level (ties by `DEPARTMENT_ORDER`),
 * or "Vacant" when nobody sits there. `names` (level to name) comes first for an office floor: a
 * team's floor carries the team's name.
 */
export function floorLabel(
  level: number,
  roster: readonly AgentSpec[],
  assignment: Readonly<Record<string, string>>,
  names: Readonly<Record<number, string>> = {},
): string {
  const special = specialLabel(level);
  if (special !== null) return special;
  if (level === 0) return "Lobby";
  if (names[level]) return names[level];
  const counts = new Map<OfficeDepartment, number>();
  for (const agent of roster) {
    const desk = assignment[agent.id];
    if (desk !== undefined && levelOfDesk(desk) === level) counts.set(agent.department, (counts.get(agent.department) ?? 0) + 1);
  }
  let best: OfficeDepartment | null = null;
  for (const dep of DEPARTMENT_ORDER) {
    const n = counts.get(dep) ?? 0;
    if (n > 0 && (best === null || n > (counts.get(best) ?? 0))) best = dep;
  }
  return best === null ? "Vacant" : best.charAt(0).toUpperCase() + best.slice(1);
}

export type FloorSummary = {
  /** Departments on the floor, the biggest first (ties by `DEPARTMENT_ORDER`), capitalised. */
  departments: string[];
  agents: number;
  busy: number;
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Who works on a level: its departments, head count and how many are busy right now. */
export function floorSummary(level: number, roster: readonly AgentSpec[], assignment: Readonly<Record<string, string>>): FloorSummary {
  const counts = new Map<OfficeDepartment, number>();
  let agents = 0;
  let busy = 0;
  for (const agent of roster) {
    const desk = assignment[agent.id];
    if (desk === undefined || levelOfDesk(desk) !== level) continue;
    agents += 1;
    if (agent.status === "busy") busy += 1;
    counts.set(agent.department, (counts.get(agent.department) ?? 0) + 1);
  }
  const departments = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || DEPARTMENT_ORDER.indexOf(a[0]) - DEPARTMENT_ORDER.indexOf(b[0]))
    .map(([d]) => capital(d));
  return { departments, agents, busy };
}

/**
 * One line under a floor's label (which names its biggest department), for example
 * "8 agents, 4 busy · with Marketing, Research +2". Empty when nobody works there.
 */
export function floorDetail(summary: FloorSummary): string {
  if (summary.agents === 0) return "";
  const people = `${summary.agents} ${summary.agents === 1 ? "agent" : "agents"}${summary.busy ? `, ${summary.busy} busy` : ""}`;
  const others = summary.departments.slice(1);
  if (others.length === 0) return people;
  const named = others.slice(0, 2).join(", ") + (others.length > 2 ? ` +${others.length - 2}` : "");
  return `${people} · with ${named}`;
}
