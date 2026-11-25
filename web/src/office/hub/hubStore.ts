// The tablet's live data: agents, approvals and chat, from the backend when one answers and from
// the built-in fake otherwise. Module state with listeners, like the other office stores.

import { useSyncExternalStore } from "react";
import { isNative, send } from "../../shared/bridge";
import { discoverBackend } from "../agents/backend";
import { type BackendConfig, configFromApp, configFromSearch, createBackendSource, onBackendConfig, reachable } from "./connection";
import type { HubEvent, HubSource } from "./contract";
import type { FileRef } from "../agents/types";
import { createFakeSource } from "./fake/fakeBackend";
import { applyEvent, applySnapshot, EMPTY_HUB, type HubData, setHistory } from "./hubState";

export type HubStatus = {
  /** `connecting` until the first snapshot. */
  source: "connecting" | "backend" | "fake";
  online: boolean;
};

type State = { data: HubData; status: HubStatus };

let state: State = { data: EMPTY_HUB, status: { source: "connecting", online: false } };
let source: HubSource | null = null;
let starting: Promise<void> | null = null;
const loaded = new Set<string>();
const listeners = new Set<() => void>();
// Readers of the raw event stream (memory views refresh on `memory.updated`).
const eventListeners = new Set<(e: HubEvent) => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

/** `make backend-dev`, tried by dev builds in a browser so the tablet finds a local backend by itself. */
const DEV_DEFAULT: BackendConfig = { url: "http://127.0.0.1:8765", token: "dev" };

/** Addresses worth trying: the page's query string, the app's answer, and (dev builds) `make backend-dev`. */
const candidates: BackendConfig[] = [];
function addCandidate(config: BackendConfig | null) {
  if (config && !candidates.some((c) => c.url === config.url && c.token === config.token)) candidates.unshift(config);
}

/** Switches the tablet to `next`, dropping what the previous source said. */
async function use(next: HubSource): Promise<void> {
  source?.stop();
  source = next;
  loaded.clear();
  set({ data: EMPTY_HUB });
  await next.start({
    event: (e) => {
      if (source !== next) return;
      set({ data: applyEvent(state.data, e) });
      eventListeners.forEach((l) => l(e));
    },
    snapshot: (s) => source === next && set({ data: applySnapshot(state.data, s), status: { source: next.kind, online: true } }),
    online: (online) => source === next && set({ status: { source: next.kind, online } }),
  });
}

/** Connects to the first candidate that answers. False when none does. */
async function tryBackend(): Promise<boolean> {
  for (const config of candidates) {
    if (!(await reachable(config))) continue;
    try {
      await use(createBackendSource(config));
      return true;
    } catch (error) {
      console.error("[hub] backend refused", error);
    }
  }
  return false;
}

/** While on the fake, keep looking: the app starts the backend a moment after the page. */
function keepLooking() {
  const timer = setInterval(async () => {
    if (source?.kind === "backend") return clearInterval(timer);
    // In the app, ask again: its backend may not have been up the first time.
    if (isNative()) send({ type: "office.backendRequest" });
    if (candidates.length && (await tryBackend())) clearInterval(timer);
  }, 3000);
}

export const hubStore = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Connects once; later calls return the same promise. */
  start(): Promise<void> {
    starting ??= (async () => {
      const search = typeof location === "undefined" ? "" : location.search;
      const forceFake = new URLSearchParams(search).get("backend") === "fake";
      if (!forceFake) {
        if (import.meta.env.DEV) addCandidate(DEV_DEFAULT);
        addCandidate(configFromSearch(search));
        // The app may answer now, or push the address later, once its backend is up.
        onBackendConfig((config) => {
          addCandidate(config);
          if (source?.kind !== "backend") void tryBackend();
        });
        // The same address the agent store uses (agents/backend.ts), so the three surfaces agree.
        discoverBackend((info) => {
          addCandidate(info);
          if (source?.kind !== "backend") void tryBackend();
        });
        addCandidate(await configFromApp());
        if (await tryBackend()) return;
      }
      await use(createFakeSource());
      if (!forceFake) keepLooking();
    })();
    return starting;
  },
  source: (): HubSource | null => source,
  /** Every event from the source, after the store applied it. Returns the unsubscribe. */
  onEvent(listener: (e: HubEvent) => void): () => void {
    eventListeners.add(listener);
    return () => void eventListeners.delete(listener);
  },
  /** A backend route through the current source (the fake answers the demo's). */
  request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!source) return Promise.reject(new Error("Not connected yet."));
    return source.request<T>(method, path, body);
  },
  /** A file the backend serves behind the token; rejects when the source has none. */
  file(path: string): Promise<Blob> {
    if (!source?.file) return Promise.reject(new Error("No backend."));
    return source.file(path);
  },
  /** Loads an agent's chat history once. */
  async loadHistory(agentId: string): Promise<void> {
    if (!source || loaded.has(agentId)) return;
    loaded.add(agentId);
    try {
      set({ data: setHistory(state.data, agentId, await source.history(agentId)) });
    } catch (error) {
      loaded.delete(agentId);
      console.error("[hub] history failed", error);
    }
  },
  send: (agentId: string, text: string, files?: string[]) => source?.send(agentId, text, files) ?? Promise.resolve(),
  /** Attaches a file in an agent's chat; null when the source cannot take files. */
  uploader(agentId: string): ((file: File) => Promise<FileRef>) | null {
    const s = source;
    return s?.upload ? (file) => s.upload!(agentId, file) : null;
  },
  cancel: (agentId: string) => source?.cancel(agentId) ?? Promise.resolve(),
  clear: (agentId: string) => source?.clear(agentId) ?? Promise.resolve(),
  resolve: (approvalId: string, decision: string, text?: string) => source?.resolve(approvalId, decision, text) ?? Promise.resolve(),
};

export const useHub = (): State => useSyncExternalStore(hubStore.subscribe, hubStore.get);
