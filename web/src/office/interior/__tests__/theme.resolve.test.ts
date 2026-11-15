import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseTheme, resolveTheme, type Theme } from "../themes";

// Feature: hq-ceo-office-dollhouse-amenity, Property 19: Theme resolution follows the param, then storage, then the default
const isTheme = (v: unknown): v is Theme => v === "default" || v === "halloween";

const fragment = fc.oneof(
  fc.constantFrom(
    "theme=halloween",
    "theme=default",
    "theme=Halloween",
    "theme=HALLOWEEN",
    "theme=",
    "theme=foo",
    "theme",
    "a=b",
    "?theme=halloween",
    "theme=%68alloween",
  ),
  fc.string({ maxLength: 12 }),
);
const query = fc.array(fragment, { maxLength: 5 }).map((parts) => parts.join("&"));
const stored = fc.oneof(fc.constantFrom("default", "halloween", "Halloween", "", "on"), fc.anything());

/** Independent oracle: the first `theme` value, else the stored value, else "default". */
function expected(search: string, value: unknown): Theme {
  const first = new URLSearchParams(search).getAll("theme")[0];
  if (isTheme(first)) return first;
  return isTheme(value) ? value : "default";
}

describe("resolveTheme", () => {
  it("follows the first valid theme parameter, then storage, then the default", () => {
    fc.assert(
      fc.property(query, stored, (search, value) => {
        const got = resolveTheme(search, value);
        expect(isTheme(got)).toBe(true);
        expect(got).toBe(expected(search, value));
      }),
      { numRuns: 100 },
    );
  });

  it("never throws, whatever the arguments", () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (search, value) => {
        expect(() => resolveTheme(search, value)).not.toThrow();
        expect(isTheme(resolveTheme(search, value))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("ignores a repeated or mis-cased parameter and falls back", () => {
    expect(resolveTheme("theme=Halloween", "halloween")).toBe("halloween");
    expect(resolveTheme("theme=Halloween", null)).toBe("default");
    expect(resolveTheme("theme=foo&theme=halloween", null)).toBe("default");
    expect(resolveTheme("theme=halloween&theme=default", "default")).toBe("halloween");
    expect(resolveTheme("", "halloween")).toBe("halloween");
    expect(resolveTheme("?theme=default", "halloween")).toBe("default");
  });

  it("parses exactly the two theme strings", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        expect(parseTheme(raw)).toBe(isTheme(raw) ? raw : null);
      }),
      { numRuns: 100 },
    );
  });
});
