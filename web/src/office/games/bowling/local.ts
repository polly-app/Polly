// What the bowling HUD and the lane share on this page (spec game-room-play, C2): where I chose to
// stand, and whether a roll or the pinsetter is still playing (no throw until the lane is ready).

import { useSyncExternalStore } from "react";

type State = { stand: number; busy: boolean };
let state: State = { stand: 0, busy: false };
const listeners = new Set<() => void>();

export const bowlingLocal = {
  get: (): State => state,
  set(patch: Partial<State>) {
    if (Object.entries(patch).every(([k, v]) => Object.is(state[k as keyof State], v))) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useBowlingLocal = (): State => useSyncExternalStore(bowlingLocal.subscribe, bowlingLocal.get);
