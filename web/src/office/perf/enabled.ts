// Whether the performance overlay is on. Off by default in every build. Turned on by `?perf` in the
// URL (dev server, plain browser) or by the stored flag, which ⌃⌥⌘P toggles (the release app, where
// the page URL has no query string). Pure apart from the default arguments.

export const PERF_KEY = "polly.perf";

export type FlagStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

/** `localStorage`, or null where it is missing or throws (private mode, Node). */
export function safeStorage(): FlagStorage | null {
  try {
    const s = (globalThis as { localStorage?: FlagStorage }).localStorage;
    if (!s) return null;
    s.getItem(PERF_KEY);
    return s;
  } catch {
    return null;
  }
}

const currentSearch = (): string => (globalThis as { location?: { search?: string } }).location?.search ?? "";

/** Session-only state, used when there is no storage to remember the toggle in. */
let sessionFlag: boolean | null = null;
const listeners = new Set<() => void>();

function readStored(storage: FlagStorage | null): boolean {
  if (sessionFlag !== null) return sessionFlag;
  try {
    return storage?.getItem(PERF_KEY) === "1";
  } catch {
    return false;
  }
}

/** True when `?perf` is in the query string or the stored flag is set. */
export function perfEnabled(search: string = currentSearch(), storage: FlagStorage | null = safeStorage()): boolean {
  if (new URLSearchParams(search).has("perf")) return true;
  return readStored(storage);
}

/** Flips the stored flag (or the session flag without storage). Returns the new stored value. */
export function togglePerf(storage: FlagStorage | null = safeStorage()): boolean {
  const next = !readStored(storage);
  let stored = false;
  if (storage && sessionFlag === null) {
    try {
      if (next) storage.setItem(PERF_KEY, "1");
      else storage.removeItem(PERF_KEY);
      stored = true;
    } catch {
      stored = false;
    }
  }
  if (!stored) sessionFlag = next;
  listeners.forEach((l) => l());
  return next;
}

/** ⌃⌥⌘P, by physical key. */
export function isPerfChord(e: { code: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey?: boolean }): boolean {
  return e.code === "KeyP" && e.ctrlKey && e.altKey && e.metaKey && !e.shiftKey;
}

export function subscribePerf(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** For tests: forget the session flag. */
export function resetPerfSession(): void {
  sessionFlag = null;
}
