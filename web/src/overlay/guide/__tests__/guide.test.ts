import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectFeatures, features } from "../../features";
import { computeHitRects } from "../../notch/hitRects";
import { inside, parseAnchors, resolveShape, targetArea, windowMoved, type Anchors } from "../anchors";
import { arrow, areaOf } from "../geometry";
import { GuideLayer } from "../GuideLayer";
import { elementIds, MAX_SHAPES, MAX_STEPS, parseGuide, parseShape, parseTarget, usesImage, type Guide } from "../guards";
import { chipRect, clampToPage, MARGIN, placeChip } from "../placement";
import { END_HOLD_MS, GAP_MS, IDLE_MS, MIN_STEP_MS, createSequencer, progress, stepDuration, type ClearReason, type SeqState } from "../sequencer";
import { emitGuideMessage, onGuideMessage } from "../bus";
import { ANCHOR_WAIT_MS, createGuideStore, HOLD_MS, LOST_MS, setGuideLink } from "../store";

const guide = (over: Partial<Guide> = {}): Guide => ({
  mode: "show",
  steps: [
    { say: "One two three four five six seven eight.", shapes: [{ kind: "ring", at: { el: "e2" } }, { kind: "label", at: { el: "e2" }, text: "Save" }] },
    { say: "Next.", shapes: [{ kind: "box", at: { el: "e3" } }] },
    { say: "Last one.", shapes: [{ kind: "circle", at: { el: "e3" } }] },
  ],
  ...over,
});

/** The classes of every `data-hit` part in the rendered markup: the parts that take a click. */
const hitParts = (html: string) => [...html.matchAll(/class="([^"]*)" data-hit/g)].map((m) => m[1]);

// --- Guards -----------------------------------------------------------------------------------

describe("guards", () => {
  it("drops unknown kinds, bad targets and shapes with a missing part", () => {
    for (const bad of [null, "x", { kind: "script", at: { el: "e1" } }, { kind: "ring" }, { kind: "ring", at: { el: "12" } }, { kind: "ring", at: { x: "1", y: 2 } }, { kind: "ring", at: { x: NaN, y: 1 } }, { kind: "arrow", at: { x: 1, y: 2 } }, { kind: "label", at: { el: "e1" } }, { kind: "badge", at: { el: "e1" } }]) {
      expect(parseShape(bad)).toBeNull();
    }
    expect(parseShape({ kind: "arrow", at: { x: 1, y: 2 }, to: { el: "e4" } })).toEqual({ kind: "arrow", at: { x: 1, y: 2 }, to: { el: "e4" } });
  });

  it("clamps points that are off the picture onto it and cuts text and counts", () => {
    expect(parseTarget({ x: -40, y: 1500 })).toEqual({ x: 0, y: 1000 });
    expect(parseShape({ kind: "label", at: { el: "e1" }, text: "a  b\n".repeat(40) })!.text!.length).toBe(40);
    expect(parseShape({ kind: "badge", at: { el: "e1" }, n: 4000 })!.n).toBe(99);
    const many = { steps: Array.from({ length: 20 }, () => ({ say: "s", shapes: Array.from({ length: 20 }, () => ({ kind: "ring", at: { el: "e1" } })) })) };
    const g = parseGuide(many)!;
    expect(g.steps).toHaveLength(MAX_STEPS);
    expect(g.steps.every((s) => s.shapes.length === MAX_SHAPES)).toBe(true);
  });

  it("refuses a guide with nothing to draw and passes no extra keys", () => {
    expect(parseGuide({ steps: [{ say: "hi", shapes: [] }] })).toBeNull();
    expect(parseGuide(null)).toBeNull();
    const g = parseGuide({ steps: [{ say: "x", shapes: [{ kind: "ring", at: { el: "e1" }, onclick: "alert(1)", html: "<b>" }] }], mode: "run", extra: 1 })!;
    expect(g.mode).toBe("show");
    expect(Object.keys(g.steps[0].shapes[0])).toEqual(["kind", "at"]);
  });

  it("lists the element ids and whether a picture is needed", () => {
    expect(elementIds(guide())).toEqual(["e2", "e3"]);
    expect(usesImage(guide())).toBe(false);
    expect(usesImage({ mode: "show", steps: [{ say: "", shapes: [{ kind: "pointer", at: { x: 1, y: 1 } }] }] })).toBe(true);
  });
});

// --- Anchors ----------------------------------------------------------------------------------

const win = { x: 100, y: 100, w: 800, h: 600 };
const anchorsAt = (dx = 0, dy = 0, el: Record<string, number[] | null> = { e2: [300, 200, 100, 40] }, window: number[] | null = [win.x + dx, win.y + dy, win.w, win.h]): Anchors =>
  parseAnchors({ origin: [0, 0], frames: Object.fromEntries(Object.entries(el).map(([k, v]) => [k, v && [v[0] + dx, v[1] + dy, v[2], v[3]]])), window, app: "notes" })!;

describe("anchors", () => {
  const ax = { kind: "ring", at: { el: "e2" } } as const;
  const img = { kind: "ring", at: { x: 500, y: 500 } } as const;

  it("puts an element at its frame's centre, minus the page origin", () => {
    const a = parseAnchors({ origin: [50, 20], frames: { e2: [300, 200, 100, 40] }, window: null, app: "x" })!;
    const r = resolveShape(ax, a, undefined, null);
    expect(r).toMatchObject({ gone: false, tie: "ax", at: { x: 300, y: 200 }, rect: { x: 250, y: 180, w: 100, h: 40 } });
  });

  it("maps a position through the picture's frame (x first)", () => {
    const frame = { x: 100, y: 100, w: 800, h: 600 };
    const r = resolveShape({ kind: "pointer", at: { x: 250, y: 500 } }, anchorsAt(), frame, win);
    expect(r).toMatchObject({ gone: false, tie: "image", at: { x: 300, y: 400 } });
  });

  it("follows a moved window for element-tied shapes", () => {
    const before = resolveShape(ax, anchorsAt(0, 0), undefined, win);
    const after = resolveShape(ax, anchorsAt(120, 80), undefined, win);
    expect(before).toMatchObject({ gone: false, at: { x: 350, y: 220 } });
    expect(after).toMatchObject({ gone: false, tie: "ax", at: { x: 470, y: 300 } });
  });

  it("fades a locate-tied shape when the window moves, and keeps it while it holds still", () => {
    const frame = win;
    expect(resolveShape(img, anchorsAt(0, 0), frame, win).gone).toBe(false);
    expect(resolveShape(img, anchorsAt(1, 1), frame, win).gone).toBe(false); // within the tolerance
    expect(resolveShape(img, anchorsAt(30, 0), frame, win)).toEqual({ gone: true, tie: "image", reason: "moved" });
    // A resize counts as a move.
    expect(windowMoved(win, { ...win, w: win.w + 20 })).toBe(true);
    expect(windowMoved(null, win)).toBe(false);
  });

  it("fades an element that is gone, and a position with no picture frame", () => {
    expect(resolveShape(ax, anchorsAt(0, 0, { e2: null }), undefined, win)).toEqual({ gone: true, tie: "ax", reason: "lost" });
    expect(resolveShape(ax, anchorsAt(0, 0, {}), undefined, win).gone).toBe(true);
    expect(resolveShape(img, anchorsAt(), undefined, win)).toMatchObject({ gone: true, reason: "lost" });
  });

  it("reads anchors strictly", () => {
    expect(parseAnchors({ origin: "x" })).toBeNull();
    expect(parseAnchors({ origin: [1] })).toBeNull();
    expect(parseAnchors({ origin: [0, 0], frames: { e1: [1, 2, 0, 4], e2: "no" } })!.frames).toEqual({ e1: null, e2: null });
  });

  it("gives a click area: the element, or a circle's box around a located point", () => {
    const r = resolveShape(ax, anchorsAt(), undefined, win);
    expect(inside({ x: 320, y: 210 }, targetArea(r)!)).toBe(true);
    expect(inside({ x: 520, y: 210 }, targetArea(r)!)).toBe(false);
    const p = resolveShape(img, anchorsAt(), win, win);
    expect(inside({ x: 500 - 20, y: 400 }, targetArea(p)!)).toBe(true);
    expect(inside({ x: 500 + 200, y: 400 }, targetArea(p)!)).toBe(false);
    expect(targetArea({ gone: true, tie: "ax", reason: "lost" })).toBeNull();
  });
});

// --- Placement and geometry -------------------------------------------------------------------

describe("chips and shapes stay on the screen", () => {
  const page = { w: 1440, h: 900 };
  const size = { w: 120, h: 26 };

  it("keeps a chip inside the page whatever the target", () => {
    for (const at of [{ x: -50, y: -50 }, { x: 0, y: 0 }, { x: 1440, y: 900 }, { x: 5000, y: 5000 }, { x: 720, y: 450 }, { x: 10, y: 890 }]) {
      const r = chipRect(at, size, page);
      expect(r.x).toBeGreaterThanOrEqual(MARGIN);
      expect(r.y).toBeGreaterThanOrEqual(MARGIN);
      expect(r.x + r.w).toBeLessThanOrEqual(page.w - MARGIN);
      expect(r.y + r.h).toBeLessThanOrEqual(page.h - MARGIN);
    }
  });

  it("puts a chip above its target, or below when there is no room above", () => {
    expect(placeChip({ x: 700, y: 400 }, size, page).y).toBeLessThan(400);
    expect(placeChip({ x: 700, y: 10 }, size, page).y).toBeGreaterThan(10);
  });

  it("pins a chip bigger than the page to the margin", () => {
    expect(placeChip({ x: 5, y: 5 }, { w: 3000, h: 26 }, page).x).toBe(MARGIN);
  });

  it("clamps arrow ends and the pointer onto the page", () => {
    const a = arrow({ x: -100, y: 450 }, { x: 5000, y: 450 }, page);
    const nums = (a.d + " " + a.head).match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(nums.every((n) => n >= 0 && n <= 5000)).toBe(true);
    expect(clampToPage({ x: -4, y: 9999 }, page)).toEqual({ x: 2, y: 898 });
    expect(areaOf({ x: 10, y: 10 }, undefined, { x: 110, y: 60 }, 0)).toEqual({ x: 10, y: 10, w: 100, h: 50 });
  });
});

// --- Sequencer --------------------------------------------------------------------------------

describe("sequencer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    let state: SeqState | undefined;
    const clears: ClearReason[] = [];
    const seq = createSequencer((s) => void (state = s), (r) => void clears.push(r));
    return { seq, clears, state: () => state! };
  }

  it("shapes appear one by one while the line is said, then the next step starts", () => {
    const { seq, state } = setup();
    seq.start(guide());
    const d = stepDuration(guide().steps[0].say);
    expect(d).toBeGreaterThan(MIN_STEP_MS);
    expect(state()).toMatchObject({ step: 0, shown: 1 });
    vi.advanceTimersByTime(Math.round((d * 0.7) / 2) - 1);
    expect(state().shown).toBe(1);
    vi.advanceTimersByTime(2);
    expect(state().shown).toBe(2);
    vi.advanceTimersByTime(d + GAP_MS);
    expect(state()).toMatchObject({ step: 1, shown: 1 });
    vi.advanceTimersByTime(MIN_STEP_MS + GAP_MS);
    expect(state().step).toBe(2);
  });

  it("clears itself after the last line plus a short hold", () => {
    const { seq, clears, state } = setup();
    seq.start(guide());
    vi.advanceTimersByTime(60_000 - 1);
    expect(clears).toEqual(["end"]);
    expect(state().guide).toBeNull();
  });

  it("a new guide replaces the last at once", () => {
    const { seq, state } = setup();
    seq.start(guide());
    vi.advanceTimersByTime(MIN_STEP_MS * 3);
    seq.start(guide({ steps: [{ say: "Fresh.", shapes: [{ kind: "ring", at: { el: "e9" } }] }] }));
    expect(state()).toMatchObject({ step: 0, shown: 1 });
    expect(state().guide!.steps).toHaveLength(1);
  });

  it("walk mode waits and never moves on by itself", () => {
    const { seq, state, clears } = setup();
    seq.start(guide({ mode: "walk" }));
    vi.advanceTimersByTime(IDLE_MS - 1000);
    expect(state()).toMatchObject({ step: 0, waiting: true });
    seq.advance();
    expect(state()).toMatchObject({ step: 1, waiting: false });
    expect(clears).toEqual([]);
  });

  it("clears after 60 s of nothing, but any touch starts the count again", () => {
    const { seq, state, clears } = setup();
    seq.start(guide({ mode: "walk" }));
    vi.advanceTimersByTime(IDLE_MS - 1);
    seq.touch();
    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(state().guide).not.toBeNull();
    vi.advanceTimersByTime(2);
    expect(clears).toEqual(["idle"]);
    expect(state().guide).toBeNull();
  });

  it("clear stops every timer, so nothing runs with no guide", () => {
    const { seq } = setup();
    seq.start(guide());
    seq.clear("esc");
    expect(vi.getTimerCount()).toBe(0);
    seq.start(guide({ mode: "walk" }));
    seq.clear("app");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("advancing past the last step ends the guide, and progress reports the step", () => {
    const { seq, clears, state } = setup();
    seq.start(guide({ mode: "walk" }));
    expect(progress(state())).toBeCloseTo(1 / 3);
    seq.advance();
    seq.advance();
    expect(progress(state())).toBeCloseTo(1);
    seq.advance();
    expect(clears).toEqual(["end"]);
    expect(progress(state())).toBeNull();
    expect(END_HOLD_MS).toBeGreaterThan(0);
  });

  it("a one-step guide has no progress bar", () => {
    const { seq, state } = setup();
    seq.start({ mode: "show", steps: [guide().steps[0]] });
    expect(progress(state())).toBeNull();
  });
});

// --- The store: anchors, walk, Esc, app switch ------------------------------------------------

describe("store", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const anchorMsg = (dx = 0, app = "notes", frames: Record<string, number[] | null> = { e2: [300 + dx, 200, 100, 40], e3: [500 + dx, 200, 100, 40] }) => ({
    type: "companion.anchors",
    origin: [0, 0],
    frames,
    window: [100 + dx, 100, 800, 600],
    app,
  });

  function setup(g: Guide = guide()) {
    const sent: { type: string }[] = [];
    const cleared: string[] = [];
    const store = createGuideStore((m) => void sent.push(m), (r) => void cleared.push(r));
    store.handle({ type: "companion.guide", guide: g });
    store.handle(anchorMsg());
    return { store, sent, cleared };
  }

  it("asks the app to watch exactly the element ids, and draws once anchors arrive", () => {
    const sent: { type: string; els?: string[] }[] = [];
    const store = createGuideStore((m) => void sent.push(m));
    store.handle({ type: "companion.guide", guide: guide() });
    expect(sent[0]).toMatchObject({ type: "companion.guide.watch", targets: [{ id: "e2" }, { id: "e3" }] });
    expect(store.get().items).toHaveLength(0);
    store.handle(anchorMsg());
    expect(store.get().items).toHaveLength(1);
  });

  describe("a walkthrough step", () => {
    const step = (extra: Record<string, unknown> = {}) => ({
      mode: "walk",
      stepId: "gs_ab12",
      narrate: true,
      steps: [{ say: "Click Export.", shapes: [{ kind: "ring", at: { el: "e2" } }] }],
      targets: { e2: { role: "AXButton", label: "Export", frame: [300, 200, 100, 40] } },
      ...extra,
    });
    function walkthrough(g = step()) {
      const reports: [string, string][] = [];
      const said: string[] = [];
      setGuideLink({ narrate: (_id, _n, text) => void said.push(text), report: (id, ev) => void reports.push([id, ev]) });
      const sent: { type: string; [k: string]: unknown }[] = [];
      const store = createGuideStore((m) => void sent.push(m));
      store.handle({ type: "companion.guide", guide: g });
      store.handle(anchorMsg());
      return { store, sent, reports, said };
    }
    afterEach(() => setGuideLink(null));

    it("is said by the page and tells the app what each target is", () => {
      const { sent, said } = walkthrough();
      expect(said).toEqual(["Click Export."]);
      expect(sent[0]).toMatchObject({ type: "companion.guide.watch", walk: true, targets: [{ id: "e2", role: "AXButton", label: "Export", frame: [300, 200, 100, 40] }] });
    });

    it("waits for the click (it does not clear itself) and reports done when the user does it", () => {
      const { store, reports } = walkthrough();
      vi.advanceTimersByTime(30_000);
      expect(store.get().items).toHaveLength(1);
      store.handle({ type: "companion.guide.click", x: 350, y: 220 });
      expect(reports).toEqual([["gs_ab12", "done"]]);
      expect(store.get().active).toBe(false);
    });

    it("reports lost when the target stays gone, and only once", () => {
      const { store, reports } = walkthrough();
      store.handle(anchorMsg(0, "notes", { e2: null }));
      vi.advanceTimersByTime(LOST_MS + 10);
      store.handle(anchorMsg(0, "notes", { e2: null }));
      store.handle(anchorMsg(0, "notes", { e2: null }));
      expect(reports).toEqual([["gs_ab12", "lost"]]);
    });

    it("reports a scroll when it points at the picture, and the shape stops pointing", () => {
      const { store, reports } = walkthrough(step({ frame: win, steps: [{ say: "Turn this knob.", shapes: [{ kind: "ring", at: { x: 500, y: 500 } }] }] }));
      store.handle({ type: "companion.guide.scrolled" });
      expect(reports).toEqual([["gs_ab12", "scrolled"]]);
      expect(store.get().items[0].resolved.gone).toBe(true);
    });

    it("reports cleared on Esc, and keeps waiting past the idle time (the brain decides)", () => {
      const a = walkthrough();
      a.store.handle({ type: "companion.guide.esc" });
      expect(a.reports).toEqual([["gs_ab12", "cleared"]]);
      const b = walkthrough();
      vi.advanceTimersByTime(IDLE_MS * 3);
      expect(b.reports).toEqual([]);
      expect(b.store.get().active).toBe(true);
    });

    it("a 'then say done' step (typing, dragging a wheel) stays up and reports nothing while the user works", () => {
      const { store, reports } = walkthrough(step({ mode: "show", steps: [{ say: "Type pad in the search box, then say done.", shapes: [{ kind: "ring", at: { el: "e2" } }] }] }));
      vi.advanceTimersByTime(60_000);
      // Typing and clicking in the field do not end it either.
      store.handle({ type: "companion.guide.click", x: 350, y: 220, phase: "down" });
      store.handle({ type: "companion.guide.click", x: 350, y: 220, phase: "up" });
      store.handle({ type: "companion.guide.focus", frame: [300, 200, 100, 40] });
      store.handle(anchorMsg());
      expect(reports).toEqual([]);
      expect(store.get().items).toHaveLength(1);
    });

    it("a drag that starts on the target is done only when the button comes up", () => {
      const { store, reports } = walkthrough();
      store.handle({ type: "companion.guide.click", x: 350, y: 220, phase: "down" });
      expect(reports).toEqual([]);
      store.handle({ type: "companion.guide.click", x: 800, y: 600, phase: "up" });
      expect(reports).toEqual([["gs_ab12", "done"]]);
    });

    it("a click elsewhere, and a release with no press on the target, do nothing", () => {
      const { store, reports } = walkthrough();
      store.handle({ type: "companion.guide.click", x: 900, y: 900, phase: "down" });
      store.handle({ type: "companion.guide.click", x: 350, y: 220, phase: "up" });
      expect(reports).toEqual([]);
    });

    it("switching apps is reported as a switch, not as the user stopping", () => {
      const { store, reports } = walkthrough();
      store.handle({ type: "companion.guide.appChanged" });
      expect(reports).toEqual([["gs_ab12", "app"]]);
    });

    it("a new step replaces the last without reporting it", () => {
      const { store, reports } = walkthrough();
      store.handle({ type: "companion.guide", guide: step({ stepId: "gs_cd34" }) });
      expect(reports).toEqual([]);
    });
  });

  it("holds a guide the brain drew until Polly starts saying it", () => {
    const sent: { type: string }[] = [];
    const store = createGuideStore((m) => void sent.push(m));
    store.handle({ type: "companion.guide", guide: { ...guide(), hold: true } });
    expect(sent).toHaveLength(0);
    expect(store.get().active).toBe(false);
    store.handle({ type: "companion.guide.speak" });
    expect(sent[0]).toMatchObject({ type: "companion.guide.watch" });
    expect(store.get().active).toBe(true);
  });

  it("shows a held guide anyway when Polly's voice never comes", () => {
    const store = createGuideStore(() => undefined);
    store.handle({ type: "companion.guide", guide: { ...guide(), hold: true } });
    vi.advanceTimersByTime(HOLD_MS + 1);
    expect(store.get().active).toBe(true);
  });

  it("draws from the picture's frame when the app never sends anchors", () => {
    const store = createGuideStore(() => undefined);
    store.handle({ type: "companion.guide", guide: guide({ frame: win, steps: [{ say: "x", shapes: [{ kind: "pointer", at: { x: 500, y: 500 } }] }] }) });
    vi.advanceTimersByTime(ANCHOR_WAIT_MS + 1);
    expect(store.get().items[0].resolved).toMatchObject({ gone: false, at: { x: 500, y: 400 } });
  });

  it("ignores a bad guide and anchors with no guide", () => {
    const store = createGuideStore(() => undefined);
    store.handle({ type: "companion.guide", guide: { steps: [] } });
    store.handle(anchorMsg());
    expect(store.get().active).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an element-tied shape follows the window; a locate-tied one fades with a note", () => {
    const g = guide({ frame: win, steps: [{ say: "Look.", shapes: [{ kind: "ring", at: { el: "e2" } }, { kind: "pointer", at: { x: 500, y: 500 } }] }, { say: "More words here.", shapes: [{ kind: "ring", at: { el: "e2" } }] }] });
    const { store } = setup(g);
    vi.advanceTimersByTime(MIN_STEP_MS);
    const first = store.get().items;
    expect(first.map((i) => i.resolved.gone)).toEqual([false, false]);
    store.handle(anchorMsg(150));
    const moved = store.get();
    expect(moved.items[0].resolved).toMatchObject({ gone: false, at: { x: 500, y: 220 } });
    expect(moved.items[1].resolved).toMatchObject({ gone: true, reason: "moved" });
    expect(moved.note).toBe("The window moved, so I stopped pointing.");
  });

  it("an element that disappears fades with a note", () => {
    const { store } = setup();
    store.handle(anchorMsg(0, "notes", { e2: null }));
    expect(store.get().items[0].resolved).toMatchObject({ gone: true, reason: "lost" });
    expect(store.get().note).toContain("lost");
  });

  it("Esc, a switch to another app, and the app's cancel clear at once", () => {
    for (const msg of [{ type: "companion.guide.esc" }, { type: "companion.guide.appChanged" }, { type: "companion.ptt", action: "cancel" }, anchorMsg(0, "mail")]) {
      const { store, cleared, sent } = setup();
      store.handle(msg);
      expect(store.get().active).toBe(false);
      expect(cleared).toHaveLength(1);
      expect(sent.at(-1)!.type).toBe("companion.guide.unwatch");
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("clears after 60 s idle", () => {
    const { store, cleared } = setup(guide({ mode: "walk" }));
    vi.advanceTimersByTime(IDLE_MS + 10_000); // counted from the last sign of life (the step ending)
    expect(cleared).toEqual(["idle"]);
    expect(store.get().active).toBe(false);
  });

  it("walk mode: the next step shows only after the click on the target", () => {
    const { store } = setup(guide({ mode: "walk" }));
    vi.advanceTimersByTime(60_000 / 3);
    expect(store.get().walk).toBe(true);
    const step = () => store.get().items[0].shape.kind;
    expect(step()).toBe("ring");
    // A click elsewhere does nothing; a click inside the element's frame goes on.
    store.handle({ type: "companion.guide.click", x: 20, y: 20 });
    expect(step()).toBe("ring");
    store.handle({ type: "companion.guide.click", x: 320, y: 210 });
    expect(step()).toBe("box");
  });

  it("walk mode: a focus on the target, or 'next' in voice, also goes on; a click before the shapes are up does not", () => {
    const { store } = setup(guide({ mode: "walk" }));
    // The step's two shapes are not both up yet.
    store.handle({ type: "companion.guide.click", x: 320, y: 210 });
    expect(store.get().items[0].shape.kind).toBe("ring");
    vi.advanceTimersByTime(60_000 / 3);
    store.handle({ type: "companion.guide.focus", frame: [300, 200, 100, 40] });
    expect(store.get().items[0].shape.kind).toBe("box");
    vi.advanceTimersByTime(MIN_STEP_MS);
    store.handle({ type: "companion.guide.next" });
    expect(store.get().items[0].shape.kind).toBe("circle");
  });

  it("walk mode on a located point: a click in its box advances, 'next' always does", () => {
    const g = guide({ mode: "walk", frame: win, steps: [{ say: "Here.", shapes: [{ kind: "ring", at: { x: 500, y: 500 } }] }, { say: "Then.", shapes: [{ kind: "ring", at: { el: "e2" } }] }] });
    const { store } = setup(g);
    vi.advanceTimersByTime(MIN_STEP_MS);
    store.handle({ type: "companion.guide.click", x: 700, y: 400 });
    expect(store.get().items[0].shape.at).toEqual({ x: 500, y: 500 });
    store.handle({ type: "companion.guide.click", x: 510, y: 410 });
    expect(store.get().items[0].shape.at).toEqual({ el: "e2" });
  });

  it("a new guide replaces the last and asks the app to watch again", () => {
    const { store, sent } = setup();
    store.handle({ type: "companion.guide", guide: guide({ steps: [{ say: "Fresh.", shapes: [{ kind: "ring", at: { el: "e3" } }] }] }) });
    expect(sent.filter((m) => m.type === "companion.guide.watch")).toHaveLength(2);
    expect(store.get().progress).toBeNull();
  });
});

// --- The page: hit rects and the layer --------------------------------------------------------

describe("clicks pass through everywhere outside chips", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("innerWidth", 1440);
    vi.stubGlobal("innerHeight", 900);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const run = (g: Guide) => {
    const store = createGuideStore(() => undefined);
    store.handle({ type: "companion.guide", guide: g });
    store.handle({ type: "companion.anchors", origin: [0, 0], frames: { e2: [300, 200, 100, 40], e3: [500, 200, 100, 40] }, window: [100, 100, 800, 600], app: "n" });
    vi.advanceTimersByTime(MIN_STEP_MS);
    return { store, html: renderToStaticMarkup(createElement(GuideLayer, { store })) };
  };

  it("nothing is drawn, and nothing can be hit, with no guide", () => {
    const store = createGuideStore(() => undefined);
    expect(renderToStaticMarkup(createElement(GuideLayer, { store }))).toBe("");
    expect(computeHitRects([], { w: 1440, h: 900 })).toEqual([]);
  });

  it("show mode: only an empty marker is a hit part, so every pixel passes through", () => {
    const { html } = run(guide());
    expect(html).toContain("cp-guide-svg");
    expect(html).toContain("cp-chip");
    expect(hitParts(html)).toEqual(["cp-guide-open"]);
    expect(computeHitRects([{ x: 0, y: 0, w: 0, h: 0 }], { w: 1440, h: 900 })).toEqual([]);
    expect(html).not.toContain("cp-guide-next");
  });

  it("walk mode: the caption bar with Next is the one clickable part", () => {
    const { html } = run(guide({ mode: "walk" }));
    expect(hitParts(html)).toEqual(["cp-guide-open", "cp-guide-bar has-next"]);
  });

  it("a one-step guide draws no progress bar; a three-step one does", () => {
    expect(run({ mode: "show", steps: [guide().steps[0]] }).html).not.toContain("cp-guide-progress");
    expect(run(guide()).html).toContain("cp-guide-progress");
  });

  it("the page loads the feature (collected from the register glob)", () => {
    expect(features.some((f) => f.id === "guide")).toBe(true);
    expect(collectFeatures({ "./guide/register.ts": { default: features.find((f) => f.id === "guide") } })).toHaveLength(1);
  });
});

describe("the Live socket door", () => {
  it("passes guide messages to the guide and leaves the rest to the notch", () => {
    const seen: string[] = [];
    const off = onGuideMessage((m) => void seen.push(m.type));
    expect(emitGuideMessage({ type: "companion.guide" })).toBe(true);
    expect(emitGuideMessage({ type: "companion.guide.next" })).toBe(true);
    expect(emitGuideMessage({ type: "companion.live.state" })).toBe(false);
    expect(emitGuideMessage({ type: "companion.guidebook" })).toBe(false);
    off();
    expect(seen).toEqual(["companion.guide", "companion.guide.next"]);
  });
});
