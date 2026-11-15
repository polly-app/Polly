import fc from "fast-check";
import { describe, expect, it } from "vitest";

describe("test tooling", () => {
  it("runs a fast-check property", () => {
    fc.assert(fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a), { numRuns: 100 });
    expect(true).toBe(true);
  });
});
