// The space screen the player stands at (set by SpaceScreens.tsx on a 5 Hz timer, only on the floor
// the player is on), and F there: it opens the tablet on that screen's space with "Show on this
// screen", or on the choice of what to show when it shows nothing. The tablet owns the window's key
// listener (hub/Hub.tsx) and asks `spaceScreenKey` along with the others.

import { useSyncExternalStore } from "react";
import { hubUi } from "../../hub/hubUi";
import { type ScreenRef, spaceUi } from "../spaceUi";

export type NearScreen = ScreenRef & { spaceId: string | null; title: string };

let near: NearScreen | null = null;
const listeners = new Set<() => void>();

export const spaceScreenUi = {
  get: (): NearScreen | null => near,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Sets or clears where the player stands; `owner` keys clear only what they set. */
  setNear(next: NearScreen | null, owner?: string) {
    if (next === null && owner !== undefined && near?.key !== owner) return;
    if (next && near && next.key === near.key && next.spaceId === near.spaceId && next.title === near.title) return;
    if (next === near) return;
    near = next;
    listeners.forEach((l) => l());
  },
};

/** True when the key was the space screens' (F at a screen, with the tablet closed). */
export function spaceScreenKey(e: KeyboardEvent, editable: boolean): boolean {
  if (editable || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false;
  if (e.code !== "KeyF" || !near || hubUi.get().open) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  const { key, label, ctx, spaceId } = near;
  if (spaceId) spaceUi.openSpace(spaceId, { key, label, ctx });
  else spaceUi.openScreen({ key, label, ctx }, null);
  return true;
}

export const useNearSpaceScreen = (): NearScreen | null => useSyncExternalStore(spaceScreenUi.subscribe, spaceScreenUi.get);
