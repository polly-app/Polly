// What the darts HUD and the board share on this page (games/darts): how far I have drawn the dart
// back (0..1) while pressing, how the last throw felt (soft, clean, hard, shaky), and what the last
// dart scored (shown big for a moment when it lands).

import { useSyncExternalStore } from "react";

export type Feel = { text: string; tone: "good" | "off"; id: number } | null;
export type Landed = { label: string; points: number; bust: boolean; win: boolean; id: number } | null;

type State = { pull: number; feel: Feel; landed: Landed };
let state: State = { pull: 0, feel: null, landed: null };
const listeners = new Set<() => void>();

export const dartsLocal = {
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

export const useDartsLocal = (): State => useSyncExternalStore(dartsLocal.subscribe, dartsLocal.get);

/** Words for a throw's power and wobble (the shared landing: soft drops, hard flies high). */
export function feelOf(power: number, wobble: number): { text: string; tone: "good" | "off" } {
  const p = power < 0.45 ? "Too soft, it dropped" : power < 0.55 ? "A little soft" : power <= 0.72 ? "Clean throw" : power <= 0.85 ? "A little hard" : "Too hard, it flew high";
  const shaky = wobble > 0.45 ? ", and shaky" : wobble > 0.25 ? ", a bit sideways" : "";
  const good = power >= 0.55 && power <= 0.72 && wobble <= 0.25;
  return { text: p + shaky, tone: good ? "good" : "off" };
}
