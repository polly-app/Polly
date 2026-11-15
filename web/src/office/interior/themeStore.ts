// The interior theme, as a tiny shared store (module state, listeners, useSyncExternalStore), in
// the style of characters/store.ts. The initial value is the `?theme=` URL parameter, else the
// stored value, else the default. The URL value is never written back: only `set` persists.
//
// `createThemeStore` takes the storage and the query string as arguments so tests can pass fakes.

import { useSyncExternalStore } from "react";
import { applyTheme } from "./palette";
import { parseTheme, resolveTheme, THEME_KEY, type Theme } from "./themes";

/** The part of `Storage` the stores use. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

export type ThemeStoreDeps = {
  storage?: KeyValueStorage | null;
  search?: string;
  /** Called with the new theme before listeners run. Defaults to making the live Palette follow it. */
  apply?: (theme: Theme) => void;
};

/** The browser's localStorage, or null when it is missing or blocked. */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readStored(storage: KeyValueStorage | null): unknown {
  try {
    return storage ? storage.getItem(THEME_KEY) : null;
  } catch {
    return null;
  }
}

export function createThemeStore(deps: ThemeStoreDeps = {}) {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const search = deps.search ?? (typeof location === "undefined" ? "" : location.search);
  const apply = deps.apply ?? applyTheme;
  const listeners = new Set<() => void>();

  let value: Theme = resolveTheme(search, readStored(storage));
  apply(value);
  /** Hooks awaited before a new theme is committed (to build and warm its materials off-screen). */
  const before = new Set<(theme: Theme) => Promise<void> | void>();
  /** The latest theme asked for, so an older pending switch never overrides a newer one. */
  let requested: Theme = value;

  const commit = (theme: Theme) => {
    if (theme === value) return;
    value = theme;
    apply(theme);
    listeners.forEach((l) => l());
  };

  return {
    get: (): Theme => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /**
     * Saves the theme on every call and notifies listeners only when it changed. With no
     * `beforeThemeSwitch` hooks it commits at once; otherwise it awaits them first (a hook that
     * fails does not stop the switch). Resolves once committed.
     */
    set(theme: Theme): Promise<void> {
      if (parseTheme(theme) === null) return Promise.resolve();
      try {
        storage?.setItem(THEME_KEY, theme);
      } catch {
        // Not persisted; the in-memory value still applies.
      }
      requested = theme;
      if (theme === value || before.size === 0) {
        commit(theme);
        return Promise.resolve();
      }
      const hooks = [...before].map((h) => Promise.resolve().then(() => h(theme)).catch((e) => console.error("[interior] beforeThemeSwitch hook failed", e)));
      return Promise.all(hooks).then(() => {
        if (requested === theme) commit(theme);
      });
    },
    /** Registers a hook awaited before each theme switch commits. Returns the unregister. */
    beforeThemeSwitch(hook: (theme: Theme) => Promise<void> | void): () => void {
      before.add(hook);
      return () => void before.delete(hook);
    },
  };
}

export const themeStore = createThemeStore();

export const useTheme = (): Theme => useSyncExternalStore(themeStore.subscribe, themeStore.get);
