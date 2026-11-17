// What a team's floor adds to an office floor in 3D: the wall task board and, once the work is
// handed over, the binders on the Lead's desk. Renders nothing on a
// floor that no team has. `Interior.tsx` mounts it once per office floor.

import { useMemo } from "react";
import type { Theme } from "../interior/themes";
import type { FloorLayout } from "../interior/types";
import { TaskBoard } from "./TaskBoard";
import { HandoverFolders } from "./TeamProps";
import { teamOnFloor } from "./teamFloors";
import { useTeams } from "./teamsStore";

export function TeamFloorExtras({ layout, theme }: { layout: FloorLayout; theme: Theme }) {
  const { teams } = useTeams();
  const team = useMemo(() => teamOnFloor(teams, layout.level), [teams, layout.level]);
  if (team === null) return null;
  const delivered = team.status === "delivered" || team.status === "kept";
  return (
    <>
      <TaskBoard layout={layout} theme={theme} teamId={team.id} />
      {delivered && <HandoverFolders layout={layout} />}
    </>
  );
}
