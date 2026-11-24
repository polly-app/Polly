// The hall screens' own UI state (spec meeting-screens): the screen the F hint is for (set at 5 Hz
// by screenPrompt.ts), the open F menu and its highlighted row, and the open full view. Read with
// `useScreenUi`.

import { useSyncExternalStore } from "react";
import type { ScreenNumber } from "../../shared/net";

export type ScreenUiState = {
  /** The screen I walk up to or look at from my seat (the F hint), or null. */
  near: ScreenNumber | null;
  /** The F menu, open at this screen. */
  menu: ScreenNumber | null;
  /** The highlighted row in the menu. */
  row: number;
  /** The full view, open on this screen. */
  full: ScreenNumber | null;
};

export const SCREEN_UI_START: ScreenUiState = { near: null, menu: null, row: 0, full: null };

let state = SCREEN_UI_START;
const listeners = new Set<() => void>();

export const screenUi = {
  get: (): ScreenUiState => state,
  set(patch: Partial<ScreenUiState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof ScreenUiState)[]) if (!Object.is(state[k], patch[k])) changed = true;
    if (!changed) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  openMenu: (n: ScreenNumber) => screenUi.set({ menu: n, row: 0 }),
  closeMenu: () => screenUi.set({ menu: null, row: 0 }),
  openFull: (n: ScreenNumber) => screenUi.set({ full: n, menu: null, row: 0 }),
  closeFull: () => screenUi.set({ full: null }),
  reset() {
    state = SCREEN_UI_START;
    listeners.forEach((l) => l());
  },
};

export const useScreenUi = (): ScreenUiState => useSyncExternalStore(screenUi.subscribe, screenUi.get);
