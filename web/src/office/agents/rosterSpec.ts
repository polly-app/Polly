// A backend agent as the interior's roster entry. Pure: no React, Three.js or DOM imports.

import { HARNESS_COLORS, type Harness } from "../characters/appearance";
import type { AgentSpec } from "../interior/roster";
import type { DeskId } from "../interior/types";
import type { AgentDesk, AgentRecord } from "./types";

/** The Desk_Id of a contract desk: index 0 on level 3 is "L3-D01". */
export const deskIdOf = (desk: AgentDesk): DeskId => `L${desk.level}-D${String(desk.index + 1).padStart(2, "0")}` as DeskId;

const knownHarness = (id: string): Harness => {
  const alias = id === "gemini" ? "gemini-cli" : id;
  return alias in HARNESS_COLORS ? (alias as Harness) : "kiro";
};

export function specOf(a: AgentRecord): AgentSpec {
  return {
    id: a.id,
    name: a.name,
    department: "support",
    harness: knownHarness(a.harness),
    harnessId: a.harness,
    status: a.state === "working" ? "busy" : "idle",
    live: true,
    state: a.state,
    currentTask: a.currentTask,
    appearance: a.appearance || undefined,
    desk: deskIdOf(a.desk),
    ...(a.teamId ? { teamId: a.teamId } : {}),
  };
}
