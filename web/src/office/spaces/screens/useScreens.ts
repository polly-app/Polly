// The office's space screens with what each one shows, from the stores: the HQ floors with people
// or a team (two screens each) and the studio floors of every department. For the Spaces section's
// list and the space page's "Shown on" line.

import { useMemo } from "react";
import { residentPlaces } from "../../departments/interior/DeptFloor";
import { useDepartments } from "../../departments/departmentStore";
import { useDeskState } from "../../interior/deskStore";
import { teamOnFloor } from "../../teams/teamFloors";
import { useTeams } from "../../teams/teamsStore";
import { useSpaces } from "../spacesStore";
import { hqScreen, peopledLevels, type ScreenContext, screenLabel, type ScreenPick, screenSpace, studioScreen } from "./screenChoice";

export type ScreenRow = { ctx: ScreenContext; pick: ScreenPick; place: string; label: string };

/** Floors above the lobby in a department's tower, at most. */
const STUDIO_FLOORS = 4;

export function useScreens(): ScreenRow[] {
  const desks = useDeskState();
  const { teams } = useTeams();
  const depts = useDepartments();
  const spaces = useSpaces();
  return useMemo(() => {
    const rows: ScreenRow[] = [];
    const teamLevels = teams.map((t) => t.floor);
    for (const level of peopledLevels(desks.assignment, teamLevels)) {
      const team = teamOnFloor(teams, level);
      for (const n of [1, 2]) {
        const ctx = hqScreen(level, n, desks.assignment, team?.id ?? null);
        rows.push({ ctx, pick: screenSpace(ctx, spaces.screens, spaces.spaces), place: "Polly HQ", label: screenLabel(level, `L${level}-S${n}`) });
      }
    }
    for (const dept of Object.values(depts.data.departments)) {
      const places = residentPlaces(dept.residentIds, STUDIO_FLOORS);
      const levels = new Set([1, ...[...places.values()].map((p) => p.level)]);
      for (const level of [...levels].sort((a, b) => a - b)) {
        const ctx = studioScreen(dept.id, level, places);
        rows.push({ ctx, pick: screenSpace(ctx, spaces.screens, spaces.spaces), place: dept.name, label: screenLabel(level, `L${level}-S1`, true) });
      }
    }
    return rows;
  }, [desks.assignment, teams, depts.data.departments, spaces.screens, spaces.spaces]);
}
