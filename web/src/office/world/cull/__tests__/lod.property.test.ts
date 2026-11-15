// Feature: office-performance-and-feel, Property 6: LOD by distance with hysteresis
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Lod, type LodBands, selectLod } from "../lodSelect";

const bands = fc.record({
  near: fc.constant(25),
  far: fc.double({ min: 40, max: 200, noNaN: true }),
  band: fc.double({ min: 2, max: 6, noNaN: true }),
  hysteresis: fc.double({ min: 0.5, max: 1, noNaN: true }),
});
const lod = fc.constantFrom<Lod>(0, 1, 2);

/** Centre and half-width of the hysteresis band of boundary k (see lodSelect.ts). */
function centre(b: LodBands, k: 0 | 1) {
  const w = Math.max(b.band, 2 * b.hysteresis);
  const start = k === 0 ? b.near : Math.max(b.far, b.near + w);
  return start + w / 2;
}

describe("Property 6: LOD by distance with hysteresis", () => {
  it("is LOD0 inside the Near_Zone and never LOD0 beyond Near_Zone plus the band", () => {
    fc.assert(
      fc.property(bands, lod, fc.double({ min: 0, max: 400, noNaN: true }), (b, prev, d) => {
        const pick = selectLod(d, prev, b);
        const w = Math.max(b.band, 2 * b.hysteresis);
        if (d < b.near) {
          expect(pick.lod).toBe(0);
          expect(pick.fade).toBe(1);
          expect(pick.nextLod).toBe(0);
        }
        if (d > b.near + w) expect(pick.lod).not.toBe(0);
        // Whatever the held level, nothing but LOD0 is drawn inside the Near_Zone.
        if (d > centre(b, 1) + b.hysteresis) expect(pick.lod).toBe(2);
      }),
      { numRuns: 300 },
    );
  });

  it("holds the level while the distance stays within the hysteresis band of a boundary", () => {
    fc.assert(
      fc.property(
        bands,
        fc.constantFrom<0 | 1>(0, 1),
        fc.double({ min: 0, max: 400, noNaN: true }),
        fc.array(fc.double({ min: -0.999, max: 0.999, noNaN: true }), { minLength: 1, maxLength: 60 }),
        (b, k, start, offsets) => {
          // Arrive from anywhere, then oscillate with amplitude below the hysteresis.
          let held = selectLod(start, 0, b).lod;
          held = selectLod(start, held, b).lod;
          const c = centre(b, k);
          let entered: Lod | null = null;
          let changes = 0;
          let last: Lod = held;
          for (const o of offsets) {
            const d = c + o * b.hysteresis;
            const pick = selectLod(d, last, b);
            if (entered === null) entered = pick.lod;
            else expect(pick.lod).toBe(entered);
            if (pick.lod !== last) changes++;
            last = pick.lod;
          }
          expect(changes).toBeLessThanOrEqual(1);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("settles on the distance's level outside every band, from any previous level", () => {
    fc.assert(
      fc.property(bands, lod, fc.double({ min: 0, max: 400, noNaN: true }), (b, prev, d) => {
        const w = Math.max(b.band, 2 * b.hysteresis);
        const c0 = centre(b, 0);
        const c1 = centre(b, 1);
        const pick = selectLod(d, prev, b);
        if (d < c0 - w / 2) expect(pick.lod).toBe(0);
        else if (d > c0 + w / 2 && d < c1 - w / 2) expect(pick.lod).toBe(1);
        else if (d > c1 + w / 2) expect(pick.lod).toBe(2);
      }),
      { numRuns: 300 },
    );
  });
});
