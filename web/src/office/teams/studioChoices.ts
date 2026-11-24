// The studios a team member can work in: the office's studio buildings that are up. Shared by the
// proposal card (where each member works) and the team card (which buildings a team is in).

import { useMemo } from "react";
import { useDepartments } from "../departments/departmentStore";
import type { Team } from "./types";

export type StudioChoice = { kindId: string; name: string };

/** The studios in the office, by kind: the place a member's work needs. */
export function useStudioChoices(): StudioChoice[] {
  const { data } = useDepartments();
  return useMemo(
    () =>
      Object.values(data.departments)
        .filter((d) => d.status === "ready")
        .map((d) => ({ kindId: d.kindId, name: d.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data.departments],
  );
}

/** "HQ", "HQ · Media Studio", or "UI Studio" for a team all in one studio: the buildings a team works in, the HQ first. */
export function teamPlaces(team: Team, choices: readonly StudioChoice[]): string {
  const kinds = new Set(team.people.filter((p) => p.studio).map((p) => p.studio!));
  const names = choices.filter((c) => kinds.has(c.kindId)).map((c) => c.name);
  const inHq = team.people.some((p) => !p.studio);
  return [...(inHq ? ["HQ"] : []), ...names].join(" · ") || "HQ";
}
