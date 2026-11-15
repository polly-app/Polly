import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkHqTiers, type DrawnHq } from "../specialFloors";

// Feature: hq-ceo-office-dollhouse-amenity, Property 5: The HQ tier check names exactly the values that differ
const TOP = [110.2, 159.6, 190];
const WIDTH = [34, 27.2, 20.4];
const CROWN = 5;
// 0.58 * 190 is 110.19999999999999 in floating point: the check must accept it.
const exact = (): DrawnHq => ({
  tiers: [
    { y0: 0, y1: 190 * 0.58, width: 34 },
    { y0: 190 * 0.58, y1: 190 * 0.84, width: 34 * 0.8 },
    { y0: 190 * 0.84, y1: 190, width: 34 * 0.6 },
  ],
  crown: CROWN,
});

// Each of the 7 checked values: how to change it and the words its message must contain.
const VALUES: { name: RegExp; change: (d: DrawnHq, by: number) => void }[] = [
  ...[0, 1, 2].map((i) => ({ name: new RegExp(`tier ${i} top boundary`), change: (d: DrawnHq, by: number) => void (d.tiers[i].y1 += by) })),
  ...[0, 1, 2].map((i) => ({ name: new RegExp(`tier ${i} width`), change: (d: DrawnHq, by: number) => void (d.tiers[i].width += by) })),
  { name: /crown height/, change: (d, by) => void (d.crown += by) },
];

describe("checkHqTiers", () => {
  it("accepts the numbers the HQ is drawn with", () => {
    expect(checkHqTiers(exact())).toEqual([]);
    expect(TOP.map((v, i) => Math.abs(exact().tiers[i].y1 - v) < 1e-6)).toEqual([true, true, true]);
    expect(WIDTH.map((v, i) => Math.abs(exact().tiers[i].width - v) < 1e-6)).toEqual([true, true, true]);
  });

  it("names exactly the one value that differs", () => {
    const delta = fc.double({ min: 1e-3, max: 100, noNaN: true }).chain((m) => fc.constantFrom(m, -m));
    fc.assert(
      fc.property(fc.integer({ min: 0, max: VALUES.length - 1 }), delta, (which, by) => {
        const drawn = exact();
        VALUES[which].change(drawn, by);
        const messages = checkHqTiers(drawn);
        expect(messages).toHaveLength(1);
        expect(messages[0]).toMatch(VALUES[which].name);
      }),
      { numRuns: 100 },
    );
  });

  it("returns one message per differing value when several differ", () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 0, max: VALUES.length - 1 }), { minLength: 2 }), (which) => {
        const drawn = exact();
        for (const w of which) VALUES[w].change(drawn, 0.5);
        const messages = checkHqTiers(drawn);
        expect(messages).toHaveLength(which.length);
        for (const w of which) expect(messages.some((m) => VALUES[w].name.test(m))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("ignores differences below the 1e-6 tolerance", () => {
    const drawn = exact();
    drawn.tiers[1].y1 += 5e-7;
    drawn.crown -= 5e-7;
    expect(checkHqTiers(drawn)).toEqual([]);
  });
});
