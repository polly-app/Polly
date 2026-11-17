// What the tablet knows about connected apps: which are linked, who may use what, and the app
// asks waiting in Needs you. Module state with listeners, like the other office stores.
//
// Nothing here runs while no apps view is on screen: a view calls `retain()` when it mounts,
// which loads the data and opens the event stream, and the returned function lets go again.

import { useEffect, useSyncExternalStore } from "react";
import { BackendError, type BackendInfo, discoverBackend } from "../agents/backend";
import { type AppsApi, createAppsApi } from "./appsApi";
import { type AppsData, EMPTY_APPS, readAppsEvent, reduce } from "./appsState";
import type { App, Grant, Level, OnceUse, Scope, Subject, TeamLite } from "./types";

export type AppsState = AppsData & {
  /** `offline`: no backend answers (a plain browser). `error`: it answered, but not with this. */
  status: "idle" | "loading" | "ready" | "offline" | "error";
  error: string;
  /** What is being changed right now: an app slug, a grant id, or "key". */
  busy: Record<string, true>;
  /** The last thing that went wrong with a change, in plain words. */
  notice: string;
  /** The grant removed last, so the Access screen can offer to put it back. */
  removed: Grant | null;
};

/** Events after which who-may-use-what has to be read again (a team or an agent went away). */
const RELOAD_GRANTS = new Set(["grant.changed", "agent.removed", "team.dismissed", "team.created"]);

let state: AppsState = { ...EMPTY_APPS, status: "idle", error: "", busy: {}, notice: "", removed: null };
const listeners = new Set<() => void>();
function set(patch: Partial<AppsState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let api: AppsApi | null = null;
let users = 0;
let stopEvents: (() => void) | null = null;
let discovering = false;
let offlineTimer: ReturnType<typeof setTimeout> | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

const sentence = (error: unknown, fallback: string): string => (error instanceof BackendError && error.message ? error.message : fallback);

let loading: Promise<void> | null = null;

/** Reads everything. Calls made while one is under way share it. */
function load(): Promise<void> {
  loading ??= readAll().finally(() => {
    loading = null;
  });
  return loading;
}

async function readAll(): Promise<void> {
  const from = api;
  if (!from) return;
  if (state.status !== "ready") set({ status: "loading", error: "" });
  try {
    const [settings, apps, grants, asks, teams] = await Promise.all([from.settings(), from.apps(), from.grants(), from.asks(), from.teams().catch(() => [] as TeamLite[])]);
    if (api !== from) return;
    set({ status: "ready", error: "", settings, apps, grants: grants.grants, once: grants.once, asks: Object.fromEntries(asks.map((a) => [a.id, a])), teams });
  } catch (error) {
    if (api !== from) return;
    // A backend that answers with an error is there; anything else means nothing answered.
    if (error instanceof BackendError) set({ status: "error", error: error.message || "The backend could not read the connected apps." });
    else set({ status: "offline", error: "" });
  }
}

async function reloadGrants(): Promise<void> {
  const from = api;
  if (!from) return;
  try {
    const [grants, teams] = await Promise.all([from.grants(), from.teams().catch(() => state.teams)]);
    if (api === from) set({ grants: grants.grants, once: grants.once, teams });
  } catch {
    // The next event or the next open reads them again.
  }
}

function listen() {
  if (!api || stopEvents || users === 0) return;
  void load();
  stopEvents = api.subscribe(
    (raw) => {
      const event = readAppsEvent(raw as { type: string });
      if (event) set(reduce(state, event));
      else if (RELOAD_GRANTS.has(raw.type)) void reloadGrants();
    },
    // Every (re)connection: read everything again, so nothing that happened in between is missed.
    () => void load(),
    () => undefined,
  );
}

function use(info: BackendInfo) {
  // `?backend=fake` asks for the built-in demo: there is nothing to talk to.
  if (!/^https?:\/\//.test(info.url)) return;
  if (offlineTimer) clearTimeout(offlineTimer);
  stopEvents?.();
  stopEvents = null;
  api = createAppsApi(info);
  if (users > 0) listen();
}

/** Runs one change, marks it busy meanwhile, and turns a failure into a sentence. */
async function change<T>(key: string, fallback: string, run: (api: AppsApi) => Promise<T>): Promise<T | null> {
  if (!api) {
    set({ notice: "Polly's backend is not running, so this could not be saved." });
    return null;
  }
  set({ busy: { ...state.busy, [key]: true }, notice: "" });
  try {
    return await run(api);
  } catch (error) {
    set({ notice: sentence(error, fallback) });
    return null;
  } finally {
    const { [key]: _done, ...busy } = state.busy;
    set({ busy });
  }
}

const putApp = (app: App | null) => app && set(reduce(state, { type: "app.state", app }));

export const appsStore = {
  get: (): AppsState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** A view is on screen: load, and follow events until the returned function is called. */
  retain(): () => void {
    users += 1;
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = null;
    if (!discovering) {
      discovering = true;
      discoverBackend(use);
      // No address at all (a plain browser with no backend): say so instead of loading forever.
      if (!api) offlineTimer = setTimeout(() => !api && set({ status: "offline" }), 2500);
    }
    if (api && !stopEvents) listen();
    return () => {
      users -= 1;
      if (users > 0) return;
      // Moving between two apps views lets go and takes hold again at once: keep the stream.
      closeTimer = setTimeout(() => {
        if (users > 0) return;
        stopEvents?.();
        stopEvents = null;
      }, 1000);
    };
  },
  retry: () => void load(),
  clearNotice: () => set({ notice: "" }),

  link: async (slug: string) => putApp(await change(slug, "The sign-in could not be started. Is Polly's backend running?", (a) => a.link(slug))),
  cancelLink: async (slug: string) => putApp(await change(slug, "That could not be cancelled.", (a) => a.cancelLink(slug))),
  async unlink(slug: string) {
    const app = await change(slug, "The app could not be disconnected.", (a) => a.unlink(slug));
    if (!app) return;
    putApp(app);
    // Its grants went with it.
    set({ grants: state.grants.filter((g) => g.app !== slug) });
  },
  /** Saves (or with "" forgets) the Composio key. Resolves true when it was saved. */
  async saveKey(apiKey: string): Promise<boolean> {
    const settings = await change("key", "The key could not be saved. Is Polly's backend running?", (a) => a.saveKey(apiKey));
    if (!settings) return false;
    set({ settings });
    void load();
    return true;
  },

  async addGrant(subject: Subject, app: string, level: Level, scope: Scope): Promise<void> {
    const grant = await change(`${subject.id}:${app}`, "That could not be saved.", (a) => a.addGrant(subject, app, level, scope));
    if (grant) set({ ...reduce(state, { type: "grant.added", grant }), removed: null });
  },
  /** Removes access at once: gone from the screen first, put back if the backend says no. */
  async removeGrant(grant: Grant): Promise<void> {
    set({ ...reduce(state, { type: "grant.removed", id: grant.id }), removed: grant });
    const done = await change(grant.id, "The access could not be removed. It is still there.", async (a) => {
      await a.removeGrant(grant.id);
      return true;
    });
    if (!done) set({ ...reduce(state, { type: "grant.added", grant }), removed: null });
  },
  /** Puts back the grant removed last. */
  async undoRemove(): Promise<void> {
    const grant = state.removed;
    if (!grant) return;
    set({ removed: null });
    await appsStore.addGrant(grant.subject, grant.app, grant.level, grant.scope);
  },
  forgetRemoved: () => state.removed && set({ removed: null }),
  async removeOnce(once: OnceUse): Promise<void> {
    set({ once: state.once.filter((o) => o.id !== once.id) });
    await change(once.id, "That could not be removed.", async (a) => {
      await a.removeGrant(once.id);
      return true;
    });
  },
};

/** The apps data, live for as long as the calling component is mounted. */
export function useApps(): AppsState {
  useEffect(() => appsStore.retain(), []);
  return useSyncExternalStore(appsStore.subscribe, appsStore.get);
}
