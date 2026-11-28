// The guide's state: the sequencer, the latest anchors, and what to draw now. One external store
// (no React state, no frame loop): it changes only when a message arrives or a sequencer timer
// fires, and holds no timer at all while no guide is shown.

import { inside, parseAnchors, resolveShape, stepTarget, targetArea, type Anchors, type Resolved } from "./anchors";
import { elementIds, parseGuide, parseRect, type Pt, type Rect, type Shape } from "./guards";
import { createSequencer, emptySeq, progress, type ClearReason, type SeqState } from "./sequencer";

/** If the app never sends anchors (no Accessibility), draw from the picture's own frame. */
export const ANCHOR_WAIT_MS = 1200;
/** The longest a brain-drawn guide waits for Polly's voice before it shows anyway. */
export const HOLD_MS = 25000;

export type DrawItem = { shape: Shape; resolved: Resolved };
export type GuideView = {
  items: DrawItem[];
  progress: number | null;
  note: string;
  /** Walk mode, every shape of the step is up: a "Next" chip shows. */
  walk: boolean;
  active: boolean;
  /** What Polly says for this step (the caption under the drawing). */
  say: string;
  /** This step (1-based) and how many there are. */
  step: number;
  steps: number;
};

export const emptyView: GuideView = { items: [], progress: null, note: "", walk: false, active: false, say: "", step: 0, steps: 0 };

const NOTES = {
  moved: "The window moved, so I stopped pointing.",
  lost: "I lost that spot.",
} as const;

type Send = (msg: { type: string; [k: string]: unknown }) => void;

export function createGuideStore(send: Send, onCleared?: (reason: ClearReason) => void) {
  let seq: SeqState = emptySeq;
  let anchors: Anchors | null = null;
  let startWindow: Rect | null = null;
  let startApp = "";
  let fresh = false;
  let fallback: ReturnType<typeof setTimeout> | undefined;
  // A guide the brain drew waits here until Polly starts saying it (`companion.guide.speak`), or
  // `HOLD_MS` at most, so its steps follow her voice.
  let held: { type: string; [k: string]: unknown } | null = null;
  let heldTimer: ReturnType<typeof setTimeout> | undefined;
  let view = emptyView;
  const listeners = new Set<() => void>();

  const sequencer = createSequencer(
    (s) => {
      seq = s;
      rebuild();
    },
    (reason) => {
      if (fallback) clearTimeout(fallback);
      fallback = undefined;
      anchors = null;
      send({ type: "companion.guide.unwatch" });
      onCleared?.(reason);
    },
  );

  function rebuild() {
    const guide = seq.guide;
    if (!guide || !anchors) {
      view = guide ? { ...emptyView, active: true, progress: progress(seq), say: guide.steps[seq.step]?.say ?? "", step: seq.step + 1, steps: guide.steps.length } : emptyView;
    } else {
      const step = guide.steps[seq.step];
      const items = step.shapes.slice(0, seq.shown).map((shape) => ({ shape, resolved: resolveShape(shape, anchors!, guide.frame, startWindow) }));
      const gone = items.find((i) => i.resolved.gone);
      const reason = gone && gone.resolved.gone ? gone.resolved.reason : null;
      view = {
        items,
        progress: progress(seq),
        note: reason ? NOTES[reason] : "",
        walk: guide.mode === "walk" && seq.shown >= step.shapes.length,
        active: true,
        say: step.say,
        step: seq.step + 1,
        steps: guide.steps.length,
      };
    }
    listeners.forEach((l) => l());
  }

  /** A click or a focus at a page point: in walk mode, on the step's target, it goes on. */
  function pressed(p: Pt) {
    const guide = seq.guide;
    if (!guide || !anchors) return;
    sequencer.touch();
    if (guide.mode !== "walk" || seq.shown < guide.steps[seq.step].shapes.length) return;
    const target = stepTarget(guide.steps[seq.step]);
    if (!target) return;
    const area = targetArea(resolveShape(target, anchors, guide.frame, startWindow));
    if (area && inside(p, area)) sequencer.advance();
  }

  const toPage = (p: Pt): Pt => (anchors ? { x: p.x - anchors.origin.x, y: p.y - anchors.origin.y } : p);

  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle(msg: { type: string; [k: string]: unknown }): void {
      switch (msg.type) {
        case "companion.guide.speak": {
          const next = held;
          held = null;
          clearTimeout(heldTimer);
          if (next) this.handle(next);
          return;
        }
        case "companion.guide": {
          const g = msg.guide as { hold?: unknown } | undefined;
          if (g && g.hold === true) {
            held = { ...msg, guide: { ...g, hold: false } };
            clearTimeout(heldTimer);
            heldTimer = setTimeout(() => this.handle({ type: "companion.guide.speak" }), HOLD_MS);
            return;
          }
          const guide = parseGuide(msg.guide);
          if (!guide) return;
          anchors = null;
          startWindow = null;
          startApp = "";
          fresh = true;
          if (fallback) clearTimeout(fallback);
          // Only the element ids go to the app: it watches those frames and the window.
          send({ type: "companion.guide.watch", els: elementIds(guide), walk: guide.mode === "walk" });
          fallback = setTimeout(() => {
            if (!seq.guide || anchors) return;
            anchors = { origin: { x: 0, y: 0 }, frames: {}, window: null, app: "" };
            fresh = false;
            rebuild();
          }, ANCHOR_WAIT_MS);
          sequencer.start(guide);
          return;
        }
        case "companion.anchors": {
          const a = seq.guide ? parseAnchors(msg) : null;
          if (!a) return;
          if (fresh) {
            startWindow = a.window;
            startApp = a.app;
            fresh = false;
          } else if (startApp && a.app && a.app !== startApp) return sequencer.clear("app");
          anchors = a;
          rebuild();
          return;
        }
        case "companion.guide.next":
          return sequencer.advance();
        case "companion.guide.clear":
          return sequencer.clear("off");
        case "companion.guide.esc":
        case "companion.stopAll":
          held = null;
          clearTimeout(heldTimer);
          return sequencer.clear("esc");
        case "companion.guide.appChanged":
          return sequencer.clear("app");
        case "companion.ptt":
          if (msg.action === "cancel") sequencer.clear("esc");
          return;
        case "companion.guide.click": {
          if (typeof msg.x === "number" && typeof msg.y === "number" && Number.isFinite(msg.x) && Number.isFinite(msg.y)) pressed(toPage({ x: msg.x, y: msg.y }));
          return;
        }
        case "companion.guide.focus": {
          const r = parseRect(msg.frame);
          if (r) pressed(toPage({ x: r.x + r.w / 2, y: r.y + r.h / 2 }));
          return;
        }
      }
    },
    dispose: () => sequencer.clear("off"),
  };
}

export type GuideStore = ReturnType<typeof createGuideStore>;
