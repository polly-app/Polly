// The title screen's phase. The office opens on a menu over a live, looping flythrough of the
// island; Enter starts the loading bar, and once everything is in, the camera flies down to the
// player as before.
//
//   menu      the title screen; the cinematic camera owns the view
//   loading   Enter was pressed: the bar fills while the last assets load and compile
//   entering  the menu fades out and the explore camera flies in
//   done      the office as usual
//
// While the intro runs, keys stay with it (a guard on the window, registered first: main.tsx
// imports this module before anything else).

import { useSyncExternalStore } from "react";

export type IntroPhase = "menu" | "loading" | "entering" | "done";

const skip = (): boolean => {
  if (typeof window === "undefined") return true;
  try {
    return new URLSearchParams(window.location.search).has("skipIntro");
  } catch {
    return false;
  }
};

let phase: IntroPhase = skip() ? "done" : "menu";
/**
 * The office's first-run setup on the title screen: "none" (nothing to set up), "needed" (Enter
 * opens it instead of starting) or "open" (keys go to its fields; Enter does not start).
 */
export type IntroSetup = "none" | "needed" | "open";
let setup: IntroSetup = "none";
/** The office setup opened again from Settings, over the office: keys go to it, not the world. */
let modal = false;
/** The open setup sheet's own keys (Enter goes on, Esc closes): the guard stops every key before
 *  the page's handlers, so it hands them over here. */
let sheetKeys: ((e: KeyboardEvent) => void) | null = null;
/** The scene's materials have been compiled for the GPU (IntroWarmup), so the fly-in won't hitch. */
let warm = false;
const listeners = new Set<() => void>();
const set = (next: IntroPhase) => {
  if (next === phase) return;
  phase = next;
  listeners.forEach((l) => l());
};

export const introStore = {
  get: (): IntroPhase => phase,
  warm: (): boolean => warm,
  setWarm() {
    if (warm) return;
    warm = true;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** True while the title screen's camera has the view (the explore camera keeps off it). */
  holdsCamera: (): boolean => phase === "menu" || phase === "loading",
  /** True until the office is handed over: the HUD, the tablet and the world's keys wait. */
  active: (): boolean => phase !== "done",
  setup: (): IntroSetup => setup,
  setSetup(next: IntroSetup) {
    if (next === setup) return;
    setup = next;
    listeners.forEach((l) => l());
  },
  /** Enter: from the menu to the loading bar, or to the setup first when the office needs it. */
  start() {
    if (phase !== "menu") return;
    if (setup === "needed") introStore.setSetup("open");
    else if (setup === "none") set("loading");
  },
  /** The setup is done (or put off): on to the loading bar. */
  setupDone() {
    setup = "none";
    if (phase === "menu") set("loading");
    else listeners.forEach((l) => l());
  },
  /** The setup sheet is open over the office (after the intro): the key guard holds the world's keys. */
  setModal(on: boolean) {
    modal = on;
  },
  /** The setup sheet takes its keys from the guard while it is open (null when it closes). */
  setSheetKeys(fn: ((e: KeyboardEvent) => void) | null) {
    sheetKeys = fn;
  },
  /** Everything is in: hand the camera to the explore flight. */
  enter() {
    if (phase === "loading") set("entering");
  },
  /** The menu has faded away. */
  finish() {
    if (phase !== "done") set("done");
  },
};

export const useIntro = (): IntroPhase => useSyncExternalStore(introStore.subscribe, introStore.get);
export const useIntroWarm = (): boolean => useSyncExternalStore(introStore.subscribe, introStore.warm);
export const useIntroSetup = (): IntroSetup => useSyncExternalStore(introStore.subscribe, introStore.setup);

const editable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");

// Key guard: nothing reaches the world, the tablet or the map while the intro is up. Enter and
// Space start from the menu. Command shortcuts go on to the app.
if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (e) => {
      if ((phase === "done" && !modal) || e.metaKey) return;
      e.stopImmediatePropagation();
      // The setup's fields and buttons take their keys as usual.
      if (setup === "open" || modal) {
        sheetKeys?.(e);
        return;
      }
      if (e.code === "Tab" || e.code === "Space" || e.code === "Enter" || e.code === "NumpadEnter") {
        if (!editable(e.target)) e.preventDefault();
      }
      if (e.repeat) return;
      if (phase === "menu" && (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space")) introStore.start();
    },
    true,
  );
  window.addEventListener("keyup", (e) => void ((phase !== "done" || modal) && !e.metaKey && e.stopImmediatePropagation()), true);
}
