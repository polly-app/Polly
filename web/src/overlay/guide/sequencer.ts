// The sequencer: which step shows, and how many of its shapes, while the voice says the line.
//
// The model speaks each step's `say` line itself and the page cannot hear it, so the time a line
// takes is estimated from its words (`stepDuration`). shortcut: an estimate, not the audio clock;
// upgrade by having the Live socket report each phrase's end if a Mac check shows drift.
// In `show` mode a step ends when its line should have ended. In `walk` mode it waits, with no
// timer that advances it, until `advance()` (the user's click on the target, or "next" in voice).
// Esc, an app switch and the idle timer call `clear()`. Timers exist only while a guide is shown.

import type { Guide } from "./guards";

export const SECONDS_PER_WORD = 0.4;
export const MIN_STEP_MS = 1500;
export const MAX_STEP_MS = 12000;
export const GAP_MS = 300;
export const END_HOLD_MS = 3000;
export const IDLE_MS = 60_000;
/** Shapes of one step appear spread over this share of the line. */
export const REVEAL_SHARE = 0.7;

export type ClearReason = "esc" | "app" | "idle" | "end" | "replaced" | "off";

export type SeqState = {
  guide: Guide | null;
  step: number;
  /** How many of the step's shapes show. */
  shown: number;
  /** Walk mode: the step's line is done and the user's click is awaited. */
  waiting: boolean;
};

export const emptySeq: SeqState = { guide: null, step: 0, shown: 0, waiting: false };

export function stepDuration(say: string): number {
  const words = say.split(/\s+/).filter(Boolean).length;
  return Math.min(MAX_STEP_MS, Math.max(MIN_STEP_MS, Math.round(words * SECONDS_PER_WORD * 1000)));
}

/** The thin progress bar's share (0 to 1), or null for a one-step guide. */
export function progress(s: SeqState): number | null {
  const n = s.guide?.steps.length ?? 0;
  return n > 1 ? (s.step + 1) / n : null;
}

export function createSequencer(onChange: (s: SeqState) => void, onClear: (reason: ClearReason) => void) {
  let state = emptySeq;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let idle: ReturnType<typeof setTimeout> | undefined;

  const set = (next: SeqState) => {
    state = next;
    onChange(state);
  };
  const stopTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  const later = (ms: number, fn: () => void) => void timers.push(setTimeout(fn, ms));
  const touch = () => {
    if (idle) clearTimeout(idle);
    // A walkthrough step has no idle end here: the brain waiting on it decides when to look again.
    idle = state.guide && !state.guide.stepId ? setTimeout(() => clear("idle"), IDLE_MS) : undefined;
  };

  function begin(i: number) {
    stopTimers();
    const guide = state.guide!;
    const step = guide.steps[i];
    const n = step.shapes.length;
    const d = stepDuration(step.say);
    set({ guide, step: i, shown: n ? 1 : 0, waiting: false });
    touch();
    for (let k = 1; k < n; k++) later(Math.round((k * d * REVEAL_SHARE) / n), () => set({ ...state, shown: k + 1 }));
    later(d + GAP_MS, () => end(i));
  }

  function end(i: number) {
    const guide = state.guide;
    if (!guide) return;
    // A walkthrough step stays until the brain waiting on it moves on (the user does it, says so,
    // or stops), whatever its mode: "type this, then say done" must not vanish after its line.
    if (guide.stepId) {
      stopTimers();
      set({ ...state, shown: guide.steps[i].shapes.length, waiting: true });
      return;
    }
    // Walk mode waits for the user on every step, the last too (it ends when they do it).
    if (i >= guide.steps.length - 1 && guide.mode === "show") {
      stopTimers();
      later(END_HOLD_MS, () => clear("end"));
    } else if (guide.mode === "show") begin(i + 1);
    else {
      set({ ...state, shown: guide.steps[i].shapes.length, waiting: true });
      touch();
    }
  }

  function clear(reason: ClearReason) {
    const had = state.guide !== null;
    stopTimers();
    if (idle) clearTimeout(idle);
    idle = undefined;
    state = emptySeq;
    if (had) {
      onChange(state);
      onClear(reason);
    }
  }

  return {
    get: () => state,
    /** A new guide replaces the last at once. */
    start(guide: Guide) {
      if (state.guide) stopTimers();
      state = { guide, step: 0, shown: 0, waiting: false };
      begin(0);
    },
    /** The user did the step, or said "next": go on (the last step ends the guide). */
    advance() {
      if (!state.guide) return;
      if (state.step >= state.guide.steps.length - 1) clear("end");
      else begin(state.step + 1);
    },
    /** Any sign the user is still there keeps the idle timer from clearing the guide. */
    touch,
    clear,
  };
}
