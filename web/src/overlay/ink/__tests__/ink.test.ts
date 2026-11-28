import { describe, expect, it, vi } from "vitest";
import { createInkStore, FADE_MS, HOLD_MS, reduceInk, smoothPath, strokeLength, type InkView } from "../store";

const off: InkView = { phase: "off", strokes: [], length: 0 };
const pts = (...xy: number[][]) => ({ type: "companion.ink", action: "points", points: xy.map(([x, y, s]) => ({ x, y, s })) });

describe("the user's ink", () => {
  it("starts empty, gathers points by stroke, and measures them", () => {
    let v = reduceInk(off, { type: "companion.ink", action: "start" })!;
    expect(v.phase).toBe("live");
    v = reduceInk(v, pts([0, 0, 0], [30, 40, 0], [100, 100, 1], [100, 110, 1]))!;
    expect(v.strokes).toHaveLength(2);
    expect(v.length).toBe(60);
    expect(strokeLength(v.strokes)).toBe(60);
  });

  it("drops points that are not numbers and ignores other messages", () => {
    const v = reduceInk({ phase: "live", strokes: [], length: 0 }, { type: "companion.ink", action: "points", points: [{ x: "a", y: 1 }, { x: 1, y: Infinity }, { x: 2, y: 3 }] })!;
    expect(v.strokes.flat()).toEqual([{ x: 2, y: 3 }]);
    expect(reduceInk(v, { type: "companion.ptt", action: "up" })).toBeNull();
  });

  it("keeps marks after the keys go up only when the app says they count", () => {
    const live = reduceInk(reduceInk(off, { type: "companion.ink", action: "start" })!, pts([0, 0, 0], [80, 0, 0]))!;
    expect(reduceInk(live, { type: "companion.ink", action: "end", marked: true })!.phase).toBe("fading");
    expect(reduceInk(live, { type: "companion.ink", action: "end", marked: false })!.phase).toBe("off");
    expect(reduceInk(live, { type: "companion.ink", action: "clear" })!.phase).toBe("off");
  });

  it("fades out by itself, and a new hold starts clean", () => {
    vi.useFakeTimers();
    const store = createInkStore();
    store.handle({ type: "companion.ink", action: "start" });
    store.handle(pts([0, 0, 0], [80, 0, 0]));
    store.handle({ type: "companion.ink", action: "end", marked: true });
    expect(store.get().phase).toBe("fading");
    vi.advanceTimersByTime(HOLD_MS + FADE_MS);
    expect(store.get().phase).toBe("off");
    store.handle({ type: "companion.ink", action: "start" });
    expect(store.get()).toEqual({ phase: "live", strokes: [], length: 0 });
    vi.useRealTimers();
  });

  it("draws a smooth path through the points", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe("M0.0,0.0 L10.0,0.0");
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }])).toBe("M0.0,0.0 Q10.0,0.0 15.0,5.0 L20.0,10.0");
  });
});
