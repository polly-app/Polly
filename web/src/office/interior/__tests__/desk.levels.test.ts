import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { activeFloors, assignDesks, deskLevel, EMPTY_DESK_STATE, pinLevelFor, type DeskState } from "../assignment";
import { isOfficeLevel } from "../officeLevels";
import type { AgentSpec, OfficeDepartment } from "../roster";
import { specialLayout } from "../specialLayout";
import type { Desk, DeskId, FloorLayout } from "../types";

// Feature: hq-ceo-office-dollhouse-amenity, Property 26: Special floors never take desks or pins

const DEPARTMENTS: OfficeDepartment[] = ["support", "inbox", "marketing", "research", "design"];
const pad = (n: number) => String(n).padStart(2, "0");

/** A layout of an office floor with `count` desks in pods of four. */
function officeLayout(level: number, count: number): FloorLayout {
  const desks: Desk[] = Array.from({ length: count }, (_, i) => ({
    id: `L${level}-D${pad(i)}` as DeskId,
    ordinal: i,
    cell: (["c00", "c10", "c20"] as const)[Math.floor(i / 4) % 3],
    x: i,
    z: 0,
    rot: 0,
    seat: [i, 0],
    approach: [i, 1],
    facing: 0,
  }));
  return { level, seed: 0, zones: [], furniture: [], desks, walkable: { blockers: [], extensions: [] }, liftLobby: { x0: 0, z0: 0, x1: 1, z1: 1 } };
}

/** Layouts that vary with the seed on the office levels and are the real special layouts on 26 and 27. */
const layoutOfSeed = (seed: number) => (level: number) =>
  level === 26 || level === 27 ? specialLayout(level) : officeLayout(level, 8 + ((seed + level) % 5));

const agent = (i: number, department: OfficeDepartment): AgentSpec => ({
  id: `a${i}`,
  name: `A${i}`,
  department,
  harness: "kiro",
  status: i % 2 === 0 ? "busy" : "idle",
});

type Op = { kind: "join"; dep: OfficeDepartment } | { kind: "leave"; at: number } | { kind: "seed"; seed: number };
const op: fc.Arbitrary<Op> = fc.oneof(
  fc.constantFrom(...DEPARTMENTS).map((dep): Op => ({ kind: "join", dep })),
  fc.nat(60).map((at): Op => ({ kind: "leave", at })),
  fc.integer({ min: 0, max: 9999 }).map((seed): Op => ({ kind: "seed", seed })),
);

describe("special floors and desks", () => {
  it("never assigns a desk, a badge or a floor on the named floors, whatever the roster does", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 80 }), fc.integer({ min: -2, max: 30 }), (ops, pinRaw) => {
        let roster: AgentSpec[] = [];
        let seed = 1000;
        let state: DeskState = EMPTY_DESK_STATE;
        let n = 0;
        for (const o of ops) {
          if (o.kind === "join") roster = [...roster, agent(n++, o.dep)];
          else if (o.kind === "leave") roster = roster.filter((_, i) => i !== o.at % Math.max(roster.length, 1));
          else seed = o.seed;
          state = assignDesks(state, roster, layoutOfSeed(seed), pinRaw);

          for (const id of Object.values(state.assignment)) {
            const level = deskLevel(id);
            expect(level).not.toBeNull();
            expect(isOfficeLevel(level!)).toBe(true);
          }
          expect(new Set(Object.values(state.assignment)).size).toBe(Object.keys(state.assignment).length);
          for (const l of state.newFloors) expect(isOfficeLevel(l)).toBe(true);
          const floors = activeFloors(state, pinRaw);
          expect(floors).not.toContain(26);
          expect(floors).not.toContain(27);
          // Floor 1, the floors someone sits on, and the player's floor: nothing else.
          const seated = new Set(Object.values(state.assignment).map((id) => deskLevel(id)!));
          for (const l of floors) expect(l === 1 || seated.has(l) || l === pinLevelFor(pinRaw)).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("maps levels to pins: the level itself for an office level, else 0", () => {
    fc.assert(
      fc.property(fc.integer({ min: -5, max: 40 }), (level) => {
        expect(pinLevelFor(level)).toBe(level >= 1 && level !== 26 && level !== 27 && level !== 28 ? level : 0);
      }),
      { numRuns: 100 },
    );
    for (const l of [0, 26, 27, 28]) expect(pinLevelFor(l)).toBe(0);
    expect(pinLevelFor(NaN)).toBe(0);
    expect(pinLevelFor(2.5)).toBe(0);
  });

  it("drops desks on special levels even when a layout offers them", () => {
    const hostile = (level: number) => officeLayout(level, 8); // gives desks to 26 and 27 too
    const prev: DeskState = { assignment: { a0: "L26-D00" as DeskId, a1: "L27-D01" as DeskId }, newFloors: [26, 27, 3] };
    const next = assignDesks(prev, [agent(0, "support"), agent(1, "inbox")], hostile, 27);
    for (const id of Object.values(next.assignment)) expect(isOfficeLevel(deskLevel(id)!)).toBe(true);
    expect(next.newFloors).not.toContain(26);
    expect(next.newFloors).not.toContain(27);
    // Both fit on floor 1; floor 3's badge goes with the floor (nobody sits there).
    expect(activeFloors(next, 27)).toEqual([1]);
    expect(next.newFloors).toEqual([]);
  });

  it("fills floor 1, then opens the lowest free level and marks it new", () => {
    const eight = Array.from({ length: 8 }, (_, i) => agent(i, DEPARTMENTS[i % 5]));
    const some = assignDesks(EMPTY_DESK_STATE, eight, (l) => officeLayout(l, 8), 0);
    expect(activeFloors(some, 0)).toEqual([1]);
    expect(some.newFloors).toEqual([]);
    const roster = Array.from({ length: 17 }, (_, i) => agent(i, DEPARTMENTS[i % 5]));
    const state = assignDesks(EMPTY_DESK_STATE, roster, (l) => officeLayout(l, 8), 0);
    expect(activeFloors(state, 0)).toEqual([1, 2, 3]);
    expect(state.newFloors).toEqual([2, 3]);
  });

  it("has no top floor: past 25 the next office floor is 29, and team floors are skipped", () => {
    const roster = Array.from({ length: 8 * 25 + 1 }, (_, i) => agent(i, "support"));
    const state = assignDesks(EMPTY_DESK_STATE, roster, (l) => officeLayout(l, 8), 0);
    expect(activeFloors(state, 0).at(-1)).toBe(29);
    // A team's floor is nobody else's: the next agent skips it.
    const team = { t0: "L2-D00" as DeskId };
    const withTeam = assignDesks(EMPTY_DESK_STATE, [{ ...agent(900, "support"), id: "t0" }, ...roster.slice(0, 9)], (l) => officeLayout(l, 8), 0, team);
    expect(new Set(Object.entries(withTeam.assignment).filter(([id]) => id !== "t0").map(([, d]) => deskLevel(d)))).toEqual(new Set([1, 3]));
  });
});
