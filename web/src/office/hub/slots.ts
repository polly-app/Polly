// The tablet's empty slots. A later stage fills one by registering a component:
//
//   import { registerHubSlot } from "../hub/slots";
//   registerHubSlot("teams", TeamsTab);
//
// Until then the tab shows a "coming later" card.

import { type ComponentType, useSyncExternalStore } from "react";

export type HubSlot = "map" | "teams" | "meetings";

const slots = new Map<HubSlot, ComponentType>();
const listeners = new Set<() => void>();

/** Fills a slot. Returns the function that empties it again. */
export function registerHubSlot(slot: HubSlot, component: ComponentType): () => void {
  slots.set(slot, component);
  listeners.forEach((l) => l());
  return () => {
    if (slots.get(slot) === component) slots.delete(slot);
    listeners.forEach((l) => l());
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useHubSlot = (slot: HubSlot): ComponentType | undefined => useSyncExternalStore(subscribe, () => slots.get(slot));
