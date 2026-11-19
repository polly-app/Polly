// Where teams sit: each team has one office level to itself, the Lead at the first desk and the
// members at the next ones. Pure: no React, Three.js or DOM imports.

import type { AgentSpec, OfficeDepartment } from "../interior/roster";
import type { DeskId } from "../interior/types";
import type { AgentLite, Team } from "./types";

/** Office levels a team may have (levels 1 and 2 are the general floors). */
export const TEAM_LEVELS = { first: 3, last: 25 } as const;

const isTeamLevel = (level: number) => Number.isInteger(level) && level >= TEAM_LEVELS.first && level <= TEAM_LEVELS.last;

/** The desk of the person at `index` on `level`: desk ordinals start at 1, nearest the lift. */
export const teamDesk = (level: number, index: number): DeskId => `L${level}-D${String(index + 1).padStart(2, "0")}` as DeskId;

/** Agent id to desk for every team: a person's place in `team.people` is their desk index. */
export function teamSeats(teams: readonly Team[]): Record<string, DeskId> {
  const seats: Record<string, DeskId> = {};
  const used = new Set<number>();
  for (const team of teams) {
    // Two teams never share a floor: a second claim on a level is ignored.
    if (!isTeamLevel(team.floor) || used.has(team.floor)) continue;
    used.add(team.floor);
    team.people.forEach((p, i) => {
      seats[p.id] = teamDesk(team.floor, i);
    });
  }
  return seats;
}

/** Level to team name, for the lift picker and the lobby directory. */
export function teamFloorNames(teams: readonly Team[]): Record<number, string> {
  const names: Record<number, string> = {};
  for (const team of teams) if (isTeamLevel(team.floor) && names[team.floor] === undefined) names[team.floor] = team.name;
  return names;
}

/** The team whose floor `level` is, or null. */
export const teamOnFloor = (teams: readonly Team[], level: number): Team | null => teams.find((t) => t.floor === level && isTeamLevel(level)) ?? null;

/**
 * The roster still thinks in departments; a team is not one. Every team agent gets the same
 * placeholder so the floor's summary line counts people and does not list departments.
 */
const TEAM_DEPARTMENT: OfficeDepartment = "research";

/** The roster entries of a team's people. Working shows as busy; every other state as idle. */
export function teamRoster(team: Team, agents: Readonly<Record<string, AgentLite>>): AgentSpec[] {
  return team.people.map((p) => ({
    id: p.id,
    name: p.name,
    department: TEAM_DEPARTMENT,
    harness: "claude-code",
    status: agents[p.id]?.state === "working" ? "busy" : "idle",
    teamId: team.id,
  }));
}
