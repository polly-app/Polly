// Which space page is open over the tablet, and whether it was opened from a space screen (then
// the page offers "Show on this screen"). The tablet itself opens with it.

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";
import type { ScreenContext } from "./screens/screenChoice";

export type ScreenRef = {
  /** `hq:L3-S1`. */
  key: string;
  /** "Floor 3, screen 1". */
  label: string;
  /** Who stands around it, for what Automatic shows. */
  ctx: ScreenContext;
};

type State = { spaceId: string | null; screen: ScreenRef | null };

let state: State = { spaceId: null, screen: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  if (next.spaceId === state.spaceId && next.screen?.key === state.screen?.key) return;
  state = next;
  listeners.forEach((l) => l());
};

export const spaceUi = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens an owner's space page (its id is the owner's: it may not exist yet). */
  open(spaceId: string, screen: ScreenRef | null = null) {
    if (!hubUi.get().open) hubUi.open();
    set({ spaceId, screen });
  },
  /** Opened from a screen that shows nothing yet: the page is the choice of what to show. */
  openScreen(screen: ScreenRef, spaceId: string | null) {
    if (!hubUi.get().open) hubUi.open();
    set({ spaceId, screen });
  },
  close() {
    set({ spaceId: null, screen: null });
  },
};

export const useSpaceUi = (): State => useSyncExternalStore(spaceUi.subscribe, spaceUi.get);
