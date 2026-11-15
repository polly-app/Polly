// Keyboard and mouse input for explore mode. Keys are tracked by physical position (KeyboardEvent.code).
import { useSyncExternalStore } from "react";
import { isNative, send, subscribe } from "../../shared/bridge";
import { filterDelta, initialMouse, noteWarp, smooth } from "./mouseFilter";
import type { MoveInput } from "./movement";

const FORWARD = ["KeyW", "ArrowUp"];
const BACK = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const RUN = ["ShiftLeft", "ShiftRight"];
const JUMP = ["Space"];
const EXPLORE_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...RUN, ...JUMP]);

/** Logical keys the HUD shows. */
export type HudKey = "forward" | "back" | "left" | "right" | "run" | "jump";
const HUD_KEYS: Record<HudKey, string[]> = { forward: FORWARD, back: BACK, left: LEFT, right: RIGHT, run: RUN, jump: JUMP };

export class InputTracker {
  private held = new Set<string>();
  private jumpQueued = false;
  private listeners = new Set<() => void>();
  private version = 0;
  enabled = true;
  /** Set while the benchmark drives the player: keys are ignored and nothing is held. */
  suspended = false;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  keyDown(code: string) {
    if (!this.enabled || this.suspended || !EXPLORE_KEYS.has(code) || this.held.has(code)) return;
    if (JUMP.includes(code)) this.jumpQueued = true;
    this.held.add(code);
    this.emit();
  }
  keyUp(code: string) {
    if (this.held.delete(code)) this.emit();
  }
  /** Window lost focus: forget everything so nothing is stuck down. */
  reset() {
    this.jumpQueued = false;
    if (this.held.size === 0) return;
    this.held.clear();
    this.emit();
  }
  isHeld(key: HudKey): boolean {
    return HUD_KEYS[key].some((c) => this.held.has(c));
  }
  private any(codes: string[]) {
    return codes.some((c) => this.held.has(c));
  }
  /** Reads (and consumes) the jump press, so a press in the air is never queued for landing. */
  takeJump(): boolean {
    const j = this.jumpQueued;
    this.jumpQueued = false;
    return j;
  }
  snapshot(): MoveInput {
    if (!this.enabled || this.suspended) return { forward: 0, right: 0, run: false, jump: false };
    return {
      forward: (this.any(FORWARD) ? 1 : 0) - (this.any(BACK) ? 1 : 0),
      right: (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0),
      run: this.any(RUN),
      jump: false,
    };
  }
}

export const exploreInput = new InputTracker();

/** Re-renders when held keys change. */
export function useHeldKeys(): InputTracker {
  useSyncExternalStore(exploreInput.subscribe, exploreInput.getVersion);
  return exploreInput;
}

function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

type ModeLike = { get(): "explore" | "world"; toggle(): void };

/** Extra shortcuts the HUD handles (H for the controls card). */
const hudShortcuts = new Map<string, () => void>();
export function onShortcut(code: string, fn: () => void): () => void {
  hudShortcuts.set(code, fn);
  return () => void hudShortcuts.delete(code);
}

/** Wires window key events to the tracker. Returns a function that removes them. */
export function attachWindowKeys(win: Window, tracker: InputTracker, mode: ModeLike): () => void {
  const down = (e: KeyboardEvent) => {
    if (isEditable(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "KeyC" || e.code === "KeyV") {
      if (!e.repeat) mode.toggle();
      e.preventDefault();
      return;
    }
    const shortcut = hudShortcuts.get(e.code);
    if (shortcut) {
      if (!e.repeat) shortcut();
      return;
    }
    if (mode.get() !== "explore" || !EXPLORE_KEYS.has(e.code)) return;
    e.preventDefault();
    tracker.keyDown(e.code);
  };
  const up = (e: KeyboardEvent) => tracker.keyUp(e.code);
  const blur = () => tracker.reset();
  const vis = () => {
    if (document.hidden) tracker.reset();
  };
  win.addEventListener("keydown", down);
  win.addEventListener("keyup", up);
  win.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", vis);
  return () => {
    win.removeEventListener("keydown", down);
    win.removeEventListener("keyup", up);
    win.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", vis);
  };
}

// ---------------------------------------------------------------------------------------------
// Mouse look, like a game: no dragging. Moving the mouse over the world turns the camera.
//
// The camera reads the pointer's own movement deltas. While looking, the cursor is hidden over
// the world (CSS), and in the Mac app it is quietly moved back to the middle whenever it drifts
// toward an edge, so you can keep turning. Esc frees the mouse; a click on the world takes it again.
// In a plain browser a click also asks for pointer lock, which does the same job.

/** `looking`: mouse movement turns the camera right now. `armed`: hovering the world starts looking. */
export type LookState = { looking: boolean; armed: boolean; native: boolean };

let look: LookState = { looking: false, armed: true, native: isNative() };
const lookListeners = new Set<() => void>();
function setLook(patch: Partial<LookState>) {
  const next = { ...look, ...patch };
  if (next.looking === look.looking && next.armed === look.armed) return;
  look = next;
  lookListeners.forEach((l) => l());
}
export const lookStore = {
  get: () => look,
  subscribe(l: () => void) {
    lookListeners.add(l);
    return () => void lookListeners.delete(l);
  },
};
export const useLook = () => useSyncExternalStore(lookStore.subscribe, lookStore.get);

/** Lets hovering the world start mouse look (entering explore mode). */
export function armMouseLook() {
  setLook({ armed: true });
}

/** Stops mouse look and shows the cursor (leaving explore mode, Esc). */
export function releaseMouse(disarm = false) {
  setLook({ looking: false, ...(disarm ? { armed: false } : {}) });
  if (document.pointerLockElement) document.exitPointerLock();
}

/** Recentre once the cursor is this far (fraction of the view) from the middle. */
const EDGE = 0.18;
/** Ask again if the app has not answered a recentre request within this long (ms). */
const RECENTER_TIMEOUT_MS = 250;

/**
 * Mouse look motion waiting to be applied. Pointer events add to it (minus any cursor warp they
 * carry, see `mouseFilter.ts`); the camera takes it once per frame through light smoothing.
 * Nothing is dropped: every pixel the hand moves turns the camera by the same amount.
 */
export const lookMotion = {
  state: initialMouse(),
  /** Motion that arrived since the last frame. */
  dx: 0,
  dy: 0,
  /** The smoothed motion to apply this frame, pixels. Call once per frame. */
  take(dt: number): [number, number] {
    const r = smooth(this.state, this.dx, this.dy, dt);
    this.state = r.state;
    this.dx = 0;
    this.dy = 0;
    return [r.outDx, r.outDy];
  },
  /** Forget pending motion (look stopped). */
  clear() {
    this.state = { ...this.state, smoothX: 0, smoothY: 0 };
    this.dx = 0;
    this.dy = 0;
  },
};

/**
 * Pointer events on the canvas while `active()` is true: `onLook(dx, dy)` for mouse look. The
 * follow camera keeps a fixed distance, so the wheel does nothing here. Returns a cleanup function.
 */
export function attachMouseLook(el: HTMLElement, active: () => boolean, onLook: (dx: number, dy: number) => void): () => void {
  /** When the last recentre request went out (ms), while the app has not answered it. */
  let recentringSince = -Infinity;
  const root = document.documentElement;
  const now = () => performance.now() / 1000;

  // The app answers each recentre with the offset it moved the cursor by (CSS pixels), so the
  // jump can be taken out of the pointer event that carries it.
  const offWarp = subscribe((msg) => {
    if (msg.type !== "office.recenterMouse") return;
    recentringSince = -Infinity;
    const w = msg.warp as { dx?: unknown; dy?: unknown } | undefined;
    const wx = typeof w?.dx === "number" ? w.dx : 0;
    const wy = typeof w?.dy === "number" ? w.dy : 0;
    const r = noteWarp(lookMotion.state, wx, wy, now());
    lookMotion.state = r.state;
    if ((r.correctX !== 0 || r.correctY !== 0) && active()) onLook(r.correctX, r.correctY);
  });

  // While looking: no cursor anywhere in the view, and the HUD ignores the mouse (so the hidden
  // cursor can't hover or click it, and movement over it still turns the camera).
  const setCursor = () => {
    const on = look.looking && active();
    root.classList.toggle("is-mouse-looking", on);
    el.style.cursor = on ? "none" : "";
  };
  const offLook = lookStore.subscribe(setCursor);

  const move = (e: PointerEvent) => {
    // Over the HUD while not looking: leave it to the HUD.
    if (!look.looking && e.target !== el) return;
    if (!active()) {
      if (look.looking) setLook({ looking: false });
      setCursor();
      return;
    }
    if (!look.armed) return;
    if (!look.looking) setLook({ looking: true });
    setCursor();

    const f = filterDelta(lookMotion.state, { dx: e.movementX, dy: e.movementY }, now());
    lookMotion.state = f.state;
    onLook(f.userDx, f.userDy);

    // Keep the hidden cursor near the middle so it never runs out of room (the app moves it).
    // One request at a time: the next waits for the app's answer (or a timeout).
    if (look.native && performance.now() - recentringSince > RECENTER_TIMEOUT_MS) {
      const r = el.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width - 0.5;
      const fy = (e.clientY - r.top) / r.height - 0.5;
      if (Math.abs(fx) > EDGE || Math.abs(fy) > EDGE) {
        recentringSince = performance.now();
        send({ type: "office.recenterMouse", x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }
    }
  };
  const leave = () => {
    // Out of the 3D view (to the tab bar, another window): the cursor is just a cursor again.
    if (look.looking) setLook({ looking: false });
    setCursor();
  };
  const down = (e: PointerEvent) => {
    if (!active() || e.button !== 0) return;
    setLook({ armed: true, looking: true });
    setCursor();
    if (!look.native && el.requestPointerLock && document.pointerLockElement !== el) {
      try {
        const result = el.requestPointerLock() as unknown;
        if (result instanceof Promise) result.catch(() => undefined);
      } catch {
        // Hover look still works without it.
      }
    }
  };
  const key = (e: KeyboardEvent) => {
    if (e.code !== "Escape" || !active()) return;
    // Claim Esc in explore mode: unhandled, macOS passes it on and the window leaves full screen.
    e.preventDefault();
    if (look.looking) releaseMouse(true);
  };
  const lockChange = () => {
    // Browser: Esc ends pointer lock before we see the key.
    if (!document.pointerLockElement && look.looking && !look.native) releaseMouse(true);
  };
  const blur = () => releaseMouse(false);
  const wheel = (e: WheelEvent) => {
    if (active()) e.preventDefault();
  };
  const context = (e: Event) => {
    if (active()) e.preventDefault();
  };

  window.addEventListener("pointermove", move);
  root.addEventListener("pointerleave", leave);
  el.addEventListener("pointerdown", down);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("contextmenu", context);
  window.addEventListener("keydown", key);
  window.addEventListener("blur", blur);
  document.addEventListener("pointerlockchange", lockChange);
  return () => {
    offLook();
    offWarp();
    el.style.cursor = "";
    root.classList.remove("is-mouse-looking");
    window.removeEventListener("pointermove", move);
    root.removeEventListener("pointerleave", leave);
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("contextmenu", context);
    window.removeEventListener("keydown", key);
    window.removeEventListener("blur", blur);
    document.removeEventListener("pointerlockchange", lockChange);
  };
}
