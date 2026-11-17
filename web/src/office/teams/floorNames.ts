// The names of the team floors, for the lift picker and the lobby directory. Kept apart from
// floorSync.ts so the interior can import it without pulling in the desk and roster stores.

import { useMemo } from "react";
import { teamFloorNames } from "./teamFloors";
import { useTeams } from "./teamsStore";

export function useTeamFloorNames(): Record<number, string> {
  const { teams } = useTeams();
  // Keyed by what the names depend on, so a task update does not redraw the directory.
  const key = teams.map((t) => `${t.floor}:${t.name}`).join("|");
  return useMemo(() => teamFloorNames(teams), [key]);
}
