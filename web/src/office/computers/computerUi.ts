// Which agent's computer is open over the tablet, and what the keyboard does while it is.
//
// The tablet owns the window's key listener (`hub/Hub.tsx`). It asks `computerKeys.handle` first:
// while the user drives a computer and its screen has the focus, every key goes to the computer;
// otherwise Esc leaves the pane and Enter presses its one main button. No listener of its own.

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";

type State = { agentId: string | null };

let state: State = { agentId: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  if (next.agentId === state.agentId) return;
  state = next;
  listeners.forEach((l) => l());
};

/** The open pane's keys, registered while it is mounted. */
type PaneKeys = { enter(): void; escape(e: KeyboardEvent): void };
/** The live view's keys: returns true when it took the key for the computer. */
type LiveKeys = (e: KeyboardEvent) => boolean;
let pane: PaneKeys | null = null;
let live: LiveKeys | null = null;

export const computerUi = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens an agent's computer over its chat. */
  open(agentId: string, isChief: boolean) {
    hubUi.openChat(agentId, isChief);
    set({ agentId });
  },
  close() {
    set({ agentId: null });
  },
  setPaneKeys(keys: PaneKeys | null) {
    pane = keys;
  },
  setLiveKeys(keys: LiveKeys | null) {
    live = keys;
  },
};

export const computerKeys = {
  /** True when the key was the computer pane's: the tablet then leaves it alone. */
  handle(e: KeyboardEvent): boolean {
    if (state.agentId === null || !hubUi.get().open) return false;
    if (live?.(e)) return true;
    // The pane's own fields (address bar, typing box, notes) keep their keys: nothing else on
    // the tablet acts on them. Esc leaves the field.
    const field = e.target instanceof HTMLElement ? e.target.closest(".cmp-layer input, .cmp-layer textarea") : null;
    if (field && !field.classList.contains("cmp-keys")) {
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        (field as HTMLElement).blur();
      }
      return true;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const take = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (e.code === "Escape") {
      take();
      if (e.repeat) return true;
      if (pane) pane.escape(e);
      else computerUi.close();
      return true;
    }
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      // A focused button answers Enter itself.
      if (document.activeElement instanceof HTMLButtonElement && document.activeElement.closest(".cmp-layer")) return false;
      take();
      if (!e.repeat) pane?.enter();
      return true;
    }
    return false;
  },
};

export const useComputerUi = (): State => useSyncExternalStore(computerUi.subscribe, computerUi.get);
