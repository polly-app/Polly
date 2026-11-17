// Whether the Access screen is showing over the Settings tab.

import { useSyncExternalStore } from "react";

let access = false;
const listeners = new Set<() => void>();
const set = (next: boolean) => {
  if (next === access) return;
  access = next;
  listeners.forEach((l) => l());
};

export const appsUi = {
  accessOpen: (): boolean => access,
  openAccess: () => set(true),
  closeAccess: () => set(false),
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useAccessOpen = (): boolean => useSyncExternalStore(appsUi.subscribe, appsUi.accessOpen);
