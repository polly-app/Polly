// Feature: office-performance-and-feel, Property 7: Crossfade weights
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bayer4, ditherCode, ditherKeeps, type Lod, selectLod } from "../lodSelect";

const bands = fc.record({
  near: fc.constant(25),
  far: fc.double({ min: 40, max: 200, noNaN: true }),
  band: fc.double({ min: 2, max: 6, noNaN: true }),
  hysteresis: fc.double({ min: 0.5, max: 1, noNaN: true }),
});

/** Weight of the upper level of the band, as drawn, whatever level is held. */
function upperWeight(d: number, held: Lod, b: Parameters<typeof selectLod>[2]) {
  const p = selectLod(d, held, b);
  if (p.nextLod === p.lod) return null;
  return p.lod > p.nextLod ? p.fade : 1 - p.fade;
}

describe("Property 7: crossfade weights", () => {
  it("weights sum to 1, depend on distance only, span at least 2 m and are monotonic", () => {
    fc.assert(
      fc.property(bands, fc.constantFrom<0 | 1>(0, 1), fc.double({ min: 0.001, max: 0.999, noNaN: true }), fc.double({ min: 0.001, max: 0.999, noNaN: true }), (b, k, u1, u2) => {
        const w = Math.max(b.band, 2 * b.hysteresis);
        expect(w).toBeGreaterThanOrEqual(2);
        const start = k === 0 ? b.near : Math.max(b.far, b.near + w);
        const [lo, hi] = [Math.min(u1, u2), Math.max(u1, u2)];
        const da = start + lo * w;
        const db = start + hi * w;
        for (const held of [k, k + 1] as Lod[]) {
          const p = selectLod(da, held, b);
          // Held level and the other one of this band.
          expect([k, k + 1]).toContain(p.lod);
          expect(p.nextLod).toBe(p.lod === k ? k + 1 : k);
          expect(p.fade).toBeGreaterThanOrEqual(0);
          expect(p.fade).toBeLessThanOrEqual(1);
        }
        // Same drawn weights whichever level is held (no pop when the held level flips).
        const wa0 = upperWeight(da, k as Lod, b)!;
        const wa1 = upperWeight(da, (k + 1) as Lod, b)!;
        expect(wa0).toBeCloseTo(wa1, 9);
        // Monotonic: the upper level only gains weight with distance.
        expect(upperWeight(db, k as Lod, b)!).toBeGreaterThanOrEqual(wa0 - 1e-12);
      }),
      { numRuns: 300 },
    );
  });

  it("the two dithered copies cover every pixel exactly once", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom<0 | 1>(0, 1), (wLow, k) => {
        const low = k as Lod;
        const high = (k + 1) as Lod;
        const cl = ditherCode(low, high, wLow);
        const ch = ditherCode(high, low, 1 - wLow);
        let kept = 0;
        for (let y = 0; y < 4; y++)
          for (let x = 0; x < 4; x++) {
            const b = bayer4(x, y);
            const a = ditherKeeps(cl, b);
            const c = ditherKeeps(ch, b);
            expect(a !== c || (wLow >= 1 && a) || (wLow <= 0 && c)).toBe(true);
            if (a) kept++;
          }
        // The lower copy keeps a share of pixels matching its weight (to a 16th).
        expect(Math.abs(kept / 16 - wLow)).toBeLessThanOrEqual(1 / 16 + 1e-9);
      }),
      { numRuns: 200 },
    );
  });
});
