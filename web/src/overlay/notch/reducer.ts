// The notch's state: one word at a time (Idle, Listening, Thinking, Speaking, Looking) plus the
// caption lines and one error line. Pure: events in, new state out. No timers here; the view
// folds an error line after a few seconds by sending `notch.fold`.
//
// Events come from three places:
//  - the app: `companion.ptt { action: "down" | "up" | "cancel" }`, `companion.looking { on }`
//  - the backend's Live socket: `companion.live.*` (see ../live/captions.ts)
//  - the page: `notch.fold` (the user closes the panel), `companion.level { level }` (voice bar)

import { emptyCaptions, reduceCaptions, type Captions, type LiveEvent } from "../live/captions";

export type Phase = "idle" | "listening" | "thinking" | "working" | "speaking" | "looking";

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
  /** Polly finished her reply: the answer stays under the notch for a moment, then folds. */
  after: boolean;
  /** Control + Fn is down (the backend's own "listening" never opens the voice bar). */
  held: boolean;
  /** Esc was pressed once: a second press within a moment stops everything (the app counts). */
  armed: boolean;
};

export type NotchEvent =
  | LiveEvent
  | { type: "companion.ptt"; action: "down" | "up" | "cancel" }
  | { type: "companion.looking"; on: boolean }
  | { type: "companion.level"; level: number }
  | { type: "companion.permission"; kind: string; granted: boolean }
  | { type: "companion.esc.armed" }
  | { type: "companion.esc.disarm" }
  | { type: "companion.stopAll" }
  | { type: "notch.fold" };

export const initialNotch: NotchState = {
  phase: "idle",
  resume: "idle",
  captions: emptyCaptions,
  folded: false,
  cancelled: false,
  level: 0,
  after: false,
  held: false,
  armed: false,
};

/** The word shown for a phase; empty when idle (the notch then looks like nothing). */
export const WORDS: Record<Phase, string> = {
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  working: "Working",
  speaking: "Speaking",
  looking: "Looking",
};

export function reduceNotch(s: NotchState, e: NotchEvent): NotchState {
  switch (e.type) {
    case "companion.ptt":
      if (e.action === "down") {
        return { ...initialNotch, phase: "listening", resume: "listening", held: true, captions: { ...emptyCaptions, open: true } };
      }
      if (e.action === "up") return s.phase === "listening" ? { ...s, phase: "thinking", resume: "thinking", level: 0, held: false } : s.held ? { ...s, held: false } : s;
      return { ...initialNotch, cancelled: true };
    case "companion.looking":
      if (e.on) return s.phase === "looking" ? s : { ...s, phase: "looking", resume: s.phase === "idle" ? "idle" : (s.phase as NotchState["resume"]) };
      return s.phase === "looking" ? { ...s, phase: s.resume } : s;
    case "companion.level":
      return { ...s, level: Math.min(1, Math.max(0, Number.isFinite(e.level) ? e.level : 0)) };
    case "companion.permission":
      if (e.granted) return s;
      return e.kind === "inputMonitoring"
        ? { ...s, captions: { ...s.captions, error: "Polly needs Input Monitoring to hear Control + Fn. Allow it in Privacy & Security." } }
        : s;
    case "companion.esc.armed":
      return barVisible(s) ? { ...s, armed: true } : s;
    case "companion.esc.disarm":
      return s.armed ? { ...s, armed: false } : s;
    case "companion.stopAll":
      // Esc twice: everything stops and the notch goes quiet. Late events of the stopped turn are
      // ignored until the next key-down.
      return { ...initialNotch, cancelled: true };
    case "notch.fold":
      // Idle with nothing to show stays as it is; after a reply the answer folds away; otherwise
      // only the body goes, the word stays.
      if (s.captions.error && s.phase === "idle") return { ...s, captions: emptyCaptions };
      if (s.phase === "idle" && s.after) return { ...s, after: false, folded: false };
      return { ...s, folded: true };
    case "companion.live.closed":
      return { ...s, phase: "idle", resume: "idle", captions: reduceCaptions(s.captions, e), folded: false, level: 0, after: false, held: false };
    case "companion.live.error":
      return { ...initialNotch, captions: reduceCaptions(s.captions, e) };
    case "companion.live.state": {
      if (s.cancelled) return s;
      // "listening" with no key down is the end of Polly's turn: she is done, not listening.
      const state = e.state === "listening" && !s.held ? "idle" : e.state;
      const captions = state === "idle" ? s.captions : reduceCaptions(s.captions, e);
      const after = state === "idle" ? s.captions.lines.length > 0 : false;
      return {
        ...s,
        captions,
        after,
        folded: state === "idle" ? false : s.folded,
        ...(s.phase === "looking" ? { resume: state } : { phase: state, resume: state }),
      };
    }
    case "companion.live.transcript":
      return s.cancelled ? s : { ...s, captions: reduceCaptions(s.captions, e) };
    case "companion.live.step":
      // A step while idle is the brain still working after the reply: show it again.
      if (s.cancelled) return s;
      return { ...s, captions: reduceCaptions(s.captions, e), ...(s.phase === "idle" ? { phase: "working" as const, resume: "working" as const, after: false, folded: false } : {}) };
    case "companion.live.interrupted":
      return s;
  }
}

/** Is there anything of Polly to see? False means idle: the page draws nothing. */
export const barVisible = (s: NotchState) => s.phase !== "idle" || s.captions.error !== "" || (s.after && s.captions.lines.length > 0);

/** Is the body (caption lines, the voice bar or the error line) showing under the bar? */
export const bodyOpen = (s: NotchState) =>
  s.armed || (!s.folded && ((s.phase === "listening" && s.held) || s.captions.lines.length > 0 || s.captions.error !== ""));
