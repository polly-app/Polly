// The explainer card's state. Messages come from the backend over the Live socket
// (`companion.explain.*`, through bus.ts). A new build is made on the side and replaces the shown
// card only when it is done, so a retry never blanks the screen. Steps reveal in order, each for as
// long as its spoken line takes, starting when the voice does (`speak`). Esc closes everything.

import { createBuilder, type ExplainBuilder } from "./builder";
import { initialOverrides, setControl, type Overrides } from "./bindings";
import type { ControlLine, ControlValue } from "./guards";

export type Card = { id: string; builder: ExplainBuilder };

export type ExplainView = {
  open: boolean;
  card: Card | null;
  /** A build is running (on the card itself the first time, on the side after that). */
  building: boolean;
  /** The step shown so far: items with a step above it wait. */
  shown: number;
  overrides: Overrides;
  values: Map<string, ControlValue>;
  selected: string | null;
  at: { x: number; y: number };
  dragging: boolean;
  /** A calm line: a failed retry, or a cut build. */
  note: string;
  version: number;
};

/** Each spoken line takes about 0.4 s a word, at least 1.5 s and at most 12 s (as the guide does). */
export const stepMs = (say: string) => Math.min(12000, Math.max(1500, say.trim().split(/\s+/).filter(Boolean).length * 400));

const CUT_NOTE: Record<string, string> = {
  parts: "Cut short: 600 parts is the most.",
  animations: "Some animations were left out: 20 is the most.",
  time: "Cut short: a build takes 90 seconds at most.",
};

export type ExplainStore = ReturnType<typeof createExplainStore>;

export function createExplainStore() {
  let pending: Card | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const closed = (): ExplainView => ({
    open: false, card: null, building: false, shown: 1, overrides: new Map(), values: new Map(),
    selected: null, at: { x: 0, y: 0 }, dragging: false, note: "", version: 0,
  });
  let view = closed();

  const set = (patch: Partial<ExplainView>) => {
    view = { ...view, ...patch, version: view.version + 1 };
    listeners.forEach((l) => l());
  };
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const note = (text: string, ms = 6000) => {
    clearTimeout(noteTimer);
    set({ note: text });
    if (text) noteTimer = setTimeout(() => (view.card || view.building ? set({ note: "" }) : close()), ms);
  };
  function close(): void {
    stop();
    clearTimeout(noteTimer);
    pending = null;
    if (!view.open && !view.card) return;
    view = { ...closed(), version: view.version + 1 };
    listeners.forEach((l) => l());
  }

  /** Shows step `n` and, while the voice runs, moves on to the next after its line's time. */
  const playFrom = (n: number) => {
    stop();
    const card = view.card;
    if (!card) return;
    set({ shown: n });
    const max = card.builder.scene.maxStep;
    if (n >= max) return;
    timer = setTimeout(() => playFrom(n + 1), stepMs(card.builder.scene.says.get(n) ?? ""));
  };

  const finish = (card: Card) => {
    const s = card.builder.scene;
    if (s.cut) note(CUT_NOTE[s.cut] ?? "");
    const known = new Set(s.parts.map((p) => p.id));
    const controls = s.controls;
    stop();
    set({
      card, building: false, shown: 1, selected: null,
      overrides: initialOverrides(controls, (id) => known.has(id)),
      values: new Map(controls.map((c) => [c.id, c.value])),
    });
  };

  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },

    handle(m: { type: string; [k: string]: unknown }): void {
      const id = typeof m.id === "string" ? m.id : "";
      switch (m.type) {
        case "companion.explain.start": {
          pending = { id, builder: createBuilder() };
          if (view.card) set({ building: true, open: true });
          else set({ open: true, building: true, card: pending, shown: 1, at: { x: 0, y: 0 } });
          break;
        }
        case "companion.explain.line": {
          if (!pending || pending.id !== id) return;
          pending.builder.feed(m.line);
          // The first build shows as it streams (the card is the pending build itself).
          if (view.card === pending) set({});
          break;
        }
        case "companion.explain.done": {
          if (!pending || pending.id !== id) return;
          if (m.cut === "time" || m.cut === "parts" || m.cut === "animations") pending.builder.cutAs(m.cut);
          const done = pending;
          pending = null;
          finish(done);
          break;
        }
        case "companion.explain.speak":
          if (view.card?.id === id) playFrom(1);
          break;
        case "companion.explain.error":
        case "companion.explain.cancel": {
          if (!pending || pending.id !== id) return;
          const first = view.card === pending;
          pending = null;
          if (m.type === "companion.explain.cancel") break; // a newer build is on its way
          if (first) {
            set({ card: null, building: false });
            note(typeof m.message === "string" ? m.message : "I could not build that.");
          } else note("I could not build a new view. The old one stays.");
          break;
        }
        case "companion.explain.close":
          close();
          break;
      }
    },

    close,

    /** Back and Next: the user steps through by hand; the voice's own timing stops. */
    goStep(n: number): void {
      const max = view.card?.builder.scene.maxStep ?? 1;
      stop();
      set({ shown: Math.min(Math.max(1, max), Math.max(1, n)) });
    },

    control(c: ControlLine, value: ControlValue): void {
      const values = new Map(view.values);
      values.set(c.id, value);
      set({ overrides: setControl(view.overrides, c, value), values });
    },

    select: (id: string | null) => set({ selected: view.selected === id ? null : id }),
    moveTo: (x: number, y: number) => set({ at: { x, y } }),
    setDragging: (dragging: boolean) => set({ dragging }),
    dispose: close,
  };
}
