// Whether the "call someone in" list is open (at the desk on the top floor).

import { useSyncExternalStore } from "react";

let state = { open: false };
const listeners = new Set<() => void>();
const set = (open: boolean) => {
  if (state.open === open) return;
  state = { open };
  listeners.forEach((l) => l());
};

export const callUi = {
  get: () => state,
  open: () => set(true),
  close: () => set(false),
  toggle: () => set(!state.open),
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useCallUi = () => useSyncExternalStore(callUi.subscribe, callUi.get);
