// Feeds the real staff into the interior roster. Until the backend has answered once the roster
// stays the demo one (a plain browser shows the demo office); after that it is the real staff,
// each at the desk its record names.

import type { Harness } from "../characters/appearance";
import { HARNESS_COLORS } from "../characters/appearance";
import { type AgentSpec, rosterStore } from "../interior/roster";
import type { DeskId } from "../interior/types";
import { agentStore } from "./agentStore";
import type { AgentDesk, AgentRecord } from "./types";

/** The Desk_Id of a contract desk: index 0 on level 3 is "L3-D01". */
export const deskIdOf = (desk: AgentDesk): DeskId => `L${desk.level}-D${String(desk.index + 1).padStart(2, "0")}` as DeskId;

const knownHarness = (id: string): Harness => {
  const alias = id === "gemini" ? "gemini-cli" : id;
  return alias in HARNESS_COLORS ? (alias as Harness) : "kiro";
};

/** A backend agent as the interior's roster entry. */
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
  };
}

/** Keeps the roster on the real staff from the first backend answer on. Returns the stop. */
export function connectRoster(): () => void {
  let last: AgentRecord[] | null = null;
  const sync = () => {
    const s = agentStore.get();
    if (!s.everConnected || s.agents === last) return;
    last = s.agents;
    rosterStore.replace(s.agents.map(specOf));
  };
  sync();
  return agentStore.subscribe(sync);
}
