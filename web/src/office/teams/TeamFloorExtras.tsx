// What a team's floor adds to an office floor in 3D: the wall task board. Renders nothing on a
// floor that no team has. `Interior.tsx` mounts it once per office floor.

import { useMemo } from "react";
import type { Theme } from "../interior/themes";
import type { FloorLayout } from "../interior/types";
import { TaskBoard } from "./TaskBoard";
import { teamOnFloor } from "./teamFloors";
import { useTeams } from "./teamsStore";

export function TeamFloorExtras({ layout, theme }: { layout: FloorLayout; theme: Theme }) {
  const { teams } = useTeams();
  const teamId = useMemo(() => teamOnFloor(teams, layout.level)?.id ?? null, [teams, layout.level]);
  if (teamId === null) return null;
  return <TaskBoard layout={layout} theme={theme} teamId={teamId} />;
}
