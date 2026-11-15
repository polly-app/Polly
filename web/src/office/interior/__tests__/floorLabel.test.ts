import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEPARTMENT_ORDER, floorLabel } from "../floorLabel";
import type { AgentSpec, OfficeDepartment } from "../roster";

// Feature: hq-lobby-lift-floors (First_Spec), Property 26: Floor labels follow the occupants
// (plus the special floors of hq-ceo-office-dollhouse-amenity, which keep their names)

const cap = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

describe("floorLabel", () => {
  it("names the lobby and the two special floors whatever the roster holds", () => {
    expect(floorLabel(0, [], {})).toBe("Lobby");
    expect(floorLabel(26, [], {})).toBe("Amenity");
    expect(floorLabel(27, [], {})).toBe("CEO Office");
    fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.string()), (assignment) => {
        expect(floorLabel(27, [], assignment)).toBe("CEO Office");
        expect(floorLabel(26, [], assignment)).toBe("Amenity");
      }),
      { numRuns: 100 },
    );
  });

  it("is the majority department on the level, ties by the department order, else Vacant", () => {
    const agents = fc.array(
      fc.record({
        department: fc.constantFrom<OfficeDepartment>(...DEPARTMENT_ORDER),
        desk: fc.option(fc.tuple(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 0, max: 11 })), { nil: null }),
      }),
      { maxLength: 30 },
    );
    fc.assert(
      fc.property(agents, fc.integer({ min: 1, max: 4 }), (list, level) => {
        const roster: AgentSpec[] = list.map((a, i) => ({ id: `a${i}`, name: `A${i}`, department: a.department, harness: "kiro", status: "idle" }));
        const assignment: Record<string, string> = {};
        list.forEach((a, i) => {
          if (a.desk) assignment[`a${i}`] = `L${a.desk[0]}-D${String(a.desk[1]).padStart(2, "0")}`;
        });
        const counts = new Map<OfficeDepartment, number>();
        list.forEach((a) => {
          if (a.desk && a.desk[0] === level) counts.set(a.department, (counts.get(a.department) ?? 0) + 1);
        });
        const most = Math.max(0, ...counts.values());
        const expected = most === 0 ? "Vacant" : cap(DEPARTMENT_ORDER.find((d) => counts.get(d) === most)!);
        expect(floorLabel(level, roster, assignment)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });
});
