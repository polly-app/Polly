import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ceilingY, floorY } from "../dimensions";
import { plateFor, rowStart, slabRow } from "../specialFloors";
import { HQ_GRID } from "../../world/hqGrid";

// Feature: hq-ceo-office-dollhouse-amenity, Property 1: Special slabs sit on the facade grid and inside their plate
describe("special slabs", () => {
  const { lobbyH, floorH, slab } = HQ_GRID;
  const level = fc.integer({ min: 1, max: 27 });

  it("puts every slab on the facade grid", () => {
    fc.assert(
      fc.property(level, (L) => {
        const rows = (floorY(L, 0) - slab - lobbyH) / floorH;
        expect(Math.abs(rows - Math.round(rows))).toBeLessThan(1e-9);
      }),
      { numRuns: 100 },
    );
  });

  it("has a clear height of floorH - slab", () => {
    fc.assert(
      fc.property(level, fc.double({ min: -50, max: 50, noNaN: true }), (L, baseY) => {
        expect(Math.abs(ceilingY(L, baseY) - floorY(L, baseY) - (floorH - slab))).toBeLessThan(0.01);
      }),
      { numRuns: 100 },
    );
  });

  it("keeps the floor and the ceiling inside the plate tier (and 5 m under the top for the crown)", () => {
    fc.assert(
      fc.property(level, (L) => {
        const plate = plateFor(L);
        expect(floorY(L, 0)).toBeGreaterThanOrEqual(plate.y0);
        const limit = L === 27 ? plate.y1 - 5 : plate.y1;
        expect(ceilingY(L, 0)).toBeLessThanOrEqual(limit + 1e-9);
      }),
      { numRuns: 100 },
    );
  });

  it("gives levels 1 to 25 the numbers they had before", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 25 }), (L) => {
        expect(floorY(L, 0)).toBeCloseTo(7 + (L - 1) * floorH + slab, 9);
        expect(ceilingY(L, 0)).toBeCloseTo(7 + L * floorH, 9);
      }),
      { numRuns: 100 },
    );
  });

  it("draws the Game Room in the office plate's top storey", () => {
    expect(slabRow(26)).toBe(slabRow(25));
    expect(rowStart(26)).toBe(rowStart(25));
  });

  it("puts level 27 on the lowest row start at or above its plate", () => {
    fc.assert(
      fc.property(fc.constantFrom(27), (L) => {
        const { y0 } = plateFor(L);
        const lowest = Math.ceil((y0 - lobbyH) / floorH - 1e-6);
        expect(slabRow(L)).toBe(lowest);
        expect(rowStart(L)).toBeGreaterThanOrEqual(y0 - 1e-6);
        expect(rowStart(L) - floorH).toBeLessThan(y0 - 1e-6);
      }),
      { numRuns: 100 },
    );
  });
});
