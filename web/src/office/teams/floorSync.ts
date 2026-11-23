// Puts teams into the building: their people join the office roster, sit at their team's desks,
// and leave both when the team is dismissed. Runs on every change of the teams store.
//
// With the real backend the agent store feeds the roster (agents/rosterSync.ts), so only the
// seats are set here; the in-page demo has no agent store, so it adds its people itself.

import { startTowerFloorSync } from "../departments/towerFloors";
import { deskStore } from "../interior/deskStore";
import { rosterStore } from "../interior/roster";
import { teamRoster, teamSeats } from "./teamFloors";
import { teamsStore } from "./teamsStore";

/** Follows the teams store until the returned function is called. */
export function startFloorSync(): () => void {
  let seatKey = "";
  const sync = () => {
    const { teams, agents, source } = teamsStore.get();
    const seats = teamSeats(teams);
    const key = JSON.stringify(seats);
    if (key !== seatKey) {
      seatKey = key;
      deskStore.setTeamSeats(seats);
    }
    if (source === "backend") return;
    const wanted = new Set<string>();
    for (const team of teams)
      for (const agent of teamRoster(team, agents)) {
        wanted.add(agent.id);
        rosterStore.upsert(agent);
      }
    for (const agent of rosterStore.get()) if (agent.teamId !== undefined && !wanted.has(agent.id)) rosterStore.remove(agent.id);
  };
  sync();
  const off = teamsStore.subscribe(sync);
  // The teams' floors in the studios' towers, under the same names.
  const offTowers = startTowerFloorSync();
  return () => {
    off();
    offTowers();
    for (const agent of rosterStore.get()) if (agent.teamId !== undefined) rosterStore.remove(agent.id);
    deskStore.setTeamSeats({});
  };
}
