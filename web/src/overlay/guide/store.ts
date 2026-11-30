// The guide's state: the sequencer, the latest anchors, and what to draw now. One external store
// (no React state, no frame loop): it changes only when a message arrives or a sequencer timer
// fires, and holds no timer at all while no guide is shown.

import { inside, parseAnchors, resolveShape, stepTarget, targetArea, type Anchors, type Resolved } from "./anchors";
import { parseGuide, parseRect, watchTargets, type Pt, type Rect, type Shape } from "./guards";
import { createSequencer, emptySeq, progress, type ClearReason, type SeqState } from "./sequencer";

/** How a walkthrough step ended, for the brain waiting on it. */
export type StepEvent = "done" | "lost" | "scrolled" | "cleared" | "timeout" | "app";

/** The page's voice and its line to the backend, set by the Live feature. */
export type GuideLink = { narrate(id: string, n: number, text: string): void; report(stepId: string, event: StepEvent): void };
const NO_LINK: GuideLink = { narrate: () => undefined, report: () => undefined };
let link: GuideLink = NO_LINK;
export const setGuideLink = (l: GuideLink | null) => void (link = l ?? NO_LINK);

/** A target gone this long counts as lost (a blink while a window redraws does not). */
export const LOST_MS = 1500;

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
  // The walkthrough step on screen: reported once, when it ends.
  let stepId: string | null = null;
  let goneSince: number | null = null;
  let scrolled = false;
  // The mouse went down on the step's target: the step is done when it comes up (a click, or a drag
  // that started there and ended anywhere).
  let armed = false;
  const reportStep = (event: StepEvent) => {
    if (!stepId) return;
    const id = stepId;
    stepId = null;
    link.report(id, event);
  };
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
      // A walkthrough step that ended other than by the user doing it. Only Esc and a stop are
      // the user stopping; switching apps is not (they may be fetching a file to drag in).
      if (reason === "esc" || reason === "off") reportStep("cleared");
      else if (reason === "app") reportStep("app");
      else if (reason === "idle") reportStep("timeout");
      onCleared?.(reason);
    },
  );

  function rebuild() {
    const guide = seq.guide;
    if (!guide || !anchors) {
      view = guide ? { ...emptyView, active: true, progress: progress(seq), say: guide.steps[seq.step]?.say ?? "", step: seq.step + 1, steps: guide.steps.length } : emptyView;
    } else {
      const step = guide.steps[seq.step];
      const items = step.shapes.slice(0, seq.shown).map((shape) => {
        const resolved = resolveShape(shape, anchors!, guide.frame, startWindow);
        // After a scroll a point on the picture no longer marks what it did.
        return { shape, resolved: scrolled && !("el" in shape.at) && !resolved.gone ? ({ gone: true, tie: "image", reason: "moved" } as const) : resolved };
      });
      const gone = items.find((i) => i.resolved.gone);
      if (stepId) {
        if (gone) {
          goneSince ??= Date.now();
          if (Date.now() - goneSince >= LOST_MS) reportStep(scrolled ? "scrolled" : "lost");
        } else goneSince = null;
      }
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

  /** A click (`phase` down or up; none from an older app is both) or a focus at a page point: in
   *  walk mode, on the step's target, it goes on, once the button is up again. */
  function pressed(p: Pt, phase: "down" | "up" | "both" = "both") {
    const guide = seq.guide;
    if (!guide || !anchors) return;
    sequencer.touch();
    if (guide.mode !== "walk" || seq.shown < guide.steps[seq.step].shapes.length) return;
    const target = stepTarget(guide.steps[seq.step]);
    if (!target) return;
    const area = targetArea(resolveShape(target, anchors, guide.frame, startWindow));
    if (phase === "up") {
      if (!armed) return;
    } else if (!area || !inside(p, area)) return;
    if (phase === "down") {
      armed = true;
      return;
    }
    armed = false;
    // The user did the step: the brain looks again and draws the next on the new screen.
    reportStep("done");
    sequencer.advance();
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
        case "companion.guide.scrolled": {
          if (!seq.guide) return;
          const step = seq.guide.steps[seq.step];
          if (step?.shapes.some((sh) => !("el" in sh.at))) {
            scrolled = true;
            rebuild();
            reportStep("scrolled");
          }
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
          // A new step replaces the last: that one is over (the brain has already moved on).
          stepId = null;
          goneSince = null;
          scrolled = false;
          armed = false;
          anchors = null;
          startWindow = null;
          startApp = "";
          fresh = true;
          if (fallback) clearTimeout(fallback);
          // Only the element ids go to the app: it watches those frames and the window.
          send({ type: "companion.guide.watch", targets: watchTargets(guide), walk: guide.mode === "walk" });
          fallback = setTimeout(() => {
            if (!seq.guide || anchors) return;
            anchors = { origin: { x: 0, y: 0 }, frames: {}, window: null, app: "" };
            fresh = false;
            rebuild();
          }, ANCHOR_WAIT_MS);
          sequencer.start(guide);
          stepId = guide.stepId ?? null;
          // A walkthrough step is said by the page, through the same voice as lessons.
          if (guide.narrate && guide.steps[0]?.say) link.narrate(guide.stepId ?? "guide", 1, guide.steps[0].say);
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
          const phase = msg.phase === "down" || msg.phase === "up" ? msg.phase : "both";
          if (typeof msg.x === "number" && typeof msg.y === "number" && Number.isFinite(msg.x) && Number.isFinite(msg.y)) pressed(toPage({ x: msg.x, y: msg.y }), phase);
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
