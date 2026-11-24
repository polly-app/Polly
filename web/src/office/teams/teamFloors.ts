// Where teams sit: each team has one office level to itself in the HQ, the Lead at the first desk
// and the members who work in the HQ at the next ones. Members whose work needs a studio sit on the
// team's floor in that studio's tower instead (departments/teamPlaces.ts), under the same name.
// Pure: no React, Three.js or DOM imports.

import type { AgentSpec, OfficeDepartment } from "../interior/roster";
import type { DeskId } from "../interior/types";
import { isOfficeLevel } from "../interior/officeLevels";
import type { AgentLite, Team } from "./types";

/** The lowest level a team may have: level 1 is always the first Open office. There is no top. */
export const FIRST_TEAM_LEVEL = 2;

const isTeamLevel = (level: number) => isOfficeLevel(level) && level >= FIRST_TEAM_LEVEL;

/** The people of a team who sit in the HQ (the Lead first), in order. None for a team that works all in one studio. */
export const hqPeople = (team: Team): Team["people"] => team.people.filter((p) => !p.studio);

/** Whether the team has anyone in the HQ, so a floor there. */
const inHq = (team: Team) => hqPeople(team).length > 0;

/** The desk of the person at `index` on `level`: desk ordinals start at 1, nearest the lift. */
export const teamDesk = (level: number, index: number): DeskId => `L${level}-D${String(index + 1).padStart(2, "0")}` as DeskId;

/** Agent id to desk for every team's HQ people: their place among them is their desk index. */
export function teamSeats(teams: readonly Team[]): Record<string, DeskId> {
  const seats: Record<string, DeskId> = {};
  const used = new Set<number>();
  for (const team of teams) {
    // Two teams never share a floor: a second claim on a level is ignored.
    if (!isTeamLevel(team.floor) || used.has(team.floor) || !inHq(team)) continue;
    used.add(team.floor);
    hqPeople(team).forEach((p, i) => {
      seats[p.id] = teamDesk(team.floor, i);
    });
  }
  return seats;
}

/** Level to team name, for the lift picker and the lobby directory. */
export function teamFloorNames(teams: readonly Team[]): Record<number, string> {
  const names: Record<number, string> = {};
  for (const team of teams) if (isTeamLevel(team.floor) && inHq(team) && names[team.floor] === undefined) names[team.floor] = team.name;
  return names;
}

/** The team whose floor `level` is, or null. */
export const teamOnFloor = (teams: readonly Team[], level: number): Team | null => teams.find((t) => t.floor === level && isTeamLevel(level) && inHq(t)) ?? null;

/**
 * The roster still thinks in departments; a team is not one. Every team agent gets the same
 * placeholder so the floor's summary line counts people and does not list departments.
 */
const TEAM_DEPARTMENT: OfficeDepartment = "research";

/** The roster entries of a team's HQ people. Working shows as busy; every other state as idle. */
export function teamRoster(team: Team, agents: Readonly<Record<string, AgentLite>>): AgentSpec[] {
  return hqPeople(team).map((p) => ({
    id: p.id,
    name: p.name,
    department: TEAM_DEPARTMENT,
    harness: "claude-code",
    status: agents[p.id]?.state === "working" ? "busy" : "idle",
    teamId: team.id,
  }));
}
