// The seasonal-decor setting as a tiny shared store (module state, listeners,
// useSyncExternalStore), like amenityStore.ts. The `?season=` URL value applies for the visit and
// is never written back; only `set` persists.

import { useSyncExternalStore } from "react";
import { browserStorage, type KeyValueStorage } from "../storage";
import { initialSetting, resolveSeason, SEASON_KEY, type Season, type SeasonSetting, parseSeasonSetting } from "./season";

export function createSeasonStore(deps: { storage?: KeyValueStorage | null; search?: string; now?: () => Date } = {}) {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const now = deps.now ?? (() => new Date());
  let stored: unknown = null;
  try {
    stored = storage?.getItem(SEASON_KEY) ?? null;
  } catch {
    stored = null;
  }
  const search = deps.search ?? (typeof location === "undefined" ? "" : location.search);
  let setting: SeasonSetting = initialSetting(search, stored).setting;
  let season: Season | null = resolveSeason(setting, now());
  const listeners = new Set<() => void>();

  return {
    getSetting: (): SeasonSetting => setting,
    get: (): Season | null => season,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(next: SeasonSetting) {
      if (parseSeasonSetting(next) === null) return;
      try {
        storage?.setItem(SEASON_KEY, next);
      } catch {
        // Not persisted; the in-memory value still applies.
      }
      if (next === setting) return;
      setting = next;
      season = resolveSeason(setting, now());
      listeners.forEach((l) => l());
    },
  };
}

export const seasonStore = createSeasonStore();

export const useSeason = (): Season | null => useSyncExternalStore(seasonStore.subscribe, seasonStore.get);
export const useSeasonSetting = (): SeasonSetting => useSyncExternalStore(seasonStore.subscribe, seasonStore.getSetting);
