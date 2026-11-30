// The meeting as this person sees it: the room's view (`meeting` broadcasts), the host's waiting
// asks, whether I waved the invite off, whether I asked to join, and what my body and view are
// doing at the table. Written by meetingApi.ts (room messages) and the director; read with
// `useMeeting`.

import { useSyncExternalStore } from "react";
import type { MeetingView } from "../../shared/net";
import { registerDevArea } from "../dev/areas";

/** The seated view: the table (0) or one of the four screens. */
export type SeatLook = 0 | 1 | 2 | 3 | 4;

/** My body at the table: walking there, sitting down, seated, getting up. */
export type SeatPhase = "off" | "walk" | "sit" | "seated" | "rise";

export type MeetingAsk = { id: string; name: string; at: number };

export type MeetingState = {
  view: MeetingView | null;
  /** Host only: people who asked to come in, oldest first. */
  asks: MeetingAsk[];
  /** The meeting whose invite card I waved off ("Not now"). */
  hiddenFor: string | null;
  /** When I asked to join (waiting for the host), or null. */
  askedAt: number | null;
  /** On my way: riding or teleporting to the floor, then walking to my seat. */
  joining: boolean;
  /** The seat my body is at (or walking to), and what it is doing. */
  seat: number | null;
  phase: SeatPhase;
  look: SeatLook;
  /** I stand at a hall doorway, not invited: the "Meeting in progress" prompt shows. */
  atGate: boolean;
  /** A short line for the HUD ("All 11 seats are taken"), or null. */
  notice: string | null;
};

export const MEETING_START: MeetingState = { view: null, asks: [], hiddenFor: null, askedAt: null, joining: false, seat: null, phase: "off", look: 0, atGate: false, notice: null };

let state = MEETING_START;
const listeners = new Set<() => void>();

export const meetingStore = {
  get: (): MeetingState => state,
  set(patch: Partial<MeetingState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof MeetingState)[]) if (!Object.is(state[k], patch[k])) changed = true;
    if (!changed) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** For tests and leaving the office: back to nothing. */
  reset() {
    state = MEETING_START;
    listeners.forEach((l) => l());
  },
};

export const useMeeting = (): MeetingState => useSyncExternalStore(meetingStore.subscribe, meetingStore.get);

/**
 * A new view from the room. A meeting that ended (or a new one) drops what belonged to the old
 * one: the asks, the waved-off card, my ask. Asks from people since let in (or gone) drop too.
 */
export function applyView(s: MeetingState, view: MeetingView | null): MeetingState {
  const same = !!view && view.id === s.view?.id;
  const invited = new Set(view?.invited ?? []);
  return {
    ...s,
    view,
    asks: same ? s.asks.filter((a) => !invited.has(a.id)) : [],
    hiddenFor: same ? s.hiddenFor : null,
    askedAt: same ? s.askedAt : null,
    look: view ? s.look : 0,
  };
}

/** The host hears someone asking; a repeat ask replaces the old one. */
export function applyAsk(s: MeetingState, ask: MeetingAsk): MeetingState {
  if (s.view?.invited.includes(ask.id)) return s;
  return { ...s, asks: [...s.asks.filter((a) => a.id !== ask.id), ask] };
}

// The dev hook's `meeting` area (spec dev-mcp).
registerDevArea("meeting", () => {
  const s = meetingStore.get();
  const v = s.view;
  return {
    meeting: v ? { id: v.id, title: v.title, hostId: v.hostId, invited: v.invited, present: v.present, agent: v.agent !== null, twoShares: v.twoShares } : null,
    seat: s.seat,
    phase: s.phase,
    look: s.look,
    joining: s.joining,
    askedAt: s.askedAt,
    asks: s.asks.map((a) => a.name),
    atGate: s.atGate,
    notice: s.notice,
  };
});
