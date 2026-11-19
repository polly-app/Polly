import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Harness } from "../../characters/appearance";
import type { AgentSpec, OfficeDepartment } from "../roster";
import { SCREEN_CAPACITY, screenRows } from "../screenRows";

// Feature: hq-ceo-office-dollhouse-amenity, Property 18: The Wall_Screen rows list the roster in order up to the capacity

const DEPARTMENTS: OfficeDepartment[] = ["support", "inbox", "marketing", "research", "design"];
const HARNESSES: Harness[] = ["kiro", "claude-code", "codex", "gemini-cli", "opencode", "goose", "hermes"];

const agent = (i: number) =>
  fc.record({
    name: fc.string(),
    department: fc.constantFrom(...DEPARTMENTS),
    harness: fc.constantFrom(...HARNESSES),
    status: fc.constantFrom("busy" as const, "idle" as const),
  }).map((a): AgentSpec => ({ id: `agent-${i}`, ...a }));

const rosterArb = fc
  .integer({ min: 0, max: 60 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => agent(i))))
  .map((a) => a as AgentSpec[]);

describe("screenRows", () => {
  it("lists the first min(n, 24) agents in roster order, with the rest counted", () => {
    fc.assert(
      fc.property(rosterArb, (roster) => {
        const before = structuredClone(roster);
        const view = screenRows(roster, 24);
        const shown = Math.min(roster.length, 24);
        expect(view.rows).toHaveLength(shown);
        view.rows.forEach((row, i) => {
          expect(row.name).toBe(roster[i].name);
          expect(row.department).toBe(roster[i].department);
          expect(row.status).toBe(roster[i].status);
          expect(row.statusText).toBe(roster[i].status === "busy" ? "Busy" : "Idle");
        });
        expect(view.more).toBe(Math.max(0, roster.length - 24));
        expect(view.empty).toBe(roster.length === 0);
        // Deterministic, and the roster is left alone.
        expect(screenRows(roster, 24)).toEqual(view);
        expect(roster).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });

  it("defaults the capacity to 24 and honours another capacity", () => {
    expect(SCREEN_CAPACITY).toBe(24);
    fc.assert(
      fc.property(rosterArb, fc.integer({ min: 0, max: 40 }), (roster, capacity) => {
        expect(screenRows(roster)).toEqual(screenRows(roster, SCREEN_CAPACITY));
        const view = screenRows(roster, capacity);
        expect(view.rows.length + view.more).toBe(roster.length);
        expect(view.rows.length).toBe(Math.min(roster.length, capacity));
      }),
      { numRuns: 100 },
    );
  });
});
