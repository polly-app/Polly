// How a `/ws` event changes the agent store's state. Pure: no React, Three.js or DOM, so it runs
// in tests. Messages and activities are upserts: an event carries the whole item and replaces
// the one with the same id.

import type { Activity, AgentEvent, AgentStoreState, ChatMessage, Conversation, Transcript } from "./types";

export const EMPTY_CONVERSATION: Conversation = { messages: [], activities: [], loaded: false };

export const INITIAL_STATE: AgentStoreState = {
  connection: "disconnected",
  everConnected: false,
  agents: [],
  approvals: [],
  conversations: {},
  harnesses: [],
  options: {},
};

function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  // New items arrive at the end, so look from the end.
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].id === item.id) {
      const next = list.slice();
      next[i] = item;
      return next;
    }
  }
  return [...list, item];
}

function withConversation(state: AgentStoreState, agentId: string, change: (c: Conversation) => Conversation): AgentStoreState {
  const current = state.conversations[agentId] ?? EMPTY_CONVERSATION;
  return { ...state, conversations: { ...state.conversations, [agentId]: change(current) } };
}

/** The state after `event`. Unknown events (other stages' `team.*`, `task.*`) change nothing. */
export function applyEvent(state: AgentStoreState, event: AgentEvent | { type: string }): AgentStoreState {
  const e = event as AgentEvent;
  switch (e.type) {
    case "hello": {
      const ids = new Set(e.agents.map((a) => a.id));
      const conversations = Object.fromEntries(Object.entries(state.conversations).filter(([id]) => ids.has(id)));
      return { ...state, connection: "connected", everConnected: true, agents: e.agents, approvals: e.approvals, conversations };
    }
    case "agent.created":
    case "agent.updated":
      return { ...state, agents: upsert(state.agents, e.agent) };
    case "agent.removed": {
      const { [e.id]: _gone, ...conversations } = state.conversations;
      return {
        ...state,
        agents: state.agents.filter((a) => a.id !== e.id),
        approvals: state.approvals.filter((a) => a.agentId !== e.id),
        conversations,
      };
    }
    case "agent.cleared":
      return {
        ...withConversation(state, e.agentId, () => ({ messages: [], activities: [], loaded: true })),
        approvals: state.approvals.filter((a) => a.agentId !== e.agentId),
      };
    case "agent.options": {
      if (e.options) return { ...state, options: { ...state.options, [e.agentId]: e.options } };
      // Not known any more (the harness changed).
      const { [e.agentId]: _gone, ...options } = state.options;
      return { ...state, options };
    }
    case "agent.message":
      return withConversation(state, e.agentId, (c) => ({ ...c, messages: upsert(c.messages, e.message) }));
    case "agent.activity":
      return withConversation(state, e.agentId, (c) => ({ ...c, activities: upsert(c.activities, e.activity) }));
    case "approval.requested":
      return { ...state, approvals: upsert(state.approvals, e.approval) };
    case "approval.resolved":
      return { ...state, approvals: state.approvals.filter((a) => a.id !== e.id) };
    default:
      return state;
  }
}

/** Merges a transcript fetched over HTTP with what arrived live while it loaded (live wins). */
export function applyTranscript(state: AgentStoreState, agentId: string, t: Transcript): AgentStoreState {
  return withConversation(state, agentId, (c) => {
    let messages: ChatMessage[] = t.messages;
    for (const m of c.messages) messages = upsert(messages, m);
    let activities: Activity[] = t.activities;
    for (const a of c.activities) activities = upsert(activities, a);
    return { messages, activities, loaded: true };
  });
}

export type TimelineItem = { kind: "message"; ts: number; message: ChatMessage } | { kind: "activity"; ts: number; activity: Activity };

/** Messages and activities in the order they happened. */
export function timeline(c: Conversation): TimelineItem[] {
  const items: TimelineItem[] = [
    ...c.messages.map((message) => ({ kind: "message" as const, ts: message.ts, message })),
    ...c.activities.map((activity) => ({ kind: "activity" as const, ts: activity.ts, activity })),
  ];
  // A stable sort: items with the same time keep the order they arrived in.
  return items.sort((a, b) => a.ts - b.ts);
}

/** The files the agent made or changed: those named by steps that are done, first seen first. */
export function filesOf(c: Conversation): string[] {
  const out: string[] = [];
  for (const a of c.activities) if (a.status === "done") for (const f of a.files) if (!out.includes(f)) out.push(f);
  return out;
}

export const fileName = (path: string): string => path.split("/").filter(Boolean).pop() ?? path;
