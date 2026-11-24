import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tabletEntries } from "../tabletEntries";

/** Office floors 1 to `n`, as the desk store reports them. */
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);


// Feature: hq-ceo-office-dollhouse-amenity, Property 7: The tablet lists the floors in order, with the Amenity rule and no badge on special floors

const labels = fc.array(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 29, maxLength: 29 });

const scenario = fc
  .record({
    top: fc.integer({ min: 1, max: 25 }),
    badges: fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 12 }),
    amenity: fc.boolean(),
    labels,
    pick: fc.nat(),
  })
  .map((s) => {
    const choices = [...Array.from({ length: s.top + 1 }, (_, i) => i), 26, 27, 28];
    return { ...s, current: choices[s.pick % choices.length] };
  });

describe("tabletEntries", () => {
  it("lists [27, 26 when listed, 28, top .. 1, 0] with one current entry and no badge on special floors", () => {
    fc.assert(
      fc.property(scenario, ({ top, badges, amenity, labels: names, current }) => {
        const entries = tabletEntries(upTo(top), badges, current, (l) => names[l], amenity);
        const listed26 = amenity || current === 26;
        const expected = [27, ...(listed26 ? [26] : []), 28, ...Array.from({ length: top + 1 }, (_, i) => top - i)];
        expect(entries.map((e) => e.level)).toEqual(expected);
        expect(entries.filter((e) => e.current).map((e) => e.level)).toEqual([current]);
        for (const e of entries) {
          expect(e.label).toBe(names[e.level]);
          // The special floors are not numbered: their name only.
          if (e.level === 26 || e.level === 27 || e.level === 28) expect(e.name).not.toContain("Floor");
          else expect(e.name).toContain(`Floor ${e.level}`);
          expect(e.name).toContain(names[e.level]);
          expect(e.name.includes("current floor")).toBe(e.current);
          if (e.level === 26) expect(e.name).toContain("key F");
          if (e.level === 27) expect(e.name).toContain("key P");
          if (e.level === 28) expect(e.name).toContain("key M");
          // New: only office floors 1..top that carry a badge.
          const shouldBeNew = e.level >= 1 && e.level <= top && badges.includes(e.level);
          expect(e.isNew).toBe(shouldBeNew);
          expect(e.name.includes(", new")).toBe(shouldBeNew);
          if (e.level === 26 || e.level === 27 || e.level === 28) expect(e.isNew).toBe(false);
          // Keys: P, F, M, the digit for 0..9, nothing for 10..25.
          const key = e.level === 27 ? "P" : e.level === 26 ? "F" : e.level === 28 ? "M" : e.level <= 9 ? String(e.level) : null;
          expect(e.key).toBe(key);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("does not list the Amenity floor when the setting is off and the player is elsewhere", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 25 }), (top) => {
        const levels = tabletEntries(upTo(top), [], 0, String, false).map((e) => e.level);
        expect(levels).not.toContain(26);
        expect(levels[0]).toBe(27);
        // Still listed while the player is on it.
        expect(tabletEntries(upTo(top), [], 26, String, false).map((e) => e.level)).toContain(26);
      }),
      { numRuns: 100 },
    );
  });

  it("names the special floors as the spec words them", () => {
    const entries = tabletEntries(upTo(3), [], 2, (l) => (l === 27 ? "CEO Office" : l === 26 ? "Game Room" : `L${l}`), true);
    expect(entries[0].name).toBe("CEO Office, key P");
    expect(entries[1].name).toBe("Game Room, key F");
    expect(entries.find((e) => e.level === 2)?.name).toBe("Floor 2, L2, current floor");
  });
});
