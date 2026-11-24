import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { floorLabel } from "../floorLabel";

// Feature: hq-lobby-lift-floors (First_Spec), Property 26: Floor labels follow the occupants
// (plus the special floors of hq-ceo-office-dollhouse-amenity, which keep their names)


describe("floorLabel", () => {
  it("names the lobby and the two special floors whatever the roster holds", () => {
    expect(floorLabel(0, [], {})).toBe("Lobby");
    expect(floorLabel(26, [], {})).toBe("Game Room");
    expect(floorLabel(27, [], {})).toBe("CEO Office");
    fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.string()), (assignment) => {
        expect(floorLabel(27, [], assignment)).toBe("CEO Office");
        expect(floorLabel(26, [], assignment)).toBe("Game Room");
      }),
      { numRuns: 100 },
    );
  });

  it("calls every other office floor an Open office, numbered among the Open offices that exist", () => {
    expect(floorLabel(1, [], {})).toBe("Open office");
    const assignment = { a: "L1-D01", b: "L3-D01", c: "L29-D01" };
    expect(floorLabel(3, [], assignment)).toBe("Open office 2");
    expect(floorLabel(29, [], assignment)).toBe("Open office 3");
    // The Meeting floor keeps its name.
    expect(floorLabel(28, [], assignment)).toBe("Meeting floor");
    // A team's floor is named after it and does not count as an Open office.
    expect(floorLabel(3, [], assignment, { 3: "Launch" })).toBe("Launch");
    expect(floorLabel(29, [], assignment, { 3: "Launch" })).toBe("Open office 2");
    // The floors the lift lists, when given, are the ones counted.
    expect(floorLabel(5, [], {}, {}, [1, 2, 5])).toBe("Open office 3");
  });
});
