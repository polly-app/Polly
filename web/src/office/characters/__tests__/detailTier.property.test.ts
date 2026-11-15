// Feature: office-performance-and-feel, Property 12: Character tier and skeleton cadence
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createCadence, stepCadence, type Tier, tierFor } from "../detailTier";

const RUNS = { numRuns: 200 };
const tierArb = fc.constantFrom<Tier>("near", "far", "offscreen");
/** Frame times from 240 Hz down to 20 fps, in seconds. */
const dtArb = fc.double({ min: 1 / 240, max: 1 / 20, noNaN: true });

describe("tierFor", () => {
  it("is near in the frustum within 25 m, far beyond, offscreen outside", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.double({ min: 0, max: 2000, noNaN: true }), (inFrustum, d) => {
        const t = tierFor(inFrustum, d, 25);
        expect(t).toBe(!inFrustum ? "offscreen" : d <= 25 ? "near" : "far");
      }),
      RUNS,
    );
  });
});

describe("stepCadence", () => {
  it("updates every frame when near, at 10-30 Hz when far, never offscreen", () => {
    fc.assert(
      fc.property(tierArb, fc.array(dtArb, { minLength: 60, maxLength: 600 }), (tier, dts) => {
        const c = createCadence();
        c.tier = tier;
        let updates = 0;
        let time = 0;
        for (const dt of dts) {
          time += dt;
          if (stepCadence(c, tier, dt) > 0) updates++;
        }
        if (tier === "near") expect(updates).toBe(dts.length);
        if (tier === "offscreen") expect(updates).toBe(0);
        if (tier === "far") {
          // The average over the run (the first period may hold back one update).
          expect(updates).toBeGreaterThanOrEqual(Math.floor(time * 10) - 1);
          expect(updates).toBeLessThanOrEqual(Math.ceil(time * 30));
        }
      }),
      RUNS,
    );
  });

  it("keeps the animation time equal to the sum of frame deltas in every tier", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(tierArb, dtArb), { minLength: 1, maxLength: 400 }), (frames) => {
        const c = createCadence();
        let applied = 0;
        let total = 0;
        for (const [tier, dt] of frames) {
          total += dt;
          applied += stepCadence(c, tier, dt);
        }
        expect(applied + c.pending).toBeCloseTo(total, 9);
      }),
      RUNS,
    );
  });

  it("applies all pending time in the frame a character comes back on screen", () => {
    fc.assert(
      fc.property(fc.array(dtArb, { minLength: 1, maxLength: 200 }), fc.constantFrom<Tier>("near", "far"), dtArb, (hidden, back, dt) => {
        const c = createCadence();
        let total = 0;
        for (const h of hidden) {
          total += h;
          expect(stepCadence(c, "offscreen", h)).toBe(0);
        }
        expect(stepCadence(c, back, dt)).toBeCloseTo(total + dt, 9);
        expect(c.pending).toBe(0);
      }),
      RUNS,
    );
  });
});
