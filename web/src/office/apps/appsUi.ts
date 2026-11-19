// What shows over the Settings tab: the Access screen, and the side panel of one connection
// (an app's slug, or a service: "voice", "computers", "signins").

import { useSyncExternalStore } from "react";

let access = false;
let panel: string | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const appsUi = {
  accessOpen: (): boolean => access,
  openAccess: () => {
    if (access) return;
    access = true;
    changed();
  },
  closeAccess: () => {
    if (!access) return;
    access = false;
    changed();
  },
  panel: (): string | null => panel,
  openPanel: (id: string) => {
    if (panel === id) return;
    panel = id;
    changed();
  },
  closePanel: () => {
    if (panel === null) return;
    panel = null;
    changed();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useAccessOpen = (): boolean => useSyncExternalStore(appsUi.subscribe, appsUi.accessOpen);
export const useOpenPanel = (): string | null => useSyncExternalStore(appsUi.subscribe, appsUi.panel);
