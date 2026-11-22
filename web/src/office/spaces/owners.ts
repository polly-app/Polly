// Who a space belongs to, in words, and who to ask for a change: an agent (itself), a team (its
// Lead) or a department (its first resident). Pure: the caller passes what the stores hold.

import type { Agent } from "../hub/contract";
import type { DepartmentsData } from "../departments/departmentState";
import type { Team } from "../teams/types";

export type OwnerKind = "agent" | "team" | "department" | "gone";

export type Owner = {
  id: string;
  kind: OwnerKind;
  /** "Ava", "Growth team", "Media Studio". */
  name: string;
  /** "Ava's space", "Growth team's space". */
  label: string;
  /** "Team", "Studio" or "" for an agent: a word for a card. */
  word: string;
  /** The agent itself, when it is one of the tablet's agents. */
  agent: Agent | null;
  /** Who a change is asked of (an agent id the tablet can message), and their name. */
  askId: string | null;
  askName: string;
};

export type OwnerContext = {
  agents: readonly Agent[];
  teams: readonly Team[];
  departments: DepartmentsData | null;
};

const possessive = (name: string) => `${name}'s`;

/** A department resident's name when the tablet does not have them as an agent (the demo). */
function residentName(ctx: OwnerContext, agentId: string): string | null {
  const data = ctx.departments;
  if (!data) return null;
  for (const dept of Object.values(data.departments)) {
    const i = dept.residentIds.indexOf(agentId);
    if (i < 0) continue;
    const kind = data.kinds.find((k) => k.id === dept.kindId);
    return kind?.residents[i]?.name ?? null;
  }
  return null;
}

export function ownerOf(id: string, ctx: OwnerContext): Owner {
  const agentOf = (agentId: string) => ctx.agents.find((a) => a.id === agentId) ?? null;
  const agent = agentOf(id);
  if (agent) {
    const name = agent.role === "chief" && !agent.name ? "Chief of Staff" : agent.name;
    return { id, kind: "agent", name, label: `${possessive(name)} space`, word: "", agent, askId: id, askName: name };
  }
  const team = ctx.teams.find((t) => t.id === id);
  if (team) {
    const lead = agentOf(team.leadId);
    const leadName = lead?.name ?? team.people.find((p) => p.id === team.leadId)?.name ?? "the Lead";
    return { id, kind: "team", name: team.name, label: `${possessive(team.name)} space`, word: "Team", agent: null, askId: lead ? lead.id : null, askName: leadName };
  }
  const dept = ctx.departments?.departments[id];
  if (dept) {
    const first = dept.residentIds[0];
    const asked = first ? agentOf(first) : null;
    const askName = asked?.name ?? (first ? residentName(ctx, first) : null) ?? "its residents";
    return { id, kind: "department", name: dept.name, label: `${possessive(dept.name)} space`, word: "Studio", agent: null, askId: asked ? asked.id : null, askName };
  }
  const resident = residentName(ctx, id);
  if (resident) return { id, kind: "agent", name: resident, label: `${possessive(resident)} space`, word: "", agent: null, askId: null, askName: resident };
  return { id, kind: "gone", name: "Someone who left", label: "A space", word: "", agent: null, askId: null, askName: "" };
}

/** "Updated 2h ago", "Updated just now", from a time in seconds. */
export function ago(seconds: number, now = Date.now()): string {
  const s = Math.max(0, Math.round(now / 1000 - seconds));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
