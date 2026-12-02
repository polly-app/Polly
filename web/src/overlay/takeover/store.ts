// When Polly has the Mac's hands (a computer-use run, a Fill going in), the screen says so: a
// glowing frame round the display and Polly's own cursor riding on the pointer. This store decides
// when that is, from the messages the page already gets, and tells the app (`companion.takeover`)
// so it streams the pointer (`companion.pointer`, page points) only while it is on.

import type { BridgeMessage } from "../../shared/bridge";

export type TakeoverState = { on: boolean; leaving: boolean; label: string; x: number; y: number; seen: boolean };

const HOLD_MS = 700;
const LEAVE_MS = 520;

export function createTakeoverStore(send: (m: BridgeMessage) => void) {
  let state: TakeoverState = { on: false, leaving: false, label: "", x: -100, y: -100, seen: false };
  let off: ReturnType<typeof setTimeout> | undefined;
  let gone: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: Partial<TakeoverState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  const start = (label: string) => {
    clearTimeout(off);
    clearTimeout(gone);
    if (!state.on || state.leaving) send({ type: "companion.takeover", on: true });
    set({ on: true, leaving: false, label: label || state.label });
  };
  const stop = (now = false) => {
    if (!state.on) return;
    clearTimeout(off);
    off = setTimeout(
      () => {
        set({ leaving: true });
        send({ type: "companion.takeover", on: false });
        gone = setTimeout(() => set({ on: false, leaving: false, seen: false }), LEAVE_MS);
      },
      now ? 0 : HOLD_MS,
    );
  };
  function handle(msg: BridgeMessage) {
    switch (msg.type) {
      case "companion.act":
        if (msg.state === "running") start(String(msg.text ?? ""));
        else if (msg.state === "done" || msg.state === "stopped") stop();
        break;
      case "companion.local.fill":
        if (msg.state === "filling") start(`Writing in ${String(msg.app ?? "the field")}`);
        else if (state.on && (msg.state === "done" || msg.state === "error" || msg.state === "closed")) stop();
        break;
      case "companion.pointer":
        if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) set({ x: Number(msg.x), y: Number(msg.y), seen: true });
        break;
      case "companion.stopAll":
        stop(true);
        break;
      case "companion.takeover.preview":
        // Dev and demo: show it without a run.
        if (msg.on === false) stop(true);
        else start(String(msg.label ?? "Polly is working"));
        break;
    }
  }
  return {
    get: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle,
    dispose() {
      clearTimeout(off);
      clearTimeout(gone);
      listeners.clear();
    },
  };
}
export type TakeoverStore = ReturnType<typeof createTakeoverStore>;
