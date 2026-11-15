// Feature: office-performance-and-feel, Property 13: Label visibility and fade
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HIDDEN, type LabelState, stepLabel, wantLabel } from "../labelVisibility";

const RUNS = { numRuns: 200 };
const dtArb = fc.double({ min: 1 / 240, max: 1 / 20, noNaN: true });

describe("wantLabel", () => {
  it("is false beyond 30 m or offscreen, true otherwise", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 500, noNaN: true }), fc.boolean(), (d, inFrustum) => {
        expect(wantLabel(d, inFrustum, 30)).toBe(inFrustum && d <= 30);
      }),
      RUNS,
    );
  });
});

describe("stepLabel", () => {
  it("moves alpha monotonically to the target and reaches it in 0.15-0.3 s", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(dtArb, { minLength: 200, maxLength: 200 }), (show, dts) => {
        let s: LabelState = show ? HIDDEN : { shown: true, alpha: 1 };
        const target = show ? 1 : 0;
        let t = 0;
        let reached = -1;
        for (const dt of dts) {
          const next = stepLabel(s, show, dt, 0.2);
          if (show) expect(next.alpha).toBeGreaterThanOrEqual(s.alpha);
          else expect(next.alpha).toBeLessThanOrEqual(s.alpha);
          t += dt;
          s = next;
          if (reached < 0 && s.alpha === target) reached = t;
        }
        expect(reached).toBeGreaterThanOrEqual(0.15);
        // The frame that crosses the end of the fade may overshoot it by one frame time.
        expect(reached).toBeLessThanOrEqual(0.3);
      }),
      RUNS,
    );
  });

  it("changes nothing for a hidden label at alpha 0 that stays hidden", () => {
    fc.assert(
      fc.property(dtArb, (dt) => {
        const s: LabelState = { shown: false, alpha: 0 };
        expect(stepLabel(s, false, dt)).toBe(s);
      }),
      RUNS,
    );
  });
});
