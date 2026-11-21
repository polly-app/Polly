// A short log of what the agents did, for the agents dashboard: one line each time an agent's state,
// task or activity line changes, with the time, and since when each agent has been working. The
// tablet's data keeps only the latest line per agent, so this is kept here, in memory, from the
// moment the office opens (it starts with everyone who is busy as they are; idle is not news).
// Newest first, 60 lines at most.

import type { Agent, AgentState } from "../hub/contract";
import type { HubData } from "../hub/hubState";

export type LogLine = { id: number; at: number; agentId: string; name: string; state: AgentState; text: string };
export type ActivityLog = { lines: LogLine[]; workingSince: Record<string, number> };

const MAX = 60;

type Seen = { state: AgentState; task: string; activity: string };

/** Pure: the log after the data changed from what was `seen` (by agent id) at time `now`. */
export function logStep(log: ActivityLog, seen: Map<string, Seen>, data: HubData, now: number, next: () => number): ActivityLog {
  let lines = log.lines;
  const workingSince = { ...log.workingSince };
  const add = (a: Agent, text: string) => {
    lines = [{ id: next(), at: now, agentId: a.id, name: a.name, state: a.state, text }, ...lines].slice(0, MAX);
  };
  const ids = new Set<string>();
  for (const a of data.agents) {
    ids.add(a.id);
    const was = seen.get(a.id);
    const activity = data.activity[a.id] ?? "";
    const task = a.currentTask ?? "";
    // Back to idle after working: what was finished. Idle from the start is not news.
    const done = a.state === "idle" && was?.state === "working" ? `Done${was.task ? `: ${was.task}` : ""}` : "";
    const text =
      done ||
      activity ||
      task ||
      (a.state === "working" ? "Working" : a.state === "needs_you" ? "Waiting on you" : a.state === "stuck" ? (a.stateDetail ?? "Stuck") : a.state === "offline" ? "Offline" : "Idle");
    const changed = !was || was.state !== a.state || was.task !== task || was.activity !== activity;
    if (changed && !(a.state === "idle" && !done && !activity && !task)) add(a, text);
    if (a.state === "working") workingSince[a.id] ??= now;
    else delete workingSince[a.id];
    seen.set(a.id, { state: a.state, task, activity });
  }
  for (const id of [...seen.keys()]) if (!ids.has(id)) seen.delete(id);
  return { lines, workingSince };
}

let log: ActivityLog = { lines: [], workingSince: {} };
const seen = new Map<string, Seen>();
const listeners = new Set<() => void>();
let ids = 0;
let started = false;

export const activityLog = {
  get: (): ActivityLog => log,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Follows the tablet's data from now on (once per page). */
  start(source: { get(): { data: HubData }; subscribe(l: () => void): () => void }) {
    if (started) return;
    started = true;
    const step = () => {
      const next = logStep(log, seen, source.get().data, Date.now(), () => ++ids);
      if (next.lines === log.lines && JSON.stringify(next.workingSince) === JSON.stringify(log.workingSince)) return;
      log = next;
      listeners.forEach((l) => l());
    };
    step();
    source.subscribe(step);
  },
};
