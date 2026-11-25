import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layoutFor } from "../layouts";
import { GLASS_FRAME, mullionOffsets, partitionGeometry } from "../shellGeometry";

// Feature: hq-interior-redesign, Requirement 3: every partition is glass, with slim mullions.

describe("glass partitions", () => {
  it("leaves no solid partition on any level and seed", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), fc.integer({ min: 0, max: 9999 }), (level, seed) => {
        const layout = layoutFor(level, seed);
        for (const b of layout.walkable.blockers) if (b.partition) expect(b.glass).toBe(true);
        expect(partitionGeometry(layout).solid).toBeNull();
      }),
      { numRuns: 40 },
    );
  });

  it("puts a mullion at both ends and never more than 1.5 m apart", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.2, max: 20, noNaN: true }), (len) => {
        const o = mullionOffsets(len);
        expect(o[0]).toBeCloseTo(-len / 2, 9);
        expect(o[o.length - 1]).toBeCloseTo(len / 2, 9);
        for (let i = 1; i < o.length; i++) expect(o[i] - o[i - 1]).toBeLessThanOrEqual(GLASS_FRAME.maxSpan + 1e-9);
      }),
    );
  });

  it("draws panes, frames and frosted bands for the CEO office's meeting room", () => {
    const g = partitionGeometry(layoutFor(27, 0));
    expect(g.glass).not.toBeNull();
    expect(g.frame).not.toBeNull();
    expect(g.frost).not.toBeNull();
  });
});
