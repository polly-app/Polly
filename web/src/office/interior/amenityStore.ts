// The Amenity setting (is the Amenity floor listed in the tablet), as a tiny shared store in the
// style of characters/store.ts. Initial value: the stored "on" or "off", else on. Writes happen
// synchronously inside try/catch, so a blocked or full storage never breaks the setting.

import { useSyncExternalStore } from "react";
import { AMENITY_KEY, parseAmenity, serializeAmenity } from "./amenity";
import { browserStorage, type KeyValueStorage } from "./themeStore";

export type AmenityStoreDeps = { storage?: KeyValueStorage | null };

function readStored(storage: KeyValueStorage | null): unknown {
  try {
    return storage ? storage.getItem(AMENITY_KEY) : null;
  } catch {
    return null;
  }
}

export function createAmenityStore(deps: AmenityStoreDeps = {}) {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const listeners = new Set<() => void>();
  let value: boolean = parseAmenity(readStored(storage)) ?? true;

  return {
    get: (): boolean => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Saves the setting when it changes and notifies listeners. */
    set(on: boolean) {
      if (typeof on !== "boolean" || on === value) return;
      value = on;
      try {
        storage?.setItem(AMENITY_KEY, serializeAmenity(on));
      } catch {
        // Not persisted; the in-memory value still applies.
      }
      listeners.forEach((l) => l());
    },
  };
}

export const amenityStore = createAmenityStore();

export const useAmenity = (): boolean => useSyncExternalStore(amenityStore.subscribe, amenityStore.get);
