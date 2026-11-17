// Explore / world camera mode, shared between the scene, the toggle button and the native app.
import { useSyncExternalStore } from "react";
import { send, subscribe as bridgeSubscribe, type BridgeMessage } from "../../shared/bridge";
import { isHq } from "../interior/building";
import { interiorSession } from "../interior/interiorStore";
import { exploreInput, releaseMouse } from "./input";

export type Mode = "explore" | "world";
export type Availability = "loading" | "ready" | "failed";

/** Accepts only well-formed `office.setMode` messages. */
export function parseSetMode(msg: BridgeMessage): Mode | null {
  if (msg.type !== "office.setMode") return null;
  return msg.mode === "explore" || msg.mode === "world" ? msg.mode : null;
}

type Deps = {
  send(msg: BridgeMessage): void;
  onChange?(mode: Mode): void;
  /**
   * True while a request for the world view must be ignored: the lift ride inside the HQ. Outside
   * a ride (and inside the HQ otherwise) the world view means the Dollhouse.
   */
  worldBlocked?(): boolean;
};

export function createModeStore(deps: Deps) {
  let mode: Mode = "explore";
  let availability: Availability = "loading";
  /** True while the camera flies between the two modes; the world-view orbit waits for it. */
  let flying = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const setMode = (next: Mode, bypassGate: boolean) => {
    if (next === mode) return;
    // The Ride_Gate: nothing changes, nothing is sent (`toggle` and `office.setMode` end up here).
    if (next === "world" && !bypassGate && deps.worldBlocked?.()) return;
    mode = next;
    deps.onChange?.(next);
    deps.send({ type: "office.mode", mode: next });
    emit();
  };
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
      setMode(next, false);
    },
    toggle() {
      if (availability === "failed") return;
      store.set(mode === "explore" ? "world" : "explore");
    },
    setAvailability(a: Availability) {
      availability = a;
      if (a === "failed") {
        // World view is the only mode left, so the Ride_Gate must not hold the player in a broken explore.
        setMode("world", true);
      }
      emit();
    },
  };
  return store;
}

export const modeStore = createModeStore({
  send,
  // The world view inside is the Dollhouse, which only the HQ has (its cut plane): in a
  // department's tower the request is ignored, as during a ride.
  worldBlocked: () => interiorSession.active && (interiorSession.ride || !isHq()),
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
