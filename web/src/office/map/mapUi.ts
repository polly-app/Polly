// What the map feature is showing right now, outside its own tab: a teleport on its way, a short
// message, the prompt on arrival, and the dust bursts in the world. A small store like the others
// here; nothing in it runs unless something is on screen.

import { useSyncExternalStore } from "react";

export type Notice = { id: number; text: string };
/** The ask the player was just taken to, and where the player landed (world metres). */
export type ArrivalPrompt = { agentId: string; approvalId: string; level: number | null; x: number; z: number };
/** A puff of dust in the world (world coordinates, y at the feet). */
export type DustBurst = { id: number; x: number; y: number; z: number; kind: "leave" | "land" };

export type MapUi = {
  /** Where a teleport is going while it waits for the floor ("Floor 3"), else null. */
  going: string | null;
  notice: Notice | null;
  prompt: ArrivalPrompt | null;
  bursts: readonly DustBurst[];
  /** The agent the keyboard or the pointer is on in the Map tab. */
  focusId: string | null;
  /** True once the map has been used: the dust shader is compiled ahead of the first teleport. */
  warm: boolean;
};

/** How long a message stays, milliseconds. */
const NOTICE_MS = 4200;

let state: MapUi = { going: null, notice: null, prompt: null, bursts: [], focusId: null, warm: false };
const listeners = new Set<() => void>();
let counter = 0;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function set(patch: Partial<MapUi>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const mapUi = {
  get: (): MapUi => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  setGoing(going: string | null) {
    if (going !== state.going) set({ going });
  },
  /** Shows a short message in plain words; it leaves by itself. */
  say(text: string) {
    if (noticeTimer) clearTimeout(noticeTimer);
    const notice = { id: ++counter, text };
    set({ notice });
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (state.notice === notice) set({ notice: null });
    }, NOTICE_MS);
  },
  clearNotice() {
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = null;
    if (state.notice) set({ notice: null });
  },
  setPrompt(prompt: ArrivalPrompt | null) {
    if (prompt === state.prompt) return;
    if (prompt && state.prompt && prompt.approvalId === state.prompt.approvalId) return;
    set({ prompt });
  },
  /** Starts a dust burst; returns its id for `endBurst`. */
  burst(at: { x: number; y: number; z: number }, kind: DustBurst["kind"]): number {
    const id = ++counter;
    set({ bursts: [...state.bursts, { id, ...at, kind }] });
    return id;
  },
  /** A burst has finished playing: it unmounts. */
  endBurst(id: number) {
    if (state.bursts.some((b) => b.id === id)) set({ bursts: state.bursts.filter((b) => b.id !== id) });
  },
  /** The map is in use: get the effect ready. */
  warmUp() {
    if (!state.warm) set({ warm: true });
  },
  setFocus(focusId: string | null) {
    if (focusId !== state.focusId) set({ focusId });
  },
};

export const useMapUi = (): MapUi => useSyncExternalStore(mapUi.subscribe, mapUi.get);
