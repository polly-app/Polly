// What the tablet knows, and how events change it. Pure: no React, no network.

import type { Agent, AgentState, Approval, ChatMessage, HubEvent, Snapshot } from "./contract";

export type HubData = {
  agents: Agent[];
  approvals: Approval[];
  /** Chat history per agent, oldest first. Present only once loaded or once a message arrived. */
  messages: Record<string, ChatMessage[]>;
  /** The latest activity line per agent ("Reading the brief"). */
  activity: Record<string, string>;
  /** Asks answered by voice in this session, newest last: the chat says "Answered by voice". */
  answered?: VoiceAnswer[];
};

export type VoiceAnswer = { approvalId: string; agentId: string; title: string; label: string; at: number };

export const EMPTY_HUB: HubData = { agents: [], approvals: [], messages: {}, activity: {} };

const byTime = (a: Approval, b: Approval) => a.createdAt - b.createdAt;

export function applySnapshot(data: HubData, s: Snapshot): HubData {
  return { ...data, agents: s.agents, approvals: [...s.approvals].sort(byTime) };
}

export function setHistory(data: HubData, agentId: string, history: ChatMessage[]): HubData {
  // Keep any message that arrived over the socket while the history was loading.
  const known = new Set(history.map((m) => m.id));
  const extra = (data.messages[agentId] ?? []).filter((m) => !known.has(m.id));
  return { ...data, messages: { ...data.messages, [agentId]: [...history, ...extra] } };
}

export function applyEvent(data: HubData, e: HubEvent): HubData {
  switch (e.type) {
    case "agent.created":
    case "agent.updated": {
      const i = data.agents.findIndex((a) => a.id === e.agent.id);
      const agents = i < 0 ? [...data.agents, e.agent] : data.agents.map((a, k) => (k === i ? e.agent : a));
      return { ...data, agents };
    }
    case "agent.removed": {
      const { [e.agentId]: _m, ...messages } = data.messages;
      const { [e.agentId]: _a, ...activity } = data.activity;
      return {
        agents: data.agents.filter((a) => a.id !== e.agentId),
        approvals: data.approvals.filter((a) => a.agentId !== e.agentId),
        messages,
        activity,
      };
    }
    case "agent.cleared": {
      const { [e.agentId]: _a, ...activity } = data.activity;
      return { ...data, messages: { ...data.messages, [e.agentId]: [] }, activity, approvals: data.approvals.filter((a) => a.agentId !== e.agentId) };
    }
    case "agent.message": {
      const list = data.messages[e.agentId] ?? [];
      const i = list.findIndex((m) => m.id === e.messageId);
      const next =
        i < 0
          ? [...list, { id: e.messageId, agentId: e.agentId, role: e.role, text: e.text, done: e.done, ...(e.files?.length ? { files: e.files } : {}) }]
          : // A chunk carries only the new text.
            list.map((m, k) => (k === i ? { ...m, text: m.text + e.text, done: e.done } : m));
      // A new message makes this the most recent chat; its later chunks leave the order alone.
      const agents = i < 0 ? data.agents.map((a) => (a.id === e.agentId ? { ...a, lastChatAt: Date.now() / 1000 } : a)) : data.agents;
      return { ...data, agents, messages: { ...data.messages, [e.agentId]: next } };
    }
    case "agent.activity":
      return { ...data, activity: { ...data.activity, [e.agentId]: e.text } };
    case "approval.requested":
      if (data.approvals.some((a) => a.id === e.approval.id)) return data;
      return { ...data, approvals: [...data.approvals, e.approval].sort(byTime) };
    case "approval.resolved": {
      const approvals = data.approvals.filter((a) => a.id !== e.approvalId);
      const was = data.approvals.find((a) => a.id === e.approvalId);
      if (e.by !== "voice" || !was) return { ...data, approvals };
      const answer: VoiceAnswer = { approvalId: was.id, agentId: was.agentId, title: was.title, label: e.label ?? "", at: Date.now() };
      return { ...data, approvals, answered: [...(data.answered ?? []).slice(-19), answer] };
    }
    default:
      return data;
  }
}

const STATE_ORDER: Record<AgentState, number> = { needs_you: 0, stuck: 1, working: 2, idle: 3, offline: 4 };

/**
 * People, those who need the user first; then stuck, working, idle, offline. The Chief leads its
 * group; then whoever the user talked with most recently, then by name.
 */
export function sortPeople(agents: readonly Agent[]): Agent[] {
  return [...agents].sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      Number(b.role === "chief") - Number(a.role === "chief") ||
      (b.lastChatAt ?? 0) - (a.lastChatAt ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

export const chiefOf = (agents: readonly Agent[]): Agent | undefined => agents.find((a) => a.role === "chief");

export const STATE_LABEL: Record<AgentState, string> = {
  idle: "Idle",
  working: "Working",
  needs_you: "Needs you",
  stuck: "Stuck",
  offline: "Offline",
};
