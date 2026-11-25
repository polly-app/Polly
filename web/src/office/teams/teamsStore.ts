// What the page knows about teams: proposals waiting for an answer, teams, each team's chat, and
// what each team agent is doing. `reduce` is pure (an event in, the next state out); the store
// around it is the usual subscribe API. When you last read each chat is kept on this device.

import { useSyncExternalStore } from "react";
import type { AgentLite, Post, Proposal, Snapshot, Team, TeamEvent } from "./types";
import { USER } from "./types";

export type TeamsState = {
  /** "connecting" until the backend or the fake has answered. */
  source: "connecting" | "backend" | "fake";
  proposals: Proposal[];
  teams: Team[];
  /** Each team's chat, oldest first. */
  posts: Record<string, Post[]>;
  /** Team agents by id: their state and current task. */
  agents: Record<string, AgentLite>;
  /** When you last read each team's chat (seconds). */
  read: Record<string, number>;
};

const READ_KEY = "polly.teams.read";
function savedRead(): Record<string, number> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(READ_KEY) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export const EMPTY_TEAMS: TeamsState = { source: "connecting", proposals: [], teams: [], posts: {}, agents: {}, read: {} };

/** Posts kept per team in the page. */
const POST_LIMIT = 600;

/** Replaces the item with the same id, or appends it. */
function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  return i < 0 ? [...list, item] : list.map((x, k) => (k === i ? item : x));
}

function byTeam(posts: readonly Post[]): Record<string, Post[]> {
  const out: Record<string, Post[]> = {};
  for (const p of posts) (out[p.teamId] ??= []).push(p);
  for (const list of Object.values(out)) list.sort((a, b) => a.at - b.at);
  return out;
}

export function loadSnapshot(state: TeamsState, snap: Snapshot, source: TeamsState["source"]): TeamsState {
  return { ...state, source, proposals: snap.proposals, teams: snap.teams, posts: byTeam(snap.posts ?? []) };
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
      return e.team ? { ...state, teams: upsert(state.teams, e.team) } : state;
    case "team.dismissed": {
      if (!e.team) return state;
      const id = e.team.id;
      const gone = new Set(e.team.people.map((p) => p.id));
      const { [id]: _posts, ...posts } = state.posts;
      return {
        ...state,
        teams: state.teams.filter((t) => t.id !== id),
        posts,
        agents: Object.fromEntries(Object.entries(state.agents).filter(([agent]) => !gone.has(agent))),
      };
    }
    case "team.post": {
      const post = e.post;
      if (!post?.teamId) return state;
      const list = state.posts[post.teamId] ?? [];
      if (list.some((p) => p.id === post.id)) return state;
      return { ...state, posts: { ...state.posts, [post.teamId]: [...list, post].slice(-POST_LIMIT) } };
    }
    case "agent.created":
    case "agent.updated":
      if (!e.agent?.id) return state;
      // Only agents of a team are kept here; the agent store has the rest.
      if (!e.agent.teamId && !state.agents[e.agent.id]) return state;
      return { ...state, agents: { ...state.agents, [e.agent.id]: { id: e.agent.id, name: e.agent.name, teamId: e.agent.teamId, state: e.agent.state, currentTask: e.agent.currentTask ?? "" } } };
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

/** Posts in a team's chat you have not read: anyone's but your own. */
export function unread(state: TeamsState, teamId: string): number {
  const since = state.read[teamId] ?? 0;
  return (state.posts[teamId] ?? []).filter((p) => p.at > since && p.fromId !== USER && p.kind !== "system").length;
}

/** Teams that wait on you (asked you, paused, stuck) plus proposals to answer: the tab's badge. */
export function waitingOnYou(state: TeamsState): number {
  return state.proposals.length + state.teams.filter((t) => t.status === "needs_you" || t.status === "paused" || t.status === "stuck").length;
}

/** Teams, the one with the newest post first. */
export const teamsByRecent = (teams: readonly Team[]): Team[] => [...teams].sort((a, b) => (b.lastAt || b.createdAt) - (a.lastAt || a.createdAt));

/** Who an id is, for display: a teammate's name, "You", or Polly's own voices. */
export function nameOf(team: Team, id: string): string {
  if (id === USER) return "You";
  if (id === "polly") return "Polly";
  if (id === "routine") return "Routine";
  return team.people.find((p) => p.id === id)?.name ?? "Chief of Staff";
}

export function createTeamsStore() {
  let state: TeamsState = { ...EMPTY_TEAMS, read: savedRead() };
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
    /** You have read a team's chat up to its newest post. */
    markRead(teamId: string) {
      const last = state.posts[teamId]?.at(-1)?.at ?? 0;
      if ((state.read[teamId] ?? 0) >= last) return;
      const read = { ...state.read, [teamId]: last };
      try {
        localStorage.setItem(READ_KEY, JSON.stringify(read));
      } catch {
        // Private window or blocked storage: it is just not remembered.
      }
      set({ ...state, read });
    },
    reset() {
      set({ ...EMPTY_TEAMS, read: state.read });
    },
  };
}

export const teamsStore = createTeamsStore();

export const useTeams = (): TeamsState => useSyncExternalStore(teamsStore.subscribe, teamsStore.get);
