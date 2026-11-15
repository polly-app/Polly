// The device pixel ratio the Canvas renders at. The Canvas takes it as a fixed `dpr` prop
// (R3F re-applies its `dpr` prop whenever the Canvas re-renders, so a ratio set any other way would
// be reset). AdaptiveDpr is the only writer.
import { useSyncExternalStore } from "react";
import { maxDprFor } from "./dprController";

const initial = () => maxDprFor((globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1);

let dpr = initial();
const listeners = new Set<() => void>();

export const dprStore = {
  get: () => dpr,
  set(next: number) {
    if (next === dpr || !(next > 0)) return;
    dpr = next;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

/** The ratio for the Canvas `dpr` prop. */
export const useAdaptiveDpr = (): number => useSyncExternalStore(dprStore.subscribe, dprStore.get);
