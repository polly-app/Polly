// Feature: hq-interior-lobby-lift-floors, Property 11: Crossing the threshold toggles the interior exactly once
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { entranceCrossing } from "../entrance";

const Z = 19.0;
const coord = fc.double({ min: -30, max: 30, noNaN: true, noDefaultInfinity: true });
const point = fc.tuple(coord, fc.double({ min: 12, max: 26, noNaN: true, noDefaultInfinity: true }));

/** Independent statement of the rule. */
function expected(prev: readonly [number, number], cur: readonly [number, number], active: boolean, level: number) {
  const crossesToMinusZ = prev[1] > Z && cur[1] <= Z;
  const crossesToPlusZ = prev[1] <= Z && cur[1] > Z;
  if (!crossesToMinusZ && !crossesToPlusZ) return null;
  const t = (Z - prev[1]) / (cur[1] - prev[1]);
  const x = prev[0] + t * (cur[0] - prev[0]);
  if (!(Math.abs(x) < 2.0)) return null;
  if (!active && crossesToMinusZ) return "enter";
  if (active && level === 0 && crossesToPlusZ) return "exit";
  return null;
}

describe("Property 11: entranceCrossing", () => {
  it("matches the rule for any step, flag and level", () => {
    fc.assert(
      fc.property(point, point, fc.boolean(), fc.integer({ min: 0, max: 25 }), (prev, cur, active, level) => {
        expect(entranceCrossing(prev, cur, active, level)).toBe(expected(prev, cur, active, level));
      }),
      { numRuns: 500 },
    );
  });

  it("alternates enter and exit over a walk that stays in the doorway", () => {
    const step = fc.tuple(fc.double({ min: -0.5, max: 0.5, noNaN: true }), fc.double({ min: -1.5, max: 1.5, noNaN: true }));
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 200 }), (steps) => {
        let pos: [number, number] = [0, 20];
        let active = false;
        const results: string[] = [];
        for (const [dx, dz] of steps) {
          const next: [number, number] = [Math.max(-1.9, Math.min(1.9, pos[0] + dx)), Math.max(17, Math.min(21, pos[1] + dz))];
          const r = entranceCrossing(pos, next, active, 0);
          if (r === "enter") active = true;
          if (r === "exit") active = false;
          if (r) results.push(r);
          pos = next;
        }
        results.forEach((r, i) => expect(r).toBe(i % 2 === 0 ? "enter" : "exit"));
        // The flag always agrees with which side of the plane the walker is on.
        expect(active).toBe(pos[1] <= Z);
      }),
      { numRuns: 100 },
    );
  });

  it("ignores crossings outside the doorway and exits only from level 0", () => {
    expect(entranceCrossing([2.5, 20], [2.5, 18], false, 0)).toBeNull();
    expect(entranceCrossing([0, 20], [0, 18], false, 0)).toBe("enter");
    expect(entranceCrossing([0, 18], [0, 20], true, 0)).toBe("exit");
    expect(entranceCrossing([0, 18], [0, 20], true, 3)).toBeNull();
  });
});
