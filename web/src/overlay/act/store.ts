// What the page shows of a computer-use run (requirements 5.3, 5.7, 5.9, 5.10): the step it is on,
// a Stop control, the "I saw an instruction on the screen" line, what changed, and an Undo offer.
// The backend sends `{type: "companion.act", state, text, count}` (through the app); the app adds
// `undo: true` to `done` only when the front app has an Edit > Undo that is enabled.

import type { BridgeMessage } from "../../shared/bridge";

export type Run = {
  running: boolean;
  /** The step in progress, or the line to show. */
  text: string;
  count: number;
  /** Screen text that tried to give Polly an order. */
  notice: string;
  /** One line of what changed, after the run. */
  done: string;
  undo: boolean;
  stopped: boolean;
};

const IDLE: Run = { running: false, text: "", count: 0, notice: "", done: "", undo: false, stopped: false };
const SHOW_MS = 8000;
const SHOW_UNDO_MS = 20000;
const MAX_TEXT = 300;

const line = (v: unknown) => (typeof v === "string" ? v.slice(0, MAX_TEXT) : "");

export function createRunStore(setTimer: typeof setTimeout = setTimeout, clearTimer: typeof clearTimeout = clearTimeout) {
  let run: Run = IDLE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: Run) => {
    run = next;
    listeners.forEach((l) => l());
  };
  const later = (ms: number) => {
    if (timer) clearTimer(timer);
    timer = setTimer(() => set(IDLE), ms);
  };
  return {
    get: () => run,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle(msg: BridgeMessage): void {
      if (msg.type === "companion.actUndone") {
        set({ ...run, undo: false, done: "Undone." });
        later(SHOW_MS);
        return;
      }
      if (msg.type !== "companion.act") return;
      if (timer) clearTimer(timer);
      switch (msg.state) {
        case "running":
          set({ ...run, running: true, stopped: false, done: "", undo: false, text: line(msg.text), count: Number(msg.count) || run.count });
          break;
        case "notice":
          set({ ...run, notice: line(msg.text) });
          later(SHOW_UNDO_MS);
          break;
        case "stopped":
          set({ ...IDLE, stopped: true, text: line(msg.text) || "Polly stopped.", notice: run.notice });
          later(SHOW_MS);
          break;
        case "done":
          set({ ...IDLE, done: line(msg.text), undo: msg.undo === true, notice: run.notice });
          later(msg.undo === true ? SHOW_UNDO_MS : SHOW_MS);
          break;
      }
    },
    /** Stop was pressed (or Esc): shown at once, before the backend answers. */
    stopNow(): void {
      set({ ...IDLE, stopped: true, text: "Polly stopped." });
      later(SHOW_MS);
    },
    dispose(): void {
      if (timer) clearTimer(timer);
      listeners.clear();
      run = IDLE;
    },
  };
}

export type RunStore = ReturnType<typeof createRunStore>;
