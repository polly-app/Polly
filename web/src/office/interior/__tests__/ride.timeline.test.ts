import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RIDE, ridePath, rideSample, tickTimes } from "../ride";
import { levelRank } from "../specialFloors";
import { entryLevels } from "../tabletEntries";

/** Office floors 1 to `n`, as the desk store reports them. */
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);


// Feature: hq-ceo-office-dollhouse-amenity, Property 9: The ride counter steps once per entry

const trip = fc
  .record({
    top: fc.integer({ min: 1, max: 25 }),
    amenity: fc.boolean(),
    a: fc.nat(),
    b: fc.nat(),
    reduce: fc.boolean(),
  })
  .map((s) => {
    // The list as the tablet shows it when the player is on `from`.
    const all = entryLevels(upTo(s.top), true, 0);
    const from = all[s.a % all.length];
    const entries = entryLevels(upTo(s.top), s.amenity, from);
    const candidates = entries.filter((l) => l !== from);
    const to = candidates[s.b % candidates.length];
    return { ...s, entries, from, to };
  });

const SAMPLES = Array.from({ length: 121 }, (_, i) => i * 0.025);

describe("ridePath", () => {
  it("is the entries strictly between from and to in the direction of travel, then to", () => {
    fc.assert(
      fc.property(trip, ({ entries, from, to }) => {
        const path = ridePath(entries, from, to);
        const up = to > from;
        const between = entries.filter((l) => (up ? l > from && l < to : l < from && l > to));
        between.sort((x, y) => (up ? x - y : y - x));
        expect(path).toEqual([...between, to]);
        expect(new Set(path).size).toBe(path.length);
        for (const l of path) expect(entries).toContain(l);
        expect(path).not.toContain(from);
        // Strictly monotone in the direction of travel.
        for (let i = 1; i < path.length; i++) expect(up ? path[i] > path[i - 1] : path[i] < path[i - 1]).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("equals the one-level steps of a plain lift for the full list [top .. 1, 0]", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 25 }), fc.nat(), fc.nat(), (top, x, y) => {
        const list = Array.from({ length: top + 1 }, (_, i) => top - i);
        const from = x % (top + 1);
        const to = y % (top + 1);
        fc.pre(from !== to);
        const step = to > from ? 1 : -1;
        expect(ridePath(list, from, to)).toEqual(Array.from({ length: Math.abs(to - from) }, (_, i) => from + step * (i + 1)));
      }),
      { numRuns: 100 },
    );
  });

  it("skips the vacant levels between the office floors and the special floors", () => {
    const list = entryLevels(upTo(3), true, 0); // [27, 26, 28, 3, 2, 1, 0]
    expect(list).toEqual([27, 26, 28, 3, 2, 1, 0]);
    expect(ridePath(list, 0, 27, levelRank)).toEqual([1, 2, 3, 28, 26, 27]);
    expect(ridePath(list, 27, 2, levelRank)).toEqual([26, 28, 3, 2]);
    expect(ridePath(entryLevels(upTo(3), false, 0), 0, 27, levelRank)).toEqual([1, 2, 3, 28, 27]);
  });
});

describe("tickTimes and rideSample", () => {
  it("has one evenly spaced tick per path element inside (0.5 s, 2.5 s)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), (n) => {
        const ticks = tickTimes(n);
        expect(ticks).toHaveLength(n);
        for (const t of ticks) {
          expect(t).toBeGreaterThan(0.5);
          expect(t).toBeLessThan(2.5);
        }
        for (let i = 1; i < n; i++) expect(ticks[i] - ticks[i - 1]).toBeCloseTo(2 / n, 9);
      }),
      { numRuns: 100 },
    );
    expect(tickTimes(0)).toEqual([]);
  });

  it("shows from, then the next path element after each tick, then to; phases in order over 3.0 s", () => {
    fc.assert(
      fc.property(trip, ({ entries, from, to, reduce }) => {
        const path = ridePath(entries, from, to);
        const ticks = tickTimes(path.length);
        expect(RIDE.duration).toBe(3.0);

        let lastPhase = -1;
        const order = ["closing", "travel", "opening", "done"] as const;
        let lastTicks = 0;
        for (const t of SAMPLES) {
          const s = rideSample(from, path, t, reduce);
          // Phase order.
          const p = order.indexOf(s.phase);
          expect(p).toBeGreaterThanOrEqual(lastPhase);
          lastPhase = p;
          expect(s.phase).toBe(t < 0.5 ? "closing" : t < 2.5 ? "travel" : t < 3.0 ? "opening" : "done");
          // The counter.
          const passed = ticks.filter((x) => t >= x).length;
          expect(s.ticks).toBe(passed);
          expect(s.counter).toBe(passed === 0 ? from : path[passed - 1]);
          expect(s.ticks).toBeGreaterThanOrEqual(lastTicks);
          lastTicks = s.ticks;
          // The doors.
          if (reduce) expect([0, 1]).toContain(s.door);
          else if (t >= 0.5 && t < 2.5) expect(s.door).toBe(0);
          expect(s.door).toBeGreaterThanOrEqual(0);
          expect(s.door).toBeLessThanOrEqual(1);
        }
        const end = rideSample(from, path, 3.0, reduce);
        expect(end.counter).toBe(to);
        expect(end.ticks).toBe(path.length);
        expect(end.door).toBe(1);
        // With motion the doors close and open smoothly (never jump).
        if (!reduce) {
          expect(rideSample(from, path, 0, false).door).toBe(1);
          expect(rideSample(from, path, 0.25, false).door).toBeCloseTo(0.5, 9);
          expect(rideSample(from, path, 2.75, false).door).toBeCloseTo(0.5, 9);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("closes and opens the doors instantly with Reduce Motion, with the same ticks", () => {
    const path = [1, 2, 3];
    for (const t of [0, 0.4, 0.5, 2.49]) expect(rideSample(0, path, t, true).door).toBe(0);
    for (const t of [2.5, 2.9, 3]) expect(rideSample(0, path, t, true).door).toBe(1);
    expect(rideSample(0, path, 1.5, true).ticks).toBe(rideSample(0, path, 1.5, false).ticks);
  });
});
