// The agents dashboard's state: whether the player stands at the CEO office's wall screen (`near`,
// set by WallScreen.tsx on a timer) and whether the dashboard is open full screen over the 3D. The
// tablet owns the window's key listener (hub/Hub.tsx) and asks `officeKey` along with the others:
//
//   F     at the wall, with the tablet closed: open the dashboard full screen
//   Esc   close it (F too)
//
// While it is open every key is its own; text boxes still get theirs.

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";

type State = { near: boolean; open: boolean };

let state: State = { near: false, open: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  const next = { ...state, ...patch };
  if (next.near === state.near && next.open === state.open) return;
  state = next;
  listeners.forEach((l) => l());
};

export const officeUi = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  setNear(near: boolean) {
    set({ near });
  },
  open() {
    if (hubUi.get().open) hubUi.close();
    set({ open: true });
  },
  close() {
    set({ open: false });
  },
};

const take = (e: KeyboardEvent) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

/** True when the key was the dashboard's. */
export function officeKey(e: KeyboardEvent, editable: boolean): boolean {
  if (state.open) {
    if (!e.repeat && (e.code === "Escape" || (e.code === "KeyF" && !editable && !e.metaKey && !e.ctrlKey && !e.altKey))) {
      take(e);
      officeUi.close();
      return true;
    }
    // In a text box the key must reach it; anything else stops here, so the world never hears it.
    if (!editable) take(e);
    return true;
  }
  if (editable || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.code === "KeyF" && state.near && !hubUi.get().open && !e.repeat) {
    take(e);
    officeUi.open();
    return true;
  }
  return false;
}

export const useOfficeUi = (): State => useSyncExternalStore(officeUi.subscribe, officeUi.get);
