// Feature: office-performance-and-feel, Property 1: P95 and display rate over the window
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { displayRate, frameBudget, p95, RingBuffer } from "../frameStats";

const frameTime = fc.double({ min: 0.5, max: 500, noNaN: true, noDefaultInfinity: true });

function nearestRank(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(Math.ceil(p * s.length), 1) - 1];
}
function med(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

describe("frame statistics", () => {
  it("p95 and display rate cover exactly the last 120 frames", () => {
    fc.assert(
      fc.property(fc.array(frameTime, { minLength: 1, maxLength: 400 }), (times) => {
        const ring = new RingBuffer(120);
        times.forEach((t) => ring.push(t));
        const window = times.slice(-120);
        const values = Array.from(ring.values());
        expect(values).toEqual(window);
        expect(p95(ring.values())).toBe(nearestRank(window, 0.95));
        expect(displayRate(ring.values())).toBeCloseTo(1000 / med(window), 9);
      }),
      { numRuns: 200 },
    );
  });

  it("empty windows give 0", () => {
    expect(p95([])).toBe(0);
    expect(displayRate([])).toBe(0);
  });

  it("frame budget is 8.3 ms at 90 Hz and above, 16.6 ms below", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 400, noNaN: true }), (rate) => {
        expect(frameBudget(rate)).toBe(rate >= 90 ? 8.3 : 16.6);
      }),
      { numRuns: 100 },
    );
  });
});
