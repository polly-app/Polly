import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tabletEntries } from "../tabletEntries";
import { tabletKey, type KeyEventLike } from "../tabletKeys";
import { decideSelection } from "../tabletState";

/** Office floors 1 to `n`, as the desk store reports them. */
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);


// Feature: hq-ceo-office-dollhouse-amenity, Property 8: Floor keys select the right entry and are handled correctly

const codes = fc.constantFrom(
  "KeyP",
  "KeyF",
  "KeyA",
  "KeyC",
  "Space",
  "Enter",
  "Escape",
  "Tab",
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
  ...Array.from({ length: 10 }, (_, i) => `Numpad${i}`),
);

const scenario = fc.record({
  top: fc.integer({ min: 1, max: 25 }),
  amenity: fc.boolean(),
  pick: fc.nat(),
  code: codes,
  meta: fc.boolean(),
  ctrl: fc.boolean(),
  alt: fc.boolean(),
  shift: fc.boolean(),
  editable: fc.boolean(),
  focused: fc.option(fc.integer({ min: 0, max: 27 }), { nil: null }),
});

describe("tabletKey", () => {
  it("selects the entry the key names, and handles exactly those keys", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const choices = [...Array.from({ length: s.top + 1 }, (_, i) => i), 26, 27];
        const current = choices[s.pick % choices.length];
        const entries = tabletEntries(upTo(s.top), [], current, String, s.amenity);
        const has = (l: number) => entries.some((e) => e.level === l);
        const ev: KeyEventLike = { code: s.code, metaKey: s.meta, ctrlKey: s.ctrl, altKey: s.alt, shiftKey: s.shift, focusedLevel: s.focused };
        const modifier = s.meta || s.ctrl || s.alt || s.shift;
        const result = tabletKey(ev, entries, s.editable);

        // Oracle.
        let expected: { kind: "select"; level: number } | { kind: "close" } | null = null;
        if (!s.editable) {
          const digit = /^(?:Digit|Numpad)([0-9])$/.exec(s.code);
          if (s.code === "Escape") expected = { kind: "close" };
          else if (s.code === "Enter") expected = s.focused !== null && has(s.focused) ? { kind: "select", level: s.focused } : null;
          else if (!modifier && s.code === "KeyP") expected = { kind: "select", level: 27 };
          else if (!modifier && s.code === "KeyF") expected = has(26) ? { kind: "select", level: 26 } : null;
          else if (!modifier && digit) expected = has(Number(digit[1])) ? { kind: "select", level: Number(digit[1]) } : null;
        }
        expect(result.action).toEqual(expected);
        expect(result.handled).toBe(expected !== null);
        // A digit never selects a level of 10 or more.
        if (result.action?.kind === "select" && /^(?:Digit|Numpad)/.test(s.code)) expect(result.action.level).toBeLessThan(10);
      }),
      { numRuns: 400 },
    );
  });

  it("leaves an unlisted KeyF alone, so the key keeps its other meaning", () => {
    const entries = tabletEntries(upTo(4), [], 1, String, false);
    expect(tabletKey({ code: "KeyF" }, entries, false)).toEqual({ action: null, handled: false });
    expect(tabletKey({ code: "KeyP" }, entries, false)).toEqual({ action: { kind: "select", level: 27 }, handled: true });
  });

  it("ignores every key while an editable element has focus", () => {
    const entries = tabletEntries(upTo(4), [], 1, String, true);
    for (const code of ["KeyP", "KeyF", "Digit1", "Escape", "Enter"]) {
      expect(tabletKey({ code, focusedLevel: 1 }, entries, true)).toEqual({ action: null, handled: false });
    }
  });

  it("decides between closing the tablet and riding", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), fc.integer({ min: 0, max: 27 }), (a, b) => {
        expect(decideSelection(a, b)).toBe(a === b ? "dismiss" : "ride");
      }),
      { numRuns: 100 },
    );
  });
});
