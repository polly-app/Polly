// Feeds the real staff into the interior roster. Until the backend has answered once the roster
// stays the demo one (a plain browser shows the demo office); after that it is the real staff,
// each at the desk its record names.

import { rosterStore } from "../interior/roster";
import { agentStore } from "./agentStore";
import { specOf } from "./rosterSpec";
import type { AgentRecord } from "./types";

/** Keeps the roster on the real staff from the first backend answer on. Returns the stop. */
export function connectRoster(): () => void {
  let last: AgentRecord[] | null = null;
  const sync = () => {
    const s = agentStore.get();
    if (!s.everConnected || s.agents === last) return;
    last = s.agents;
    // The Chief of Staff sits in the top-floor office and is drawn there (hub/office).
    rosterStore.replace(s.agents.filter((a) => a.role !== "chief").map(specOf));
  };
  sync();
  return agentStore.subscribe(sync);
}
