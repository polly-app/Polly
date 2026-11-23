// The page's record of agent computers: one per agent that has one, from the backend's
// `/computers` and its `computer.*` events (`computerState.ts` holds the pure part). Nothing here
// runs until the tablet first shows a computer part (`start` is called on mount), and nothing
// ticks: it only reacts to events.

import { useSyncExternalStore } from "react";
import { type BackendInfo, discoverBackend, openSocket, type Socket } from "../agents/backend";
import { onBackendConfig } from "../hub/connection";
import { type ComputerApi, computerApi, sayWhy } from "./computerApi";
import { type ComputersState, EMPTY_COMPUTERS, loginToOpen, mergeComputer, reduce, without } from "./computerState";
import type { PaneButton } from "./controlState";
import type { HandbackOutcome } from "./types";

let state: ComputersState = EMPTY_COMPUTERS;
const listeners = new Set<() => void>();
let api: ComputerApi | null = null;
let socket: Socket | null = null;
let started = false;
let onOpenLogin: (agentId: string) => void = () => undefined;

function set(next: ComputersState) {
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}

async function load(using: ComputerApi) {
  try {
    const list = await using.list();
    if (api !== using) return;
    set({ ...state, link: "backend", online: true, computers: Object.fromEntries(list.map((c) => [c.agentId, c])) });
  } catch {
    // Not a Polly backend, or not up yet: the socket keeps trying and calls this again.
  }
}

let address = "";

function connect(info: BackendInfo) {
  // The same address may arrive from more than one place.
  if (`${info.url} ${info.token}` === address) return;
  address = `${info.url} ${info.token}`;
  socket?.close();
  const using = (api = computerApi(info));
  socket = openSocket(info, {
    onOpen: () => void load(using),
    onClose: () => api === using && set({ ...state, online: false }),
    onEvent: (event) => {
      if (api !== using) return;
      set(reduce(state, event));
      const agentId = loginToOpen(event as { type: string });
      if (agentId) onOpenLogin(agentId);
    },
  });
}

export const computerStore = {
  get: (): ComputersState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Finds the backend and follows its events. Safe to call more than once. */
  start(): void {
    if (started) return;
    started = true;
    discoverBackend(connect);
    // The tablet's own channel for the backend address, in case that one answers first.
    onBackendConfig(connect);
    // A plain browser with no backend address has none coming.
    setTimeout(() => state.link === "connecting" && api === null && set({ ...state, link: "demo" }), 2500);
  },
  api: (): ComputerApi | null => api,
  /** Called with the agent whose login ask the user answered with "Open computer". */
  onOpenLogin(handler: (agentId: string) => void) {
    onOpenLogin = handler;
  },
  /** Reads one agent's computer fresh (the sandbox may have gone to sleep by itself). */
  async refresh(agentId: string): Promise<void> {
    const using = api;
    if (!using) return;
    try {
      const computer = await using.get(agentId);
      if (api === using) set({ ...state, link: "backend", computers: { ...state.computers, [agentId]: mergeComputer(state.computers[agentId], computer) } });
    } catch (error) {
      if (api === using && state.link === "backend") set({ ...state, failed: { ...state.failed, [agentId]: sayWhy(error) } });
    }
  },
  /** Runs one of the pane's buttons against the backend. Hand back carries how it ended. */
  async press(agentId: string, button: Exclude<PaneButton, "settings">, ending?: { outcome: HandbackOutcome; note?: string }): Promise<void> {
    const using = api;
    if (!using || state.busy[agentId]) return;
    set({ ...state, busy: { ...state.busy, [agentId]: button }, failed: without(state.failed, agentId) });
    const call = {
      start: using.start,
      retry: using.start,
      stop: using.stop,
      takeover: using.takeover,
      handback: (id: string) => using.handback(id, ending?.outcome, ending?.note),
      delete: using.remove,
    }[button];
    try {
      const computer = await call(agentId);
      if (api === using) set({ ...state, computers: { ...state.computers, [agentId]: mergeComputer(state.computers[agentId], computer) } });
    } catch (error) {
      if (api === using) set({ ...state, failed: { ...state.failed, [agentId]: sayWhy(error) } });
    } finally {
      set({ ...state, busy: without(state.busy, agentId) });
    }
  },
  dismissFailure(agentId: string) {
    if (state.failed[agentId]) set({ ...state, failed: without(state.failed, agentId) });
  },
};

export const useComputers = (): ComputersState => useSyncExternalStore(computerStore.subscribe, computerStore.get);
