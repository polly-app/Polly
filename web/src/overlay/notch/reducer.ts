// The notch's state: one word at a time (Idle, Listening, Thinking, Speaking, Looking) plus the
// caption lines and one error line. Pure: events in, new state out. No timers here; the view
// folds an error line after a few seconds by sending `notch.fold`.
//
// Events come from three places:
//  - the app: `companion.ptt { action: "down" | "up" | "cancel" }`, `companion.looking { on }`
//  - the backend's Live socket: `companion.live.*` (see ../live/captions.ts)
//  - the page: `notch.fold` (the user closes the panel), `companion.level { level }` (voice bar)

import { emptyCaptions, reduceCaptions, type Captions, type LiveEvent } from "../live/captions";

export type Phase = "idle" | "listening" | "thinking" | "speaking" | "looking";

export type NotchState = {
  phase: Phase;
  /** The phase to go back to when Looking ends. */
  resume: Exclude<Phase, "looking">;
  captions: Captions;
  /** The user folded the panel body; the word stays while the turn goes on. */
  folded: boolean;
  /** After Esc, late events of the cancelled turn are ignored until the next key-down. */
  cancelled: boolean;
  level: number;
};

export type NotchEvent =
  | LiveEvent
  | { type: "companion.ptt"; action: "down" | "up" | "cancel" }
  | { type: "companion.looking"; on: boolean }
  | { type: "companion.level"; level: number }
  | { type: "notch.fold" };

export const initialNotch: NotchState = {
  phase: "idle",
  resume: "idle",
  captions: emptyCaptions,
  folded: false,
  cancelled: false,
  level: 0,
};

/** The word shown for a phase; empty when idle (the notch then looks like nothing). */
export const WORDS: Record<Phase, string> = {
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  looking: "Looking",
};

export function reduceNotch(s: NotchState, e: NotchEvent): NotchState {
  switch (e.type) {
    case "companion.ptt":
      if (e.action === "down") {
        return { ...initialNotch, phase: "listening", resume: "listening", captions: { ...emptyCaptions, open: true } };
      }
      if (e.action === "up") return s.phase === "listening" ? { ...s, phase: "thinking", resume: "thinking", level: 0 } : s;
      return { ...initialNotch, cancelled: true };
    case "companion.looking":
      if (e.on) return s.phase === "looking" ? s : { ...s, phase: "looking", resume: s.phase === "idle" ? "idle" : (s.phase as NotchState["resume"]) };
      return s.phase === "looking" ? { ...s, phase: s.resume } : s;
    case "companion.level":
      return { ...s, level: Math.min(1, Math.max(0, Number.isFinite(e.level) ? e.level : 0)) };
    case "notch.fold":
      // Idle with nothing to show stays as it is; otherwise only the body goes, the word stays.
      return s.captions.error && s.phase === "idle" ? { ...s, captions: emptyCaptions } : { ...s, folded: true };
    case "companion.live.closed":
      return { ...s, phase: "idle", resume: "idle", captions: reduceCaptions(s.captions, e), folded: false, level: 0 };
    case "companion.live.error":
      return { ...initialNotch, captions: reduceCaptions(s.captions, e) };
    case "companion.live.state":
      if (s.cancelled) return s;
      return {
        ...s,
        captions: reduceCaptions(s.captions, e),
        ...(s.phase === "looking" ? { resume: e.state } : { phase: e.state, resume: e.state }),
      };
    case "companion.live.transcript":
    case "companion.live.step":
      return s.cancelled ? s : { ...s, captions: reduceCaptions(s.captions, e) };
    case "companion.live.interrupted":
      return s;
  }
}

/** Is there anything of Polly to see? False means idle: the page draws nothing. */
export const barVisible = (s: NotchState) => s.phase !== "idle" || s.captions.error !== "";

/** Is the body (caption lines, the voice bar or the error line) showing under the bar? */
export const bodyOpen = (s: NotchState) =>
  !s.folded && (s.phase === "listening" || s.captions.lines.length > 0 || s.captions.error !== "");
