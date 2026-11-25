import { describe, expect, it } from "vitest";
import { ceilingY, clearHeight, floorY, GLASS_DIAG, GLASS_HALF } from "../dimensions";
import { clearHeight as shellClearHeight } from "../shell";
import { AMENITY_LEVEL, CEO_LEVEL, PLATES } from "../specialFloors";

describe("plate and height constants", () => {
  it("keeps PLATES[0] equal to GLASS_HALF and GLASS_DIAG", () => {
    expect(PLATES[0].half).toBe(GLASS_HALF);
    expect(PLATES[0].diag).toBe(GLASS_DIAG);
    expect(PLATES[0].chamfer).toBe(7);
  });

  it("has the three radii of the design", () => {
    expect(PLATES[0].radius).toBeCloseTo(19.72, 2);
    expect(PLATES[1].radius).toBeCloseTo(15.83, 2);
    expect(PLATES[2].radius).toBeCloseTo(11.94, 2);
  });

  it("covers the tiers 0 to 110.2, 110.2 to 159.6 and 159.6 to 190 m", () => {
    expect(PLATES.map((p) => [p.y0, p.y1])).toEqual([[0, 110.2], [110.2, 159.6], [159.6, 190]]);
    expect(PLATES.map((p) => p.half * 2)).toEqual([34, 27.2, 20.4]);
  });

  it("puts the Amenity floor and the CEO office where the design says", () => {
    // The Game Room is drawn in storey 25, the office plate's top storey.
    expect(floorY(AMENITY_LEVEL, 0)).toBeCloseTo(floorY(25, 0), 9);
    expect(ceilingY(AMENITY_LEVEL, 0)).toBeCloseTo(ceilingY(25, 0), 9);
    expect(floorY(CEO_LEVEL, 0)).toBeCloseTo(161.28, 2);
    expect(ceilingY(CEO_LEVEL, 0)).toBeCloseTo(164.84, 2);
  });

  it("offsets both by baseY", () => {
    expect(floorY(CEO_LEVEL, 30) - floorY(CEO_LEVEL, 0)).toBeCloseTo(30, 9);
    expect(ceilingY(AMENITY_LEVEL, 30) - ceilingY(AMENITY_LEVEL, 0)).toBeCloseTo(30, 9);
  });

  it("gives clearHeight the same value from dimensions and shell", () => {
    for (const level of [0, 1, 13, 25, AMENITY_LEVEL, CEO_LEVEL]) {
      expect(shellClearHeight(level)).toBe(clearHeight(level));
    }
    expect(clearHeight(0)).toBeCloseTo(6.98, 9);
    expect(clearHeight(CEO_LEVEL)).toBeCloseTo(3.56, 2);
  });
});
