// The lesson window's state. Messages come from the backend over the Live socket
// (`companion.explain.*`, through bus.ts): `start` opens the window with a title while the brain
// builds, `show` brings the lesson, `speak` starts the steps as Polly says them, `close` closes.
// The drawing runs in a sandboxed frame (Lesson.tsx); its report goes back to the backend through
// the link the Live feature sets, so the brain sees how its drawing came out.
//
// Narration: the window drives it, one step at a time. It asks Polly to say a step's line
// (`narrate`), shows that step while she says it, and goes on to the next only when her voice for
// it has finished playing (`companion.live.narrated`, then the audio drains). Back, Next and the
// dots jump there and she says that step; turning, zooming or sliding in the drawing never touches
// her voice. The speaker button mutes her (`hush`) and unmuting picks up at the step on screen.
// When a step never comes back (no voice session, a lost reply), a timer moves on instead.
// Esc closes everything.

import { parseLesson, stepMs, words, type Lesson } from "./lesson";

export type LessonStatus = "building" | "drawing" | "ready" | "failed";

export type ExplainView = {
  open: boolean;
  title: string;
  id: string;
  lesson: Lesson | null;
  status: LessonStatus;
  /** A calm line under the drawing (a new lesson being drawn, a failed drawing). */
  note: string;
  step: number;
  maxStep: number;
  /** Polly is saying the steps and they follow her. */
  playing: boolean;
  /** The speaker is on: steps are narrated (the user's choice, kept between lessons). */
  voice: boolean;
  full: boolean;
  at: { x: number; y: number };
  size: { w: number; h: number } | null;
  version: number;
};

/** What the window says back over the Live socket: the frame's report, Polly saying a step, the
 *  speaker going off, and whether her voice is still playing here. */
export type LessonLink = {
  report(frame: Record<string, unknown>): void;
  narrate(id: string, n: number, text: string): void;
  hush(): void;
  audioIdle(): boolean;
};

const NO_LINK: LessonLink = { report: () => undefined, narrate: () => undefined, hush: () => undefined, audioIdle: () => true };
let link: LessonLink = NO_LINK;
export const setLessonLink = (l: LessonLink | null) => void (link = l ?? NO_LINK);

const VOICE_KEY = "polly.lesson.voice";
const savedVoice = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
};
const saveVoice = (on: boolean) => {
  try {
    globalThis.localStorage?.setItem(VOICE_KEY, on ? "on" : "off");
  } catch {
    // A page with no storage keeps the choice for this lesson only.
  }
};

/** A step's line comes back late or never: move on after this long past its own time. */
export const STEP_GRACE_MS = 6000;
/** How long to wait for Polly's audio to finish playing after she has said a line. */
export const DRAIN_MAX_MS = 30000;

/** How long a window that never got a drawing shows why before it closes. */
export const ERROR_CLOSE_MS = 7000;

export type FrameReport = { ok: boolean; error: string; warnings: string[]; picture: string | null; ms: number | null };

export function createExplainStore(now: () => number = () => Date.now()) {
  const listeners = new Set<() => void>();
  const closed = (): ExplainView => ({
    open: false, title: "", id: "", lesson: null, status: "building", note: "", step: 1, maxStep: 1,
    playing: false, voice: savedVoice(), full: false, at: { x: 0, y: 0 }, size: null, version: 0,
  });
  let view = closed();
  let errorTimer: ReturnType<typeof setTimeout> | undefined;
  // The step being narrated now: its words, the words of Polly's heard so far, when it was asked.
  let saying: { n: number; words: number; heard: number; at: number; said: boolean } | null = null;
  let lead = "";
  let fallback: ReturnType<typeof setTimeout> | undefined;
  let drain: ReturnType<typeof setInterval> | undefined;

  const set = (patch: Partial<ExplainView>) => {
    view = { ...view, ...patch, version: view.version + 1 };
    listeners.forEach((l) => l());
  };
  const stopTimer = () => {
    clearTimeout(fallback);
    clearInterval(drain);
    fallback = undefined;
    drain = undefined;
    saying = null;
  };

  /** The line Polly says for step `n` (the lead-in goes before step 1 the first time). */
  const lineFor = (n: number, withLead: boolean): string => {
    const say = view.lesson?.steps[n - 1]?.say ?? "";
    return withLead && lead ? `${lead} ${say}`.trim() : say;
  };

  /** Shows step `n` and has Polly say it; the next step follows when she is done. */
  const narrate = (n: number, withLead = false) => {
    stopTimer();
    const lesson = view.lesson;
    if (!lesson) return;
    const step = Math.min(view.maxStep, Math.max(1, n));
    const text = lineFor(step, withLead);
    set({ step, playing: true });
    if (!text) {
      // A step with no line of its own (the drawing has more steps than the lines): a moment, then on.
      fallback = setTimeout(next, 2500);
      return;
    }
    saying = { n: step, words: words(text), heard: 0, at: now(), said: false };
    link.narrate(view.id, step, text);
    fallback = setTimeout(next, stepMs(text) * 2 + STEP_GRACE_MS);
  };

  /** Polly finished a step (or it timed out): the next one, or the end. */
  const next = () => {
    if (!view.playing || !view.lesson) return stopTimer();
    if (view.step >= view.maxStep) {
      stopTimer();
      set({ playing: false });
      return;
    }
    narrate(view.step + 1);
  };

  /** She has said the line: once her audio here has played out, go on. */
  const whenDrained = () => {
    clearInterval(drain);
    const started = now();
    drain = setInterval(() => {
      if (!link.audioIdle() && now() - started < DRAIN_MAX_MS) return;
      clearInterval(drain);
      drain = undefined;
      next();
    }, 150);
  };

  /** Stops narrating (the user spoke, Esc, the speaker went off). */
  const pause = () => {
    stopTimer();
    if (view.playing) set({ playing: false });
  };

  function close(): void {
    // Closing the window mid-step stops her too.
    if (view.playing || saying) link.hush();
    stopTimer();
    clearTimeout(errorTimer);
    if (!view.open) return;
    view = { ...closed(), version: view.version + 1 };
    listeners.forEach((l) => l());
  }

  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },

    handle(m: { type: string; [k: string]: unknown }): void {
      switch (m.type) {
        case "companion.explain.start": {
          const title = typeof m.title === "string" ? m.title.slice(0, 80) : "Lesson";
          // A lesson on screen stays until the new one is ready.
          if (view.lesson) set({ open: true, note: `Drawing a new lesson: ${title}` });
          else set({ ...closed(), open: true, title, status: "building", version: view.version + 1 });
          break;
        }
        case "companion.explain.show": {
          const lesson = parseLesson(m.lesson);
          if (!lesson || typeof m.id !== "string") return;
          // A redrawn lesson (the brain fixing it) narrates when the brain is done, from step 1.
          stopTimer();
          set({
            open: true, id: m.id, lesson, title: lesson.title, status: "drawing", note: "", step: 1,
            maxStep: lesson.steps.length, playing: false,
          });
          break;
        }
        case "companion.explain.speak": {
          if (!view.lesson || m.id !== view.id) return;
          lead = typeof m.lead === "string" ? m.lead.slice(0, 300) : "";
          if (view.voice) narrate(1, true);
          else set({ step: 1, playing: false });
          break;
        }
        case "companion.live.transcript":
          if (saying && m.role === "voice" && typeof m.text === "string") saying.heard += words(m.text);
          break;
        case "companion.live.narrated": {
          // An older reply's end can arrive first: only a line mostly heard counts as said.
          if (!saying || saying.said || m.id !== view.id || m.n !== saying.n) return;
          if (saying.heard < Math.max(1, saying.words * 0.5)) return;
          saying.said = true;
          whenDrained();
          break;
        }
        case "companion.live.interrupted":
          // The user spoke over her (or pressed Esc): narration stops where it is.
          pause();
          break;
        case "companion.explain.error": {
          // The brain stopped without a drawing, or its last drawing failed: say so plainly; a
          // window with nothing in it closes by itself.
          const text = typeof m.message === "string" && m.message ? m.message.slice(0, 120) : "Polly couldn't draw this one.";
          if (!view.open) return;
          if (view.lesson && view.status === "ready") set({ note: text });
          else {
            set({ status: "failed", note: text });
            if (!view.lesson) {
              clearTimeout(errorTimer);
              errorTimer = setTimeout(() => !view.lesson && close(), ERROR_CLOSE_MS);
            }
          }
          break;
        }
        case "companion.explain.close":
          close();
          break;
      }
    },

    /** The frame said how the drawing went: shown, or failed (the brain gets the same report). */
    frameReport(r: FrameReport): void {
      if (!view.lesson) return;
      link.report({ id: view.id, ...r });
      if (r.ok) set({ status: "ready", note: "" });
      else set({ status: "failed", note: "The drawing hit an error. Polly is fixing it." });
    },

    /** The kit counted the steps the drawing has (parts may name a later step than the lines). */
    frameSteps(max: number): void {
      const n = Math.max(view.lesson?.steps.length ?? 1, Math.min(30, Math.round(max) || 1));
      if (n !== view.maxStep) set({ maxStep: n });
    },

    /** Back, Next or a dot: that step shows, and with the speaker on Polly says it and goes on. */
    goStep(n: number): void {
      const step = Math.min(view.maxStep, Math.max(1, n));
      if (view.voice && view.lesson) narrate(step);
      else {
        stopTimer();
        set({ step, playing: false });
      }
    },

    /** The speaker button. Off: Polly stops being heard now. On: she says the step on screen. */
    setVoice(on: boolean): void {
      saveVoice(on);
      if (!on) {
        const was = view.playing || saying !== null;
        pause();
        set({ voice: false });
        if (was) link.hush();
        return;
      }
      set({ voice: true });
      if (view.lesson && view.status !== "building") narrate(view.step);
    },

    /** The user pressed the talk key: their question comes first, narration stops. */
    pause,

    setFull: (full: boolean) => set({ full }),
    moveTo: (x: number, y: number) => set({ at: { x, y } }),
    resize: (w: number, h: number) => set({ size: { w, h } }),
    close,
    dispose: close,
  };
}

export type ExplainStore = ReturnType<typeof createExplainStore>;
