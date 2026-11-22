// The page's schedules: from the backend's `/schedules` and its `schedule.*` events, or, with no
// backend, from the in-memory demo. Nothing runs until a Schedules section first shows (`start` is
// called on mount), and nothing ticks: it only reacts to events and the user's changes.

import { useSyncExternalStore } from "react";
import { type BackendInfo, discoverBackend, openSocket, type Socket } from "../agents/backend";
import { onBackendConfig } from "../hub/connection";
import { type SchedulesApi, schedulesApi, sayWhy } from "./schedulesApi";
import { demoApi } from "./schedulesDemo";
import { drop, EMPTY_SCHEDULES, reduce, type SchedulesState, upsert, without } from "./schedulesState";
import type { NewSchedule, Schedule, SchedulePatch } from "./types";

let state: SchedulesState = EMPTY_SCHEDULES;
const listeners = new Set<() => void>();
// The API calls go to: the backend once it has answered, the demo while none has.
let api: SchedulesApi | null = null;
// The backend's API, from the moment its address is known (it may not answer yet).
let live: SchedulesApi | null = null;
let socket: Socket | null = null;
let started = false;
let address = "";
const names = new Map<string, string>();
const templates = new Map<string, string>();
const wanted = new Set<string>();

function set(next: SchedulesState) {
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}

/** Everything from the backend; the first answer also replaces the demo, if it was showing. */
async function loadAll(using: SchedulesApi) {
  try {
    const list = await using.list();
    if (live !== using) return;
    api = using;
    set({ ...state, link: "backend", failed: null, schedules: Object.fromEntries(list.map((r) => [r.id, r])) });
  } catch (error) {
    if (api === using) set({ ...state, failed: sayWhy(error) });
  }
}

async function loadAgent(using: SchedulesApi, agentId: string) {
  try {
    const list = await using.list(agentId);
    if (api !== using) return;
    let next = state;
    for (const r of list) next = upsert(next, r);
    set(next);
  } catch {
    // Shown by the next call that fails.
  }
}

function connect(info: BackendInfo) {
  if (`${info.url} ${info.token}` === address) return;
  address = `${info.url} ${info.token}`;
  socket?.close();
  const using = (live = schedulesApi(info));
  socket = openSocket(info, {
    onOpen: () => void loadAll(using),
    onEvent: (event) => {
      if (api === using) set(reduce(state, event as { type: string }));
    },
  });
}

function startDemo() {
  if (state.link !== "connecting") return;
  const using = (api = demoApi(
    (agentId) => names.get(agentId) ?? "The agent",
    (agentId) => templates.get(agentId),
  ));
  set({ ...state, link: "demo" });
  for (const agentId of wanted) void loadAgent(using, agentId);
}

async function call<T>(id: string, what: string, run: (using: SchedulesApi) => Promise<T>): Promise<T | null> {
  const using = api;
  if (!using) return null;
  set({ ...state, busy: { ...state.busy, [id]: what }, failed: null });
  try {
    return await run(using);
  } catch (error) {
    if (api === using) set({ ...state, failed: sayWhy(error) });
    return null;
  } finally {
    set({ ...state, busy: without(state.busy, id) });
  }
}

export const schedulesStore = {
  get: (): SchedulesState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Finds the backend and follows its events. Safe to call more than once. */
  start(): void {
    if (started) return;
    started = true;
    discoverBackend(connect);
    onBackendConfig(connect);
    // No backend has answered (a plain browser, or a dev page with none running): use the demo
    // until one does.
    setTimeout(startDemo, 2500);
  },
  /** Makes sure one agent's schedules are loaded. In the demo the first look seeds them: from the
   *  template the agent was hired from (`templateId`), else a couple of made-up ones. */
  watch(agentId: string, name: string, templateId?: string | null): void {
    names.set(agentId, name);
    if (templateId) templates.set(agentId, templateId);
    wanted.add(agentId);
    // After this render's other effects, so a template id passed by a parent arrives first.
    queueMicrotask(() => {
      if (api && state.link === "demo") void loadAgent(api, agentId);
    });
  },
  async add(agentId: string, body: NewSchedule): Promise<Schedule | null> {
    const made = await call(`new:${agentId}`, "save", (using) => using.create(agentId, body));
    if (made) set(upsert(state, made));
    return made;
  },
  async update(id: string, patch: SchedulePatch): Promise<Schedule | null> {
    // A switch flips at once; the answer (or an event) settles it.
    const before = state.schedules[id];
    if (before && patch.enabled !== undefined && Object.keys(patch).length === 1) set(upsert(state, { ...before, enabled: patch.enabled }));
    const changed = await call(id, "save", (using) => using.update(id, patch));
    if (changed) set(upsert(state, changed));
    else if (before && state.schedules[id]) set(upsert(state, before));
    return changed;
  },
  async remove(id: string): Promise<boolean> {
    const ok = await call(id, "delete", async (using) => {
      await using.remove(id);
      return true;
    });
    if (ok) set(drop(state, id));
    return !!ok;
  },
  async run(id: string): Promise<void> {
    const ran = await call(id, "run", (using) => using.run(id));
    if (ran) set(upsert(state, ran));
  },
  dismissFailure() {
    if (state.failed) set({ ...state, failed: null });
  },
};

export const useSchedules = (): SchedulesState => useSyncExternalStore(schedulesStore.subscribe, schedulesStore.get);
