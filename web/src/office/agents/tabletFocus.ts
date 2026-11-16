// Which agent's chat screen is open, and how it got there. Opening from a desk tablet zooms the
// camera into the tablet first ("in"), then shows the flat chat ("open"); closing reverses it
// ("out"). Opening from a list, or with reduced motion, skips the camera: the chat cross-fades.
//
// A tiny store in the style of the others here. Pure apart from timers and `matchMedia`.

import { useSyncExternalStore } from "react";

/** Length of the camera move, in milliseconds. */
export const ZOOM_MS = 700;

export type FocusPhase = "closed" | "in" | "open" | "out";
export type TabletFocus = {
  agentId: string | null;
  phase: FocusPhase;
  /** True when the camera moves for this opening. */
  zoom: boolean;
  /** `performance.now()` when the current phase began. */
  since: number;
};

const CLOSED: TabletFocus = { agentId: null, phase: "closed", zoom: false, since: 0 };

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function createTabletFocus(deps: { now(): number; reducedMotion(): boolean } = { now: () => performance.now(), reducedMotion: prefersReducedMotion }) {
  let state: TabletFocus = CLOSED;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: TabletFocus) => {
    state = next;
    listeners.forEach((l) => l());
  };
  const after = (ms: number, fn: () => void) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };

  return {
    get: (): TabletFocus => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /**
     * Opens an agent's chat. `fromTablet`: the user clicked the desk tablet, so the camera zooms
     * into it first (unless the system asks for reduced motion).
     */
    open(agentId: string, opts: { fromTablet?: boolean } = {}) {
      if (timer) clearTimeout(timer);
      const zoom = Boolean(opts.fromTablet) && !deps.reducedMotion();
      // Switching agents while a chat is open never moves the camera again.
      if (state.phase === "open") {
        set({ ...state, agentId });
        return;
      }
      set({ agentId, phase: zoom ? "in" : "open", zoom, since: deps.now() });
      if (zoom) after(ZOOM_MS, () => set({ ...state, phase: "open", since: deps.now() }));
    },
    close() {
      if (state.phase === "closed" || state.phase === "out") return;
      if (!state.zoom) {
        if (timer) clearTimeout(timer);
        set(CLOSED);
        return;
      }
      set({ ...state, phase: "out", since: deps.now() });
      after(ZOOM_MS, () => set(CLOSED));
    },
  };
}

export const tabletFocus = createTabletFocus();
export const useTabletFocus = (): TabletFocus => useSyncExternalStore(tabletFocus.subscribe, tabletFocus.get);
