// Who can use what, as the rows of the Access screen. Pure: grants and staff in, rows out.

import type { Agent } from "../hub/contract";
import type { App, Grant, Level, OnceUse, Scope, TeamLite } from "./types";

export type AccessCell = {
  app: string;
  /** The grant that decides for this row and app: the row's own, else (for a member) the team's. */
  grant: Grant | null;
  /** True on a member's row when the grant shown is the team's default, not their own. */
  inherited: boolean;
  /** "Allow once" answers for this agent and app, newest first. Never on a team row. */
  once: OnceUse[];
};

export type AccessRow = {
  kind: "team" | "agent";
  id: string;
  name: string;
  /** Under the name: "Team default", "Lead", "Chief of Staff", or "". */
  note: string;
  agent: Agent | null;
  cells: AccessCell[];
};

export type AccessGroup = {
  /** The team's id, or "" for the people on their own. */
  id: string;
  title: string;
  rows: AccessRow[];
};

export const LEVEL_LABEL: Record<Level, string> = { read: "Read", write: "Read and write" };
export const SCOPE_LABEL: Record<Scope, string> = { project: "This project", always: "Always" };

const find = (grants: readonly Grant[], kind: "agent" | "team", id: string, app: string) =>
  grants.find((g) => g.subject.kind === kind && g.subject.id === id && g.app === app) ?? null;

/** The grant that decides for an agent and an app: their own, else their team's. */
export function decidingGrant(grants: readonly Grant[], agent: Pick<Agent, "id" | "teamId">, app: string): { grant: Grant | null; inherited: boolean } {
  const own = find(grants, "agent", agent.id, app);
  if (own || !agent.teamId) return { grant: own, inherited: false };
  const team = find(grants, "team", agent.teamId, app);
  return { grant: team, inherited: team !== null };
}

const roleNote = (agent: Agent): string => (agent.role === "chief" ? "Chief of Staff" : agent.role === "lead" ? "Lead" : "");

export function accessRows(
  agents: readonly Agent[],
  teams: readonly TeamLite[],
  apps: readonly App[],
  grants: readonly Grant[],
  once: readonly OnceUse[],
): AccessGroup[] {
  const newestFirst = [...once].sort((a, b) => b.createdAt - a.createdAt);
  const agentRow = (agent: Agent): AccessRow => ({
    kind: "agent",
    id: agent.id,
    name: agent.name,
    note: roleNote(agent),
    agent,
    cells: apps.map((app) => ({
      app: app.slug,
      ...decidingGrant(grants, agent, app.slug),
      once: newestFirst.filter((o) => o.agentId === agent.id && o.app === app.slug),
    })),
  });
  const byName = (a: Agent, b: Agent) => Number(b.role === "chief") - Number(a.role === "chief") || Number(b.role === "lead") - Number(a.role === "lead") || a.name.localeCompare(b.name);

  // Teams: the ones the backend lists, and any an agent names that it did not.
  const teamIds = [...new Set([...teams.map((t) => t.id), ...agents.flatMap((a) => (a.teamId ? [a.teamId] : []))])];
  const groups: AccessGroup[] = teamIds.map((id) => {
    const name = teams.find((t) => t.id === id)?.name || "Team";
    const members = agents.filter((a) => a.teamId === id).sort(byName);
    const teamRow: AccessRow = {
      kind: "team",
      id,
      name: `Everyone on ${name}`,
      note: "Team default",
      agent: null,
      cells: apps.map((app) => ({ app: app.slug, grant: find(grants, "team", id, app.slug), inherited: false, once: [] })),
    };
    return { id, title: name, rows: [teamRow, ...members.map(agentRow)] };
  });
  const alone = agents.filter((a) => !a.teamId).sort(byName);
  if (alone.length) groups.push({ id: "", title: groups.length ? "On their own" : "", rows: alone.map(agentRow) });
  return groups;
}

/** What a cell says to a screen reader and in its tooltip. */
export function cellLabel(row: AccessRow, cell: AccessCell, appName: string): string {
  if (!cell.grant) return `${row.name}: no access to ${appName}`;
  const how = cell.inherited ? "from the team default" : SCOPE_LABEL[cell.grant.scope].toLowerCase();
  return `${row.name}: ${LEVEL_LABEL[cell.grant.level].toLowerCase()} in ${appName}, ${how}`;
}

/** How many agents can use an app right now, through a grant of their own or their team's. */
export function peopleWithAccess(agents: readonly Agent[], grants: readonly Grant[], app: string): number {
  return agents.filter((a) => decidingGrant(grants, a, app).grant !== null).length;
}
