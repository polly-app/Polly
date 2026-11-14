// Explore / world camera mode, shared between the scene, the toggle button and the native app.
import { useSyncExternalStore } from "react";
import { send, subscribe as bridgeSubscribe, type BridgeMessage } from "../../shared/bridge";
import { exploreInput, releaseMouse } from "./input";

export type Mode = "explore" | "world";
export type Availability = "loading" | "ready" | "failed";

/** Accepts only well-formed `office.setMode` messages. */
export function parseSetMode(msg: BridgeMessage): Mode | null {
  if (msg.type !== "office.setMode") return null;
  return msg.mode === "explore" || msg.mode === "world" ? msg.mode : null;
}

type Deps = { send(msg: BridgeMessage): void; onChange?(mode: Mode): void };

export function createModeStore(deps: Deps) {
  let mode: Mode = "explore";
  let availability: Availability = "loading";
  /** True while the camera flies between the two modes; the world-view orbit waits for it. */
  let flying = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const store = {
    get: () => mode,
    availability: () => availability,
    flying: () => flying,
    setFlying(next: boolean) {
      if (next === flying) return;
      flying = next;
      emit();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(next: Mode) {
      if (next === mode) return;
      mode = next;
      deps.onChange?.(next);
      deps.send({ type: "office.mode", mode: next });
      emit();
    },
    toggle() {
      if (availability === "failed") return;
      store.set(mode === "explore" ? "world" : "explore");
    },
    setAvailability(a: Availability) {
      availability = a;
      if (a === "failed") store.set("world");
      emit();
    },
  };
  return store;
}

export const modeStore = createModeStore({
  send,
  onChange(mode) {
    exploreInput.enabled = mode === "explore";
    exploreInput.reset();
    if (mode !== "explore") releaseMouse();
  },
});

export const useMode = () => useSyncExternalStore(modeStore.subscribe, modeStore.get);
export const useAvailability = () => useSyncExternalStore(modeStore.subscribe, modeStore.availability);
export const useFlying = () => useSyncExternalStore(modeStore.subscribe, modeStore.flying);

/** Listens for `office.setMode` from the native app, then says the page is ready for it. */
export function wireBridge(store = modeStore): () => void {
  const off = bridgeSubscribe((msg) => {
    const m = parseSetMode(msg);
    if (m) store.set(m);
  });
  send({ type: "office.ready" });
  return off;
}
