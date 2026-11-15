// Feature: office-performance-and-feel, Property 11: Adaptive_DPR bounds and hysteresis
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DPR_HOLD_MS, DPR_MIN, DPR_STEP, initDpr, isOnTime, isOverBudget, LOWER_AFTER, RAISE_AFTER, stepDpr } from "../dprController";

const maxDpr = fc.constantFrom(1, 1.25, 1.5, 2);
const budget = fc.constantFrom(8.3, 16.6);
const windowMs = fc.double({ min: 900, max: 1200, noNaN: true });
const p95s = fc.array(fc.double({ min: 0.5, max: 80, noNaN: true }), { minLength: 1, maxLength: 120 });

describe("Adaptive_DPR", () => {
  it("starts at Max_DPR, stays in bounds, steps by 0.25, holds 2 s, and follows the streak rules", () => {
    fc.assert(
      fc.property(maxDpr, budget, p95s, fc.array(windowMs, { minLength: 120, maxLength: 120 }), (max, b, values, durations) => {
        let s = initDpr(max);
        expect(s.dpr).toBe(max);
        let high = 0;
        let low = 0;
        let sinceChange = Infinity;
        values.forEach((p, i) => {
          const before = s.dpr;
          const ms = durations[i];
          s = stepDpr(s, { windowP95: p, budget: b, windowMs: ms });
          high = isOverBudget(p, b) ? high + 1 : 0;
          low = isOnTime(p, b) ? low + 1 : 0;
          sinceChange += ms;
          expect(s.dpr).toBeGreaterThanOrEqual(DPR_MIN);
          expect(s.dpr).toBeLessThanOrEqual(max);
          if (s.dpr !== before) {
            const step = Math.abs(s.dpr - before);
            // A full step, or a shorter one that lands exactly on a bound.
            expect(step === DPR_STEP || s.dpr === DPR_MIN || s.dpr === max).toBe(true);
            expect(step).toBeLessThanOrEqual(DPR_STEP + 1e-12);
            expect(sinceChange).toBeGreaterThanOrEqual(DPR_HOLD_MS);
            if (s.dpr < before) expect(high).toBeGreaterThanOrEqual(LOWER_AFTER);
            else expect(low).toBeGreaterThanOrEqual(RAISE_AFTER);
            sinceChange = 0;
            high = 0;
            low = 0;
          }
        });
      }),
      { numRuns: 300 },
    );
  });

  it("a steady frame time changes direction at most once each way", () => {
    fc.assert(
      fc.property(maxDpr, budget, fc.double({ min: 0.5, max: 80, noNaN: true }), fc.integer({ min: 1, max: 400 }), (max, b, p, n) => {
        let s = initDpr(max);
        let ups = 0;
        let downs = 0;
        let last = 0;
        for (let i = 0; i < n; i++) {
          const before = s.dpr;
          s = stepDpr(s, { windowP95: p, budget: b, windowMs: 1000 });
          const dir = Math.sign(s.dpr - before);
          if (dir !== 0 && dir !== last) {
            if (dir > 0) ups++;
            else downs++;
            last = dir;
          }
        }
        expect(ups).toBeLessThanOrEqual(1);
        expect(downs).toBeLessThanOrEqual(1);
      }),
      { numRuns: 200 },
    );
  });

  it("a vsynced display that makes every frame keeps full resolution", () => {
    let s = initDpr(2);
    // 60 Hz with jitter: P95 just over one refresh interval, above the 16.6 ms budget itself.
    for (let i = 0; i < 300; i++) s = stepDpr(s, { windowP95: 16.9, budget: 16.6, windowMs: 1000 });
    expect(s.dpr).toBe(2);
  });

  it("after dropping frames it backs off before retrying the higher ratio", () => {
    let s = initDpr(2);
    const over = { windowP95: 33.4, budget: 16.6, windowMs: 1000 };
    const ok = { windowP95: 16.7, budget: 16.6, windowMs: 1000 };
    s = stepDpr(s, over);
    s = stepDpr(s, over);
    expect(s.dpr).toBe(1.75);
    for (let i = 0; i < 29; i++) s = stepDpr(s, ok);
    expect(s.dpr).toBe(1.75);
    for (let i = 0; i < 3; i++) s = stepDpr(s, ok);
    expect(s.dpr).toBe(2);
    // A second drop at 2 backs off twice as long.
    s = stepDpr(s, over);
    s = stepDpr(s, over);
    s = stepDpr(s, over);
    expect(s.dpr).toBe(1.75);
    for (let i = 0; i < 40; i++) s = stepDpr(s, ok);
    expect(s.dpr).toBe(1.75);
  });
});
