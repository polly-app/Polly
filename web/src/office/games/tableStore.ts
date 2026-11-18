// The table on the presence socket: who stands at each end, the match there, and this player's
// own match ticket. Also "near an end" for the E prompt, set by TableSpot each frame.

import { useSyncExternalStore } from "react";
import { type MatchMsg, parseTableServerMessage, type TableInfo } from "../../shared/net";
import { extraHandlers, presence, sendExtra } from "../multiplayer/session";

export type TableState = TableInfo & {
  /** This player's match ticket while they play. */
  mine: Omit<MatchMsg, "t"> | null;
  /** The free end the player stands at (for the E prompt), or null. */
  near: 0 | 1 | null;
};

const EMPTY: TableState = { ends: [null, null], match: null, mine: null, near: null };
let state: TableState = EMPTY;
const listeners = new Set<() => void>();
const set = (patch: Partial<TableState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const tableStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export const useTable = (): TableState => useSyncExternalStore(tableStore.subscribe, tableStore.get);

/** The end this player holds, or null. */
export function myEnd(s: TableState = state): 0 | 1 | null {
  const me = presence.get().selfId;
  if (!me) return null;
  return s.ends[0] === me ? 0 : s.ends[1] === me ? 1 : null;
}

extraHandlers.add((raw) => {
  const m = parseTableServerMessage(raw);
  if (!m) return;
  if (m.t === "match") {
    set({ mine: { name: m.name, game: m.game, seat: m.seat, token: m.token } });
    return;
  }
  const mine = state.mine && m.match?.name === state.mine.name ? state.mine : null;
  set({ ends: m.ends, match: m.match, mine });
});

// Leaving the office forgets the table.
presence.subscribe(() => {
  const st = presence.get().status;
  if ((st === "idle" || st === "refused") && state !== EMPTY) state = { ...EMPTY }, listeners.forEach((l) => l());
});

export const takeEnd = (end: 0 | 1): boolean => sendExtra({ t: "table-take", end });
export const leaveEnd = (): boolean => sendExtra({ t: "table-leave" });
export const setNear = (near: 0 | 1 | null) => {
  if (near !== state.near) set({ near });
};
