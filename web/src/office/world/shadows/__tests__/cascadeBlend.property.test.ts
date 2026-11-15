// Feature: office-performance-and-feel, Property 9: Cascade skip and blend
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CASCADE, cascadeBlend, cascadeNeedsRender, fitCascade } from "../cascadeFit";

const pos = fc.record({
  x: fc.double({ min: -300, max: 300, noNaN: true }),
  y: fc.double({ min: 0, max: 60, noNaN: true }),
  z: fc.double({ min: -300, max: 300, noNaN: true }),
});
const SUN = { x: 0.42, y: 0.88, z: 0.21 };

describe("Property 9: cascade skip and blend", () => {
  it("skips only when the snapped fit is unchanged and nothing dynamic moved", () => {
    fc.assert(
      fc.property(pos, pos, fc.boolean(), (a, b, moved) => {
        const fa = fitCascade(a, a, SUN, CASCADE);
        const fb = fitCascade(b, b, SUN, CASCADE);
        const same = fa.centerLs.x === fb.centerLs.x && fa.centerLs.y === fb.centerLs.y && fa.halfExtent === fb.halfExtent;
        expect(cascadeNeedsRender(fa, fb, moved)).toBe(moved || !same);
        expect(cascadeNeedsRender(fa, fa, false)).toBe(false);
        expect(cascadeNeedsRender(null, fb, false)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("blends from 1 inside the band to 0 at the edge, continuously and monotonically", () => {
    expect(CASCADE.band).toBeGreaterThanOrEqual(2);
    fc.assert(
      fc.property(fc.double({ min: -10, max: 10, noNaN: true }), fc.double({ min: 0, max: 0.01, noNaN: true }), (d, step) => {
        const band = CASCADE.band;
        const w = cascadeBlend(d, band);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        if (d >= band) expect(w).toBe(1);
        if (d <= 0) expect(w).toBe(0);
        const w2 = cascadeBlend(d + step, band);
        expect(w2).toBeGreaterThanOrEqual(w);
        // Smoothstep slope is at most 1.5 / band: continuous.
        expect(w2 - w).toBeLessThanOrEqual((1.5 / band) * step + 1e-12);
      }),
      { numRuns: 300 },
    );
  });
});
