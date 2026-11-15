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
 * or "Vacant" when nobody sits there.
 */
export function floorLabel(level: number, roster: readonly AgentSpec[], assignment: Readonly<Record<string, string>>): string {
  const special = specialLabel(level);
  if (special !== null) return special;
  if (level === 0) return "Lobby";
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
