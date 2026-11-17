// Pure: what the page knows about agent computers and how one event changes it. No React, no
// network, no bridge (so it is tested in plain Node). The store around it is `computerStore.ts`.

import { type PaneButton, upsertAction } from "./controlState";
import type { Computer, ComputerEvent } from "./types";

export type ComputersState = {
  /** "connecting" until the backend answers; "demo" when there is none to ask (a plain browser). */
  link: "connecting" | "backend" | "demo";
  /** False while the event socket is down. */
  online: boolean;
  computers: Record<string, Computer>;
  /** The button whose request is in flight, per agent. */
  busy: Record<string, PaneButton | undefined>;
  /** The last request that failed, per agent, in words. */
  failed: Record<string, string | undefined>;
};

export const EMPTY_COMPUTERS: ComputersState = { link: "connecting", online: false, computers: {}, busy: {}, failed: {} };

export const without = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _gone, ...rest } = record;
  return rest;
};

/** The state after one event. Unknown events change nothing. */
export function reduce(state: ComputersState, event: ComputerEvent | { type: string }): ComputersState {
  const e = event as ComputerEvent;
  switch (e.type) {
    case "computer.state":
      return e.computer && e.agentId ? { ...state, computers: { ...state.computers, [e.agentId]: e.computer } } : state;
    case "computer.action": {
      const computer = state.computers[e.agentId];
      if (!computer || !e.action) return state;
      return { ...state, computers: { ...state.computers, [e.agentId]: { ...computer, lastActions: upsertAction(computer.lastActions, e.action) } } };
    }
    case "agent.removed": {
      const id = e.agentId ?? e.id ?? "";
      return id in state.computers ? { ...state, computers: without(state.computers, id), busy: without(state.busy, id), failed: without(state.failed, id) } : state;
    }
    default:
      return state;
  }
}

/** The agent whose computer to open when the user answers a login ask with "Open computer". */
export function loginToOpen(event: { type: string; [key: string]: unknown }): string | null {
  if (event.type !== "approval.resolved" || event.decision !== "open_computer") return null;
  const id = typeof event.approvalId === "string" ? event.approvalId : typeof event.id === "string" ? event.id : "";
  return id.startsWith("login-") && typeof event.agentId === "string" ? event.agentId : null;
}

/**
 * A computer read over HTTP, merged into what the page already has. An HTTP reply can be older
 * than an event that came over the socket meanwhile (Hand back replies after the agent's waiting
 * call has finished), so an action the page already saw finish is not set back to running, and
 * actions only the page has are kept.
 */
export function mergeComputer(current: Computer | undefined, fresh: Computer): Computer {
  if (!current) return fresh;
  const known = new Map(current.lastActions.map((a) => [a.id, a]));
  const merged = fresh.lastActions.map((a) => {
    const seen = known.get(a.id);
    return seen && a.status === "running" ? seen : a;
  });
  const ids = new Set(merged.map((a) => a.id));
  const extra = current.lastActions.filter((a) => !ids.has(a.id));
  return { ...fresh, lastActions: [...merged, ...extra].sort((x, y) => x.ts - y.ts).slice(-30) };
}
