// Feeds the staff into the interior roster: the real staff from the first backend answer on, each
// at the desk its record names. With no backend (a plain browser) it follows the tablet's demo,
// so agents hired from the marketplace there take a desk too.

import { hubStore } from "../hub/hubStore";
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
  let demo: unknown = null;
  const syncDemo = () => {
    const h = hubStore.get();
    if (agentStore.get().everConnected || h.status.source !== "fake" || h.data.agents === demo) return;
    demo = h.data.agents;
    rosterStore.replace(h.data.agents.filter((a) => a.role !== "chief").map((a) => specOf(a as unknown as AgentRecord)));
  };
  sync();
  syncDemo();
  const offAgents = agentStore.subscribe(sync);
  const offHub = hubStore.subscribe(syncDemo);
  return () => {
    offAgents();
    offHub();
  };
}
