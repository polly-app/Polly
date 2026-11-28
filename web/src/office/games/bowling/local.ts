// What the bowling HUD and the lane share on this page (games/bowling): where I chose to stand,
// whether a delivery, roll or the pinsetter is still playing (no throw until the lane is ready),
// the swipe being drawn (the lane's aim guide follows it), the game as it stood before the ball now
// rolling (so the HUD does not give the result away early), and the last ball's result.

import { useSyncExternalStore } from "react";
import type { BowlingView } from "../../../shared/net";

export type Preview = { aim: number; curve: number; speed: number } | null;
export type Result = { down: number; standing: number; callout: string | null; id: number } | null;

type State = {
  stand: number;
  busy: boolean;
  preview: Preview;
  /** The game before the rolling ball, shown until it settles. */
  held: BowlingView | null;
  result: Result;
};
let state: State = { stand: 0, busy: false, preview: null, held: null, result: null };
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
