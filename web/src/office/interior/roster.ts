// The Interior_Agent roster: who works in the HQ and whether they are busy. It starts empty: the
// staff come from the backend (agents/rosterSync.ts) or are hired from the marketplace in the demo.
// The Wall_Screen and the desk assignment read it.
// Statuses change through `setStatus`; `startStatusTicker` flips one now and then so the demo
// office looks alive until real agent sessions drive it.

import { useSyncExternalStore } from "react";
import type { Harness } from "../characters/appearance";
import type { DeskId } from "./types";

export type AgentStatus = "busy" | "idle";
export type OfficeDepartment = "support" | "inbox" | "marketing" | "research" | "design";
export type AgentSpec = {
  id: string;
  name: string;
  department: OfficeDepartment;
  harness: Harness;
  status: AgentStatus;
  /**
   * Set for an agent that comes from the backend (see agents/rosterSync.ts). The demo ticker and
   * `setStatus` leave such an agent alone: its `state` is the truth.
   */
  live?: true;
  /** The backend's harness id, when it is not one of the office's own. */
  harnessId?: string;
  state?: "idle" | "working" | "needs_you" | "stuck" | "offline";
  currentTask?: string;
  /** Character id; without it the agent gets a seeded random character. */
  appearance?: string;
  /** The desk the agent's record names; honoured by `assignDesks` when that desk exists. */
  desk?: DeskId;
  /** Set for an agent of a team (office/teams): it sits on its team's floor and the demo ticker leaves it alone. */
  teamId?: string;
};

/** Eight sample agents for tests (the office itself starts empty). The ids match the plaza crowd. */
export const DEMO_ROSTER: readonly AgentSpec[] = [
  { id: "agent-ava", name: "Ava", department: "support", harness: "kiro", status: "busy" },
  { id: "agent-ben", name: "Ben", department: "support", harness: "claude-code", status: "idle" },
  { id: "agent-cleo", name: "Cleo", department: "marketing", harness: "codex", status: "busy" },
  { id: "agent-dev", name: "Dev", department: "research", harness: "kiro", status: "idle" },
  { id: "agent-eli", name: "Eli", department: "design", harness: "gemini-cli", status: "busy" },
  { id: "agent-fay", name: "Fay", department: "inbox", harness: "opencode", status: "idle" },
  { id: "agent-gus", name: "Gus", department: "marketing", harness: "claude-code", status: "busy" },
  { id: "agent-hal", name: "Hal", department: "research", harness: "goose", status: "idle" },
];

/** The part of the store a reader needs. Tests pass a fake of this shape. */
export type RosterSource = {
  get(): readonly AgentSpec[];
  subscribe(listener: () => void): () => void;
};

let roster: readonly AgentSpec[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

let nextId = 1;

export const rosterStore = {
  get: (): readonly AgentSpec[] => roster,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Adds an agent at the end of the roster. */
  add(spec?: Partial<Omit<AgentSpec, "id">>): AgentSpec {
    const agent: AgentSpec = {
      id: `agent-extra-${nextId}`,
      name: spec?.name ?? `Agent ${nextId}`,
      department: spec?.department ?? "support",
      harness: spec?.harness ?? "kiro",
      status: spec?.status ?? "idle",
    };
    nextId += 1;
    roster = [...roster, agent];
    emit();
    return agent;
  },
  /** Replaces the whole roster (the real staff from the backend). */
  replace(next: readonly AgentSpec[]): void {
    roster = next;
    emit();
  },
  /** Adds an agent, or replaces the one with the same id. Does nothing when nothing changed. */
  upsert(agent: AgentSpec): void {
    const i = roster.findIndex((a) => a.id === agent.id);
    if (i >= 0 && (Object.keys(agent) as (keyof AgentSpec)[]).every((k) => roster[i][k] === agent[k])) return;
    roster = i < 0 ? [...roster, agent] : roster.map((a, k) => (k === i ? agent : a));
    emit();
  },
  /** Removes the agent with this id. Does nothing when the id is unknown. */
  remove(id: string): void {
    if (!roster.some((a) => a.id === id)) return;
    roster = roster.filter((a) => a.id !== id);
    emit();
  },
  /** Removes the last agent. Does nothing on an empty roster. */
  removeLast(): void {
    if (roster.length === 0) return;
    roster = roster.slice(0, -1);
    emit();
  },
  /** Sets one agent's status. Does nothing when the id is unknown or the status is unchanged. */
  setStatus(id: string, status: AgentStatus): void {
    const i = roster.findIndex((a) => a.id === id);
    if (i < 0 || roster[i].live || roster[i].status === status) return;
    roster = roster.map((a, k) => (k === i ? { ...a, status } : a));
    emit();
  },
};

/**
 * Flips one random agent between busy and idle every 20 to 40 seconds while the page is visible.
 * Returns the function that stops it.
 */
export function startStatusTicker(random: () => number = Math.random): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    timer = setTimeout(tick, 20000 + random() * 20000);
  };
  const tick = () => {
    // Team agents show what they are really doing: only the others are flipped.
    const list = rosterStore.get().filter((a) => a.teamId === undefined);
    const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
    if (visible && list.length > 0) {
      const a = list[Math.floor(random() * list.length) % list.length];
      rosterStore.setStatus(a.id, a.status === "busy" ? "idle" : "busy");
    }
    schedule();
  };
  schedule();
  return () => {
    if (timer !== null) clearTimeout(timer);
  };
}

export function useRoster(): readonly AgentSpec[] {
  return useSyncExternalStore(rosterStore.subscribe, rosterStore.get);
}
