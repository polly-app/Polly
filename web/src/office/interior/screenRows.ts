// What the Wall_Screen shows for a roster: the first agents in roster order, up to a capacity,
// and how many did not fit. Pure: types only, no React, Three.js or browser imports.

import type { AgentSpec, AgentStatus, OfficeDepartment } from "./roster";

/** Two columns of 12 rows. */
export const SCREEN_CAPACITY = 24;

export type ScreenRow = { name: string; department: OfficeDepartment; status: AgentStatus; statusText: "Busy" | "Idle" };
export type ScreenView = { rows: ScreenRow[]; more: number; empty: boolean };

/** The rows of the screen: the first `min(n, capacity)` agents, `more` for the rest, `empty` for none. */
export function screenRows(roster: readonly AgentSpec[], capacity: number = SCREEN_CAPACITY): ScreenView {
  const n = roster.length;
  const shown = Math.max(0, Math.min(n, Math.floor(capacity)));
  return {
    rows: roster.slice(0, shown).map((a) => ({
      name: a.name,
      department: a.department,
      status: a.status,
      statusText: a.status === "busy" ? "Busy" : "Idle",
    })),
    more: Math.max(0, n - shown),
    empty: n === 0,
  };
}
