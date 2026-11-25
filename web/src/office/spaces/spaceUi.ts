// Which space page is open over the tablet, and whether it was opened from a space screen (then
// the page offers "Show on this screen"). The tablet itself opens with it.

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";
import type { ScreenContext } from "./screens/screenChoice";
import { spacesStore } from "./spacesStore";

export type ScreenRef = {
  /** `hq:L3-S1`. */
  key: string;
  /** "Floor 3, screen 1". */
  label: string;
  /** Who stands around it, for what Automatic shows. */
  ctx: ScreenContext;
};

/** `spaceId`: the space open, when one was named. `ownerId`: whose space it is, or whose main
 *  space to show when no space was named (it may not exist yet, or not be loaded yet: the page
 *  follows it). */
type State = { spaceId: string | null; ownerId: string | null; screen: ScreenRef | null };

let state: State = { spaceId: null, ownerId: null, screen: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  if (next.spaceId === state.spaceId && next.ownerId === state.ownerId && next.screen?.key === state.screen?.key) return;
  state = next;
  listeners.forEach((l) => l());
};

export const spaceUi = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens an owner's main space (an agent's, a team's or a department's): the page shows the
   *  owner's empty state while it has none. */
  open(ownerId: string, screen: ScreenRef | null = null) {
    if (!hubUi.get().open) hubUi.open();
    set({ spaceId: null, ownerId, screen });
  },
  /** Opens one space by its id. */
  openSpace(spaceId: string, screen: ScreenRef | null = null) {
    if (!hubUi.get().open) hubUi.open();
    set({ spaceId, ownerId: spacesStore.get().spaces[spaceId]?.ownerId ?? null, screen });
  },
  /** Opened from a screen that shows nothing yet: the page is the choice of what to show. */
  openScreen(screen: ScreenRef, spaceId: string | null) {
    if (!hubUi.get().open) hubUi.open();
    set({ spaceId, ownerId: spaceId ? (spacesStore.get().spaces[spaceId]?.ownerId ?? null) : null, screen });
  },
  close() {
    set({ spaceId: null, ownerId: null, screen: null });
  },
};

export const useSpaceUi = (): State => useSyncExternalStore(spaceUi.subscribe, spaceUi.get);
