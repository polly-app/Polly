import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BLOB_FADE_S, stepBlobWeight } from "../blobWeight";

describe("blob shadow crossfade", () => {
  it("takes at least 0.3 s to cross fully and never overshoots", () => {
    expect(BLOB_FADE_S).toBeGreaterThanOrEqual(0.3);
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 0.1, noNaN: true }), { minLength: 1, maxLength: 200 }), fc.constantFrom(0, 1), (dts, target) => {
        let w = 1 - target;
        let t = 0;
        for (const dt of dts) {
          const next = stepBlobWeight(w, target, dt);
          expect(Math.abs(next - w)).toBeLessThanOrEqual(dt / BLOB_FADE_S + 1e-12);
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThanOrEqual(1);
          w = next;
          t += dt;
          if (w === target) break;
        }
        if (w === target) expect(t).toBeGreaterThanOrEqual(0.3 - 1e-9);
      }),
      { numRuns: 200 },
    );
  });
});
