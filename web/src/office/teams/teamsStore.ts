// What the page knows about teams: proposals waiting for an answer, teams, their tasks, the
// activity, open sign-offs and what each team agent is doing. `reduce` is pure (an event in, the
// next state out); the store around it is the usual subscribe API.

import { useSyncExternalStore } from "react";
import type { AgentLite, Proposal, Signoff, Snapshot, Task, Team, TeamEvent, TeamMessage } from "./types";

export type TeamsState = {
  /** "connecting" until the backend or the fake has answered. */
  source: "connecting" | "backend" | "fake";
  proposals: Proposal[];
  teams: Team[];
  tasks: Task[];
  messages: TeamMessage[];
  signoffs: Signoff[];
  /** Team agents by id: their state and current task. */
  agents: Record<string, AgentLite>;
};

export const EMPTY_TEAMS: TeamsState = { source: "connecting", proposals: [], teams: [], tasks: [], messages: [], signoffs: [], agents: {} };

const MESSAGE_LIMIT = 400;

/** Replaces the item with the same id, or appends it. */
function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  return i < 0 ? [...list, item] : list.map((x, k) => (k === i ? item : x));
}

export function loadSnapshot(state: TeamsState, snap: Snapshot, source: TeamsState["source"]): TeamsState {
  return { ...state, source, proposals: snap.proposals, teams: snap.teams, tasks: snap.tasks, messages: snap.messages, signoffs: snap.signoffs };
}

/** The state after one event. Unknown events and events without their record change nothing. */
export function reduce(state: TeamsState, event: TeamEvent | { type: string }): TeamsState {
  const e = event as TeamEvent;
  switch (e.type) {
    case "team.proposed":
    case "team.proposal_updated":
      if (!e.proposal) return state;
      return e.proposal.status === "pending"
        ? { ...state, proposals: upsert(state.proposals, e.proposal) }
        : { ...state, proposals: state.proposals.filter((p) => p.id !== e.proposal.id) };
    case "team.proposal_rejected":
      return e.proposal ? { ...state, proposals: state.proposals.filter((p) => p.id !== e.proposal.id) } : state;
    case "team.created":
    case "team.updated":
    case "team.delivered":
      return e.team ? { ...state, teams: upsert(state.teams, e.team) } : state;
    case "team.dismissed": {
      if (!e.team) return state;
      const id = e.team.id;
      const gone = new Set(e.team.people.map((p) => p.id));
      return {
        ...state,
        teams: state.teams.filter((t) => t.id !== id),
        tasks: state.tasks.filter((t) => t.teamId !== id),
        messages: state.messages.filter((m) => m.teamId !== id),
        signoffs: state.signoffs.filter((s) => s.teamId !== id),
        agents: Object.fromEntries(Object.entries(state.agents).filter(([agent]) => !gone.has(agent))),
      };
    }
    case "team.message":
      return e.message ? { ...state, messages: [...state.messages, e.message].slice(-MESSAGE_LIMIT) } : state;
    case "task.created":
    case "task.updated":
      return e.task ? { ...state, tasks: upsert(state.tasks, e.task) } : state;
    case "approval.requested":
      // Only sign-offs of a team; other approvals belong to the agent chat.
      return e.approval?.teamId ? { ...state, signoffs: upsert(state.signoffs, e.approval) } : state;
    case "approval.resolved":
      return e.id ? { ...state, signoffs: state.signoffs.filter((s) => s.id !== e.id) } : state;
    case "agent.created":
    case "agent.updated":
      if (!e.agent?.id) return state;
      // Only agents of a team are kept here; the agent store has the rest.
      if (!e.agent.teamId && !state.agents[e.agent.id]) return state;
      return { ...state, agents: { ...state.agents, [e.agent.id]: { id: e.agent.id, teamId: e.agent.teamId, state: e.agent.state, currentTask: e.agent.currentTask ?? "" } } };
    case "agent.removed": {
      if (!state.agents[e.id]) return state;
      const { [e.id]: _gone, ...agents } = state.agents;
      return { ...state, agents };
    }
    case "hello":
      return Array.isArray(e.agents) ? e.agents.reduce((s, agent) => reduce(s, { type: "agent.updated", agent }), state) : state;
    default:
      return state;
  }
}

/** The tasks on a team's board: those of its current goal. */
export const boardTasks = (state: TeamsState, team: Team): Task[] => state.tasks.filter((t) => t.teamId === team.id && t.round === team.round);

/** Who an id is, for display: a teammate's name, or "You" for the user. */
export function nameOf(team: Team, id: string): string {
  if (id === "user") return "You";
  return team.people.find((p) => p.id === id)?.name ?? "Someone";
}

export function createTeamsStore() {
  let state = EMPTY_TEAMS;
  const listeners = new Set<() => void>();
  const set = (next: TeamsState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((l) => l());
  };
  return {
    get: (): TeamsState => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    apply(event: TeamEvent | { type: string }) {
      set(reduce(state, event));
    },
    load(snap: Snapshot, source: TeamsState["source"]) {
      set(loadSnapshot(state, snap, source));
    },
    setAgents(agents: readonly AgentLite[]) {
      set({ ...state, agents: Object.fromEntries(agents.filter((a) => a.teamId).map((a) => [a.id, a])) });
    },
    reset() {
      set(EMPTY_TEAMS);
    },
  };
}

export const teamsStore = createTeamsStore();

export const useTeams = (): TeamsState => useSyncExternalStore(teamsStore.subscribe, teamsStore.get);
