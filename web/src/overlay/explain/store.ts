// The lesson window's state. Messages come from the backend over the Live socket
// (`companion.explain.*`, through bus.ts): `start` opens the window with a title while the brain
// builds, `show` brings the lesson, `speak` starts the steps as Polly says them, `close` closes.
// The drawing runs in a sandboxed frame (Lesson.tsx); its report goes back to the backend through
// the link the Live feature sets, so the brain sees how its drawing came out.
//
// Narration: steps follow Polly's own words (her speech-to-text), and the time each line takes
// when no words come. The user takes over with Back, Next, a dot, or by turning or zooming the
// drawing: Polly is hushed and the steps stay where the user puts them. Esc closes everything.

import { parseLesson, stepForWords, stepMs, words, type Lesson } from "./lesson";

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
  full: boolean;
  at: { x: number; y: number };
  size: { w: number; h: number } | null;
  version: number;
};

/** What the window says back: the frame's report to the backend, and hushing Polly's voice. */
export type LessonLink = { report(frame: Record<string, unknown>): void; hush(): void };

let link: LessonLink = { report: () => undefined, hush: () => undefined };
export const setLessonLink = (l: LessonLink | null) => void (link = l ?? { report: () => undefined, hush: () => undefined });

export type FrameReport = { ok: boolean; error: string; warnings: string[]; picture: string | null; ms: number | null };

export function createExplainStore(now: () => number = () => Date.now()) {
  const listeners = new Set<() => void>();
  const closed = (): ExplainView => ({
    open: false, title: "", id: "", lesson: null, status: "building", note: "", step: 1, maxStep: 1,
    playing: false, full: false, at: { x: 0, y: 0 }, size: null, version: 0,
  });
  let view = closed();
  let timer: ReturnType<typeof setInterval> | undefined;
  let spoken = 0;
  let lead = 0;
  let speakAt = 0;
  let lastWords = 0;

  const set = (patch: Partial<ExplainView>) => {
    view = { ...view, ...patch, version: view.version + 1 };
    listeners.forEach((l) => l());
  };
  const stopTimer = () => {
    clearInterval(timer);
    timer = undefined;
  };

  /** Where narration has got to: by Polly's words while they come, else by time. */
  const follow = () => {
    const lesson = view.lesson;
    if (!lesson || !view.playing) return stopTimer();
    const t = now();
    let n: number;
    if (spoken > 0 && t - lastWords < 4000) n = stepForWords(lesson.steps, spoken, lead);
    else {
      let left = t - speakAt - lead * 380;
      n = 1;
      for (let i = 0; i < lesson.steps.length - 1 && left >= stepMs(lesson.steps[i].say); i++) {
        left -= stepMs(lesson.steps[i].say);
        n = i + 2;
      }
    }
    n = Math.min(view.maxStep, Math.max(view.step, n));
    const total = lesson.steps.reduce((s, x) => s + stepMs(x.say), lead * 380);
    const done = n >= view.maxStep && t - speakAt > total + 1500;
    if (n !== view.step || done) set({ step: n, playing: !done });
    if (done) stopTimer();
  };

  function close(): void {
    stopTimer();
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
          stopTimer();
          set({
            open: true, id: m.id, lesson, title: lesson.title, status: "drawing", note: "", step: 1,
            maxStep: lesson.steps.length, playing: false,
          });
          break;
        }
        case "companion.explain.speak": {
          if (!view.lesson || m.id !== view.id) return;
          spoken = 0;
          lastWords = 0;
          lead = typeof m.lead === "number" && Number.isFinite(m.lead) ? Math.max(0, Math.min(60, m.lead)) : 8;
          speakAt = now();
          set({ playing: true, step: 1 });
          stopTimer();
          timer = setInterval(follow, 250);
          break;
        }
        case "companion.live.transcript":
          if (view.playing && m.role === "voice" && typeof m.text === "string") {
            spoken += words(m.text);
            lastWords = now();
            follow();
          }
          break;
        case "companion.live.interrupted":
          if (view.playing) set({ playing: false });
          stopTimer();
          break;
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

    /** The user takes over: Back, Next, a dot, or turning the drawing. Polly stops talking. */
    takeOver(): void {
      if (!view.playing) return;
      stopTimer();
      set({ playing: false });
      link.hush();
    },

    goStep(n: number): void {
      const step = Math.min(view.maxStep, Math.max(1, n));
      if (view.playing) {
        stopTimer();
        view = { ...view, playing: false };
        link.hush();
      }
      set({ step });
    },

    setFull: (full: boolean) => set({ full }),
    moveTo: (x: number, y: number) => set({ at: { x, y } }),
    resize: (w: number, h: number) => set({ size: { w, h } }),
    close,
    dispose: close,
  };
}

export type ExplainStore = ReturnType<typeof createExplainStore>;
