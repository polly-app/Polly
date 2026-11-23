// Feeds the staff into the interior roster: the real staff from the first backend answer on, each
// at the desk its record names. With no backend (a plain browser) it follows the tablet's demo,
// so agents hired from the marketplace there take a desk too. Agents who sit in a studio's tower
// (its residents, the agents hired into it, team members whose work needs it) are not in the HQ:
// the tower draws them (departments/teamPlaces.ts).

import { departmentStore } from "../departments/departmentStore";
import { towerAgentIds } from "../departments/teamPlaces";
import { hubStore } from "../hub/hubStore";
import { teamsStore } from "../teams/teamsStore";
import { rosterStore } from "../interior/roster";
import { agentStore } from "./agentStore";
import { specOf } from "./rosterSpec";
import type { AgentRecord } from "./types";

/** Keeps the roster on the real staff from the first backend answer on. Returns the stop. */
export function connectRoster(): () => void {
  let last: AgentRecord[] | null = null;
  let lastAway = "";
  /** Who sits in a studio's tower, not in the HQ. */
  const away = () => towerAgentIds(Object.values(departmentStore.get().data.departments), teamsStore.get().teams);
  const sync = () => {
    const s = agentStore.get();
    const out = away();
    const key = [...out].sort().join(",");
    if (!s.everConnected || (s.agents === last && key === lastAway)) return;
    last = s.agents;
    lastAway = key;
    // The Chief of Staff sits in the top-floor office and is drawn there (hub/office).
    rosterStore.replace(s.agents.filter((a) => a.role !== "chief" && !a.departmentId && !out.has(a.id)).map(specOf));
  };
  let demo: unknown = null;
  let demoAway = "";
  const syncDemo = () => {
    const h = hubStore.get();
    const out = away();
    const key = [...out].sort().join(",");
    if (agentStore.get().everConnected || h.status.source !== "fake" || (h.data.agents === demo && key === demoAway)) return;
    demo = h.data.agents;
    demoAway = key;
    rosterStore.replace(h.data.agents.filter((a) => a.role !== "chief" && !out.has(a.id)).map((a) => specOf(a as unknown as AgentRecord)));
  };
  sync();
  syncDemo();
  const offAgents = agentStore.subscribe(sync);
  const offHub = hubStore.subscribe(syncDemo);
  const both = () => {
    sync();
    syncDemo();
  };
  const offDepts = departmentStore.subscribe(both);
  const offTeams = teamsStore.subscribe(both);
  return () => {
    offAgents();
    offHub();
    offDepts();
    offTeams();
  };
}
