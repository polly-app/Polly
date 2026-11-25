// Spaces in the page: what the office knows about every space and what each space screen was set
// to show (loaded from `/spaces` and `/space-screens` through the tablet's source, so the demo
// answers too), each page loaded when something shows it and again when its version moves on, and
// what the user saves in a page sent back a moment later. Events keep it current.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { hubStore } from "../hub/hubStore";
import type { HubEvent } from "../hub/contract";
import { spacesOf } from "./byOwner";
import type { ScreenChoices, SpaceMeta, SpaceState } from "./types";
import { readScreens, readSpace, readSpaceMeta } from "./wire";

/** A page as loaded: its version, its HTML and the state saved with it then. */
export type SpaceDoc = { version: number; html: string; state: SpaceState };

type State = {
  status: "idle" | "loading" | "ready" | "failed";
  spaces: Readonly<Record<string, SpaceMeta>>;
  screens: ScreenChoices;
  docs: Readonly<Record<string, SpaceDoc>>;
};

let state: State = { status: "idle", spaces: {}, screens: {}, docs: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let started = false;
let source: string | null = null;
const loading = new Map<string, number>();
const saves = new Map<string, { timer: ReturnType<typeof setTimeout>; state: SpaceState }>();
/** How long a page waits before what the user changed is sent. */
const SAVE_MS = 400;

async function loadAll(): Promise<void> {
  set({ status: state.status === "ready" ? "ready" : "loading" });
  try {
    const [list, screens] = await Promise.all([
      hubStore.request<unknown[]>("GET", "/spaces"),
      hubStore.request<{ screens?: unknown }>("GET", "/space-screens"),
    ]);
    const spaces: Record<string, SpaceMeta> = {};
    for (const raw of Array.isArray(list) ? list : []) {
      const m = readSpaceMeta(raw);
      if (m) spaces[m.id] = m;
    }
    // Pages loaded before stay only if they are still current.
    const docs = Object.fromEntries(Object.entries(state.docs).filter(([id, d]) => spaces[id]?.version === d.version));
    set({ status: "ready", spaces, screens: readScreens(screens?.screens), docs });
  } catch (error) {
    console.warn("[spaces] could not load", error);
    set({ status: "failed" });
  }
}

async function loadDoc(id: string): Promise<void> {
  const want = state.spaces[id]?.version ?? 0;
  if (!want || state.docs[id]?.version === want || loading.get(id) === want) return;
  loading.set(id, want);
  try {
    const space = readSpace(await hubStore.request<unknown>("GET", `/spaces/${encodeURIComponent(id)}`));
    if (space) set({ docs: { ...state.docs, [id]: { version: space.version, html: space.html, state: space.state } }, spaces: { ...state.spaces, [id]: { ...space } } });
  } catch (error) {
    console.warn("[spaces] could not load a space", id, error);
  } finally {
    if (loading.get(id) === want) loading.delete(id);
  }
}

/** What the user saved in a page changed (in another window, or this one's save coming back): a
 * loaded page takes it when it differs, so a wall screen showing it follows. A save still waiting
 * to go out is newer, so it wins. */
async function refreshState(id: string): Promise<void> {
  if (!state.docs[id] || saves.has(id)) return;
  try {
    const space = readSpace(await hubStore.request<unknown>("GET", `/spaces/${encodeURIComponent(id)}`));
    const doc = state.docs[id];
    if (!space || !doc || saves.has(id) || space.version !== doc.version) return;
    if (JSON.stringify(space.state) === JSON.stringify(doc.state)) return;
    set({ docs: { ...state.docs, [id]: { ...doc, state: space.state } } });
  } catch (error) {
    console.warn("[spaces] could not load what was saved in a space", id, error);
  }
}

function onEvent(e: HubEvent): void {
  if (e.type === "space.state") {
    void refreshState(e.id);
  } else if (e.type === "space.updated") {
    set({ spaces: { ...state.spaces, [e.space.id]: e.space } });
    // Anything showing it gets the new page.
    if (state.docs[e.space.id]) void loadDoc(e.space.id);
  } else if (e.type === "space.removed") {
    const spaces = { ...state.spaces };
    const docs = { ...state.docs };
    delete spaces[e.id];
    delete docs[e.id];
    set({ spaces, docs });
  } else if (e.type === "space.screens") {
    set({ screens: e.screens });
  }
}

/** Sends a change of a space's title or main mark, and takes what the backend answers. The
 *  events that follow (the old main one losing its mark) keep the rest current; it is also done
 *  here so the page does not show two main spaces in between. */
async function patch(id: string, body: { title?: string; main?: true }): Promise<SpaceMeta> {
  const meta = readSpaceMeta(await hubStore.request<unknown>("PATCH", `/spaces/${encodeURIComponent(id)}`, body));
  if (!meta) throw new Error("The space could not be changed.");
  const spaces: Record<string, SpaceMeta> = { ...state.spaces, [meta.id]: { ...state.spaces[meta.id], ...meta } };
  if (meta.main) for (const s of Object.values(spaces)) if (s.ownerId === meta.ownerId && s.id !== meta.id && s.main) spaces[s.id] = { ...s, main: false };
  set({ spaces });
  return meta;
}

export const spacesStore = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Loads once the tablet's source is up, and again whenever it switches (demo to backend). */
  start(): void {
    if (started) return;
    started = true;
    void hubStore.start();
    hubStore.onEvent(onEvent);
    const follow = () => {
      const now = hubStore.get().status.source;
      if (now === "connecting" || now === source) return;
      source = now;
      void loadAll();
    };
    hubStore.subscribe(follow);
    follow();
  },
  loadDoc,
  /** Keeps what the user saved in a page, and sends it a moment after the last change. */
  saveState(id: string, next: SpaceState): void {
    const doc = state.docs[id];
    if (doc) set({ docs: { ...state.docs, [id]: { ...doc, state: next } } });
    const old = saves.get(id);
    if (old) clearTimeout(old.timer);
    const timer = setTimeout(() => {
      saves.delete(id);
      hubStore.request("PUT", `/spaces/${encodeURIComponent(id)}/state`, { state: next }).catch((error) => console.warn("[spaces] could not save", error));
    }, SAVE_MS);
    saves.set(id, { timer, state: next });
  },
  /** Sets what a screen shows: a space id, "" for nothing, or null for automatic. */
  async choose(key: string, spaceId: string | null): Promise<void> {
    const before = state.screens;
    const screens = { ...before };
    if (spaceId === null) delete screens[key];
    else screens[key] = spaceId;
    set({ screens });
    try {
      const out = await hubStore.request<{ screens?: unknown }>("PUT", `/space-screens/${encodeURIComponent(key)}`, { spaceId });
      set({ screens: readScreens(out?.screens) });
    } catch (error) {
      set({ screens: before });
      throw error;
    }
  },
  /** Renames a space (PATCH /spaces/{id}). Rejects with the backend's words when refused. */
  async rename(id: string, title: string): Promise<SpaceMeta> {
    return patch(id, { title });
  },
  /** Makes a space its owner's main one; the one that was main is not any more. */
  async makeMain(id: string): Promise<SpaceMeta> {
    return patch(id, { main: true });
  },
  /** Removes a space for good, with its versions and what was saved in it. When it was the main
   *  one, the owner's most recently updated other space becomes main (the backend says so). */
  async remove(id: string): Promise<void> {
    await hubStore.request("DELETE", `/spaces/${encodeURIComponent(id)}`);
    onEvent({ type: "space.removed", id });
  },
  /** Tests: back to nothing loaded. */
  reset(): void {
    state = { status: "idle", spaces: {}, screens: {}, docs: {} };
    started = false;
    source = null;
    loading.clear();
  },
};

export const useSpaces = (): State => {
  useEffect(() => spacesStore.start(), []);
  return useSyncExternalStore(spacesStore.subscribe, spacesStore.get);
};

/** An owner's spaces (an agent's, a team's or a department's): the main one first, then the most
 *  recently updated. */
export function useOwnerSpaces(ownerId: string | null): SpaceMeta[] {
  const { spaces } = useSpaces();
  return useMemo(() => (ownerId ? spacesOf(spaces, ownerId) : []), [spaces, ownerId]);
}

/** One space's page, loaded while something shows it (null until it has loaded, or with no space). */
export function useSpaceDoc(id: string | null): SpaceDoc | null {
  const s = useSpaces();
  const version = id ? s.spaces[id]?.version : undefined;
  useEffect(() => {
    if (id && version) void spacesStore.loadDoc(id);
  }, [id, version]);
  return id ? (s.docs[id] ?? null) : null;
}
