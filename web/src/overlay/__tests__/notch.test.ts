import { describe, expect, it } from "vitest";
import { collectFeatures, features } from "../features";
import { initialNotch, reduceNotch, barVisible, bodyOpen, type NotchEvent } from "../notch/reducer";
import { computeHitRects, createHitRectReporter, pointInRects, sameRects } from "../notch/hitRects";
import { barRect, dissolveCells, dissolveMask, foldedInset, notchRect } from "../notch/shape";
import { BAYER4, covered, ditherRGBA, levelCells, threshold } from "../notch/dither";
import { DEMO_TURN, DEMO_MOMENTS, playDemo, stateAt } from "../demo/demo";

const run = (events: NotchEvent[], from = initialNotch) => events.reduce(reduceNotch, from);
const down: NotchEvent = { type: "companion.ptt", action: "down" };
const up: NotchEvent = { type: "companion.ptt", action: "up" };
const cancel: NotchEvent = { type: "companion.ptt", action: "cancel" };
const live = (state: "listening" | "thinking" | "speaking"): NotchEvent => ({ type: "companion.live.state", state });

describe("notch reducer", () => {
  it("starts idle and shows nothing", () => {
    expect(initialNotch.phase).toBe("idle");
    expect(barVisible(initialNotch)).toBe(false);
  });

  it("walks idle > listening > thinking > speaking > idle", () => {
    let s = run([down]);
    expect(s.phase).toBe("listening");
    expect(bodyOpen(s)).toBe(true);
    s = run([up], s);
    expect(s.phase).toBe("thinking");
    s = run([live("speaking"), { type: "companion.live.transcript", role: "voice", text: "Hi" }], s);
    expect(s.phase).toBe("speaking");
    expect(s.captions.lines).toEqual([{ role: "polly", text: "Hi" }]);
    s = run([{ type: "companion.live.closed" }], s);
    expect(s.phase).toBe("idle");
    expect(barVisible(s)).toBe(false);
  });

  it("key-up outside listening changes nothing", () => {
    expect(run([up])).toEqual(initialNotch);
    const s = run([down, up, live("speaking")]);
    expect(run([up], s)).toBe(s);
  });

  it("cancel goes idle and ignores the late events of that turn", () => {
    const s = run([down, up, cancel, live("speaking"), { type: "companion.live.transcript", role: "voice", text: "late" }, { type: "companion.live.step", text: "late" }]);
    expect(s.phase).toBe("idle");
    expect(s.captions.lines).toEqual([]);
    // the next key-down starts clean
    expect(run([down], s).phase).toBe("listening");
    expect(run([down], s).cancelled).toBe(false);
  });

  it("survives rapid state changes (down, up, down, cancel, down)", () => {
    const s = run([down, up, down, cancel, down, live("thinking"), live("speaking"), live("thinking")]);
    expect(s.phase).toBe("thinking");
    expect(s.captions.lines).toEqual([]);
  });

  it("fold during speaking hides the body, keeps the word, and a new turn opens it again", () => {
    let s = run([down, up, live("speaking"), { type: "companion.live.transcript", role: "voice", text: "Hello" }]);
    expect(bodyOpen(s)).toBe(true);
    s = run([{ type: "notch.fold" }], s);
    expect(s.phase).toBe("speaking");
    expect(barVisible(s)).toBe(true);
    expect(bodyOpen(s)).toBe(false);
    // more speech does not reopen it
    s = run([{ type: "companion.live.transcript", role: "voice", text: " more" }], s);
    expect(bodyOpen(s)).toBe(false);
    expect(run([down], s).folded).toBe(false);
  });

  it("an error shows one line, then fold clears it", () => {
    let s = run([down, { type: "companion.live.error", code: "no-key", message: "Add a Gemini key in Settings" }]);
    expect(s.phase).toBe("idle");
    expect(barVisible(s)).toBe(true);
    expect(bodyOpen(s)).toBe(true);
    s = run([{ type: "notch.fold" }], s);
    expect(barVisible(s)).toBe(false);
  });

  it("Looking shows over any phase and gives it back", () => {
    let s = run([down, up, { type: "companion.looking", on: true }]);
    expect(s.phase).toBe("looking");
    // a Live state while looking is remembered, not shown
    s = run([live("speaking")], s);
    expect(s.phase).toBe("looking");
    s = run([{ type: "companion.looking", on: false }], s);
    expect(s.phase).toBe("speaking");
    // looking from idle returns to idle; looking off twice is harmless
    s = run([{ type: "companion.looking", on: true }, { type: "companion.looking", on: false }, { type: "companion.looking", on: false }]);
    expect(s.phase).toBe("idle");
  });

  it("clamps the voice level", () => {
    expect(run([{ type: "companion.level", level: 7 }]).level).toBe(1);
    expect(run([{ type: "companion.level", level: -1 }]).level).toBe(0);
    expect(run([{ type: "companion.level", level: NaN }]).level).toBe(0);
  });

  it("the demo turn ends where it began and passes through every word", () => {
    expect(stateAt(DEMO_MOMENTS.listening).phase).toBe("listening");
    expect(stateAt(DEMO_MOMENTS.thinking).phase).toBe("thinking");
    expect(stateAt(DEMO_MOMENTS.speaking).phase).toBe("speaking");
    expect(stateAt(DEMO_MOMENTS.closed).phase).toBe("idle");
    expect(barVisible(stateAt(DEMO_MOMENTS.closed))).toBe(false);
  });

  it("playDemo schedules every step and cancels them", () => {
    const set: number[] = [];
    const cleared: unknown[] = [];
    const seen: NotchEvent[] = [];
    const stop = playDemo((e) => seen.push(e), { set: (fn, ms) => (set.push(ms), fn(), ms), clear: (id) => cleared.push(id) });
    expect(seen).toHaveLength(DEMO_TURN.length);
    stop();
    expect(cleared).toHaveLength(DEMO_TURN.length);
  });
});

describe("notch after a reply", () => {
  const turn = (events: NotchEvent[]) => events.reduce(reduceNotch, initialNotch);
  const reply: NotchEvent[] = [
    { type: "companion.ptt", action: "down" },
    { type: "companion.ptt", action: "up" },
    { type: "companion.live.transcript", role: "voice", text: "Done." },
  ];
  it("the backend's listening after a reply is idle, and the answer stays until it folds", () => {
    const s = turn([...reply, { type: "companion.live.state", state: "listening" }]);
    expect(s.phase).toBe("idle");
    expect(s.after).toBe(true);
    expect(barVisible(s)).toBe(true);
    expect(bodyOpen(s)).toBe(true);
    const folded = reduceNotch(s, { type: "notch.fold" });
    expect(barVisible(folded)).toBe(false);
  });
  it("working shows while a background tool runs, and a late step brings the notch back", () => {
    expect(turn([...reply, { type: "companion.live.state", state: "working" }]).phase).toBe("working");
    const idle = turn([...reply, { type: "companion.live.state", state: "idle" }, { type: "notch.fold" }]);
    const back = reduceNotch(idle, { type: "companion.live.step", text: "Saving the note" });
    expect(back.phase).toBe("working");
    expect(barVisible(back)).toBe(true);
  });
  it("the voice bar shows only while the key is held", () => {
    const s = turn([{ type: "companion.ptt", action: "down" }]);
    expect(bodyOpen(s)).toBe(true);
    expect(s.held).toBe(true);
  });
});

describe("hit rects", () => {
  const page = { w: 1000, h: 600 };
  it("idle reports nothing, so every click passes through", () => {
    expect(computeHitRects([], page)).toEqual([]);
  });
  it("rounds outward, clamps to the page, drops empty and repeated rects", () => {
    const rects = computeHitRects(
      [
        { x: 10.4, y: 0, w: 100.2, h: 31.5 },
        { x: 10.4, y: 0, w: 100.2, h: 31.5 },
        { x: 5, y: 5, w: 0, h: 10 },
        { x: -20, y: 590, w: 50, h: 50 },
        { x: NaN, y: 0, w: 1, h: 1 },
        { x: 2000, y: 0, w: 10, h: 10 },
      ],
      page,
    );
    expect(rects).toEqual([
      { x: 10, y: 0, w: 101, h: 32 },
      { x: 0, y: 590, w: 30, h: 10 },
    ]);
  });
  it("matches the visible bar: a point inside is hit, beside it is not", () => {
    const bar = barRect({ w: 185, h: 32 }, 1000);
    const rects = computeHitRects([bar], page);
    expect(pointInRects(500, 10, rects)).toBe(true);
    expect(pointInRects(bar.x - 1, 10, rects)).toBe(false);
    expect(pointInRects(500, 40, rects)).toBe(false);
  });
  it("the reporter sends the first list (even empty) and then only changes", () => {
    const sent: unknown[] = [];
    const report = createHitRectReporter((m) => sent.push(m));
    report([]);
    report([]);
    report([{ x: 1, y: 1, w: 2, h: 2 }]);
    report([{ x: 1, y: 1, w: 2, h: 2 }]);
    report([]);
    expect(sent).toHaveLength(3);
    expect(sameRects([], [])).toBe(true);
  });
});

describe("shape", () => {
  it("the bar is centred on the notch with a wing each side, and the notch sits inside it", () => {
    const bar = barRect({ w: 185, h: 32 }, 1000);
    const n = notchRect({ w: 185, h: 32 }, 1000);
    expect(Math.abs(bar.x + bar.w / 2 - 500)).toBeLessThanOrEqual(0.5);
    expect(n.x).toBeGreaterThan(bar.x);
    const inset = foldedInset({ w: 185, h: 32 }, 1000);
    expect(Math.abs(inset.left - inset.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.w - inset.left - inset.right - 185)).toBeLessThanOrEqual(1);
  });
  it("never wider than the page", () => {
    expect(barRect({ w: 185, h: 32 }, 200).w).toBe(200);
  });
  it("dissolve steps fill in: more cells at each step, all at the end, none at the start", () => {
    const n = [0, 0.25, 0.5, 0.75, 1].map((c) => dissolveCells(c).filter(Boolean).length);
    expect(n).toEqual([0, 4, 8, 12, 16]);
    expect(dissolveMask(0.5)).toBe(dissolveMask(0.5));
  });
});

describe("dither", () => {
  it("the Bayer matrix holds 0..15 once each", () => {
    expect([...BAYER4.flat()].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(threshold(0, 0)).toBeCloseTo(0.5 / 16);
    expect(covered(0, 0, 0)).toBe(false);
    expect(covered(3, 3, 1)).toBe(true);
  });
  it("gives fixed pixels for a fixed input", () => {
    // An 8 x 4 mid-grey, fully opaque, to black and white.
    const data = new Uint8ClampedArray(8 * 4 * 4);
    for (let i = 0; i < data.length; i += 4) data.set([128, 128, 128, 255], i);
    const out = ditherRGBA(data, 8, 4, [[0, 0, 0], [255, 255, 255]], 255);
    const rows = [0, 1, 2, 3].map((y) => Array.from({ length: 8 }, (_, x) => (out[(y * 8 + x) * 4] === 255 ? "#" : ".")).join(""));
    expect(rows).toEqual([".#.#.#.#", "#.#.#.#.", ".#.#.#.#", "#.#.#.#."]);
    expect(ditherRGBA(data, 8, 4, [[0, 0, 0], [255, 255, 255]], 255)).toEqual(out);
  });
  it("makes alpha hard: transparent stays transparent, opaque becomes 255", () => {
    const data = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 255]);
    const out = ditherRGBA(data, 2, 1, [[255, 255, 255]]);
    expect([out[3], out[7]]).toEqual([0, 255]);
  });
  it("the level bar fills left to right and clamps", () => {
    expect(levelCells(0, 8).some(Boolean)).toBe(false);
    expect(levelCells(1, 8).every(Boolean)).toBe(true);
    expect(levelCells(5, 8).every(Boolean)).toBe(true);
    expect(levelCells(NaN, 8).some(Boolean)).toBe(false);
    const half = levelCells(0.5, 8);
    expect(half.slice(0, 4).every(Boolean)).toBe(true);
    expect(half.slice(5).some(Boolean)).toBe(false);
  });
});

describe("features registry", () => {
  const modules = import.meta.glob("./fixtures/*/register.ts", { eager: true }) as Record<string, unknown>;
  it("loads every register.ts the glob finds, in path order", () => {
    expect(collectFeatures(modules).map((f) => f.id)).toEqual(["alpha", "beta"]);
  });
  it("skips a module with no feature", () => {
    expect(collectFeatures({ "./x/register.ts": {}, "./y/register.ts": { default: { id: "y" } } }).map((f) => f.id)).toEqual(["y"]);
  });
  it("the real registry is a list (no feature folder has a register.ts yet)", () => {
    expect(Array.isArray(features)).toBe(true);
  });
});
