// Whether the staff panel is open. The HUD's dock opens it; the agents layer draws it.

import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();
const set = (next: boolean) => {
  if (next === open) return;
  open = next;
  listeners.forEach((l) => l());
};

export const staffUi = {
  get: (): boolean => open,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  open: () => set(true),
  close: () => set(false),
  toggle: () => set(!open),
};

export const useStaffOpen = (): boolean => useSyncExternalStore(staffUi.subscribe, staffUi.get);
