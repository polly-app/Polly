import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { GLASS_DIAG, GLASS_HALF } from "../dimensions";
import { PLATES, plateFor } from "../specialFloors";

// Feature: hq-ceo-office-dollhouse-amenity, Property 2: plateFor returns the right plate
describe("plateFor", () => {
  it("returns Plate_0 for 0 to 25, Plate_1 for 26 and Plate_2 for 27", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), (L) => {
        const expected = L === 26 ? PLATES[1] : L === 27 ? PLATES[2] : PLATES[0];
        expect(plateFor(L)).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });

  it("gives every plate consistent octagon numbers", () => {
    for (const p of PLATES) {
      expect(p.diag).toBeCloseTo(2 * p.half - p.chamfer, 9);
      expect(p.radius).toBeCloseTo(Math.hypot(p.half, p.half - p.chamfer), 9);
    }
    expect(PLATES[0].half).toBe(GLASS_HALF);
    expect(PLATES[0].diag).toBe(GLASS_DIAG);
  });

  it("throws RangeError for anything but an integer in 0..27", () => {
    const bad = fc.oneof(
      fc.integer({ max: -1 }),
      fc.integer({ min: 28 }),
      fc.double().filter((d) => !Number.isInteger(d)),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    fc.assert(
      fc.property(bad, (L) => {
        expect(() => plateFor(L)).toThrow(RangeError);
      }),
      { numRuns: 100 },
    );
  });
});
