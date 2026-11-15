// Whether the player is inside the HQ, on which level, and at which layout seed.
//
// Two views of the same state: `interiorStore` for React (subscribe, `useInterior`) and the
// mutable `interiorSession` for per-frame code, which reads it without allocating. The seed is
// not persisted: every session starts at the default.

import { useSyncExternalStore } from "react";
import { HQ_SEED_DEFAULT } from "./dimensions";
import { clampSeed } from "./seed";

export type CameraTarget = "outdoor" | "interior" | "ride";

export type InteriorState = {
  active: boolean;
  /** 0 is the lobby; office floors are 1 and up. Meaningful while active. */
  level: number;
  seed: number;
};

/** What the per-frame code reads. Mutated only by the store's actions. */
export const interiorSession = {
  active: false,
  level: 0,
  seed: HQ_SEED_DEFAULT,
  cameraTarget: "outdoor" as CameraTarget,
};

let state: InteriorState = { active: false, level: 0, seed: HQ_SEED_DEFAULT };
const listeners = new Set<() => void>();

function commit(next: InteriorState) {
  if (next.active === state.active && next.level === state.level && next.seed === state.seed) return;
  state = next;
  interiorSession.active = next.active;
  interiorSession.level = next.level;
  interiorSession.seed = next.seed;
  listeners.forEach((l) => l());
}

export const interiorStore = {
  get: (): InteriorState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** The player walked in: lobby, level 0. */
  enter() {
    commit({ ...state, active: true, level: 0 });
  },
  /** The player walked out, or the interior failed. */
  exit() {
    commit({ ...state, active: false, level: 0 });
  },
  setLevel(level: number) {
    commit({ ...state, level });
  },
  setSeed(seed: number) {
    commit({ ...state, seed: clampSeed(seed) });
  },
  /** Which camera settings the explore camera is blending toward. */
  setCameraTarget(target: CameraTarget) {
    interiorSession.cameraTarget = target;
  },
};

export const useInterior = () => useSyncExternalStore(interiorStore.subscribe, interiorStore.get);
