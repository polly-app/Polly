// The page's record of schedules and how backend events change it. Pure: no React or stores.

import type { Schedule } from "./types";

export type SchedulesState = {
  /** Where the schedules come from: still looking, Polly's backend, or the in-memory demo. */
  link: "connecting" | "backend" | "demo";
  schedules: Record<string, Schedule>;
  /** Schedule id to what is under way for it ("run", "save", "delete"). */
  busy: Record<string, string>;
  /** The last failed call, in words. */
  failed: string | null;
};

export const EMPTY_SCHEDULES: SchedulesState = { link: "connecting", schedules: {}, busy: {}, failed: null };

export function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  if (!(key in map)) return map;
  const { [key]: _, ...rest } = map;
  return rest;
}

export function upsert(state: SchedulesState, r: Schedule): SchedulesState {
  return { ...state, schedules: { ...state.schedules, [r.id]: r } };
}

export function drop(state: SchedulesState, id: string): SchedulesState {
  return id in state.schedules ? { ...state, schedules: without(state.schedules, id) } : state;
}

/** Applies one `/ws` event; anything that is not about schedules leaves the state as it is. */
export function reduce(state: SchedulesState, event: { type: string; [key: string]: unknown }): SchedulesState {
  if (event.type === "schedule.updated") {
    const r = event.schedule as Schedule | undefined;
    return r && typeof r.id === "string" ? upsert(state, r) : state;
  }
  if (event.type === "schedule.removed") {
    const id = (event.scheduleId ?? event.id) as unknown;
    return typeof id === "string" ? drop(state, id) : state;
  }
  if (event.type === "agent.removed") {
    const agentId = (event.agentId ?? event.id) as unknown;
    if (typeof agentId !== "string") return state;
    const kept = Object.fromEntries(Object.entries(state.schedules).filter(([, r]) => r.agentId !== agentId));
    return Object.keys(kept).length === Object.keys(state.schedules).length ? state : { ...state, schedules: kept };
  }
  return state;
}

/** One agent's schedules, oldest first. */
export function forAgent(state: SchedulesState, agentId: string): Schedule[] {
  return Object.values(state.schedules)
    .filter((r) => r.agentId === agentId)
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** The line a schedule shows only when something went wrong (or a run is waiting), else null. */
export function trouble(r: Schedule, whenText: (ms: number) => string): { tone: "warn" | "bad"; text: string } | null {
  if (r.waiting) return { tone: "warn", text: "Waiting for the current turn to finish." };
  if (r.lastOutcome === "failed") return { tone: "bad", text: `Failed${r.lastRunAt ? ` ${whenText(r.lastRunAt * 1000)}` : ""}. ${r.lastDetail || "The message could not be sent."}` };
  if (r.lastOutcome === "skipped") return { tone: "warn", text: r.lastDetail ? `Skipped. ${r.lastDetail}` : "The last run was skipped." };
  return null;
}
