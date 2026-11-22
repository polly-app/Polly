import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activeFloors, assignDesks, EMPTY_DESK_STATE } from "../assignment";
import { createDeskStore, DESK_KEY, parseDeskState, serializeDeskState } from "../deskStore";
import { floorDetail, floorSummary } from "../floorLabel";
import { interiorStore } from "../interiorStore";
import { layoutFor } from "../layouts";
import { type AgentSpec, DEMO_ROSTER, rosterStore } from "../roster";

const layoutOf = (level: number) => layoutFor(level, 1000);
const capacity = layoutOf(1).desks.length;

const agents = (n: number): AgentSpec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `a${i}`, name: `A${i}`, department: i % 2 ? "support" : "research", harness: "kiro", status: "idle" }));

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

describe("desk state storage", () => {
  it("reads anything without throwing, keeping only valid desks and floors", () => {
    fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), fc.anything(), fc.string()), (raw) => {
        const s = parseDeskState(raw);
        for (const id of Object.values(s.assignment)) expect(id).toMatch(/^L\d+-D\d{2,}$/);
        for (const l of s.newFloors) expect(Number.isInteger(l) && l >= 1 && l <= 25).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("round-trips through its serialised form", () => {
    const s = { assignment: { a: "L1-D01", b: "L2-D07" }, newFloors: [2] } as const;
    expect(parseDeskState(serializeDeskState(s as never))).toEqual(s);
  });
});

describe("floors follow the head count", () => {
  it("seats the demo roster on floor 1, one agent per desk, with floor 2 open and empty", () => {
    expect(capacity).toBe(8);
    const s = assignDesks(EMPTY_DESK_STATE, DEMO_ROSTER, layoutOf, 0);
    expect(Object.keys(s.assignment)).toHaveLength(DEMO_ROSTER.length);
    expect(new Set(Object.values(s.assignment)).size).toBe(DEMO_ROSTER.length);
    for (const desk of Object.values(s.assignment)) expect(desk.startsWith("L1-")).toBe(true);
    expect(activeFloors(s, 0)).toEqual([1, 2]);
    expect(s.newFloors).toEqual([]);
  });

  it("opens floor 3 (marked new) once floors 1 and 2 are full, and closes it when it empties", () => {
    const full = assignDesks(EMPTY_DESK_STATE, agents(capacity * 2), layoutOf, 0);
    expect(activeFloors(full, 0)).toEqual([1, 2]);
    const more = assignDesks(full, agents(capacity * 2 + 1), layoutOf, 0);
    expect(activeFloors(more, 0)).toEqual([1, 2, 3]);
    expect(more.newFloors).toEqual([3]);
    // Nobody already seated moved.
    for (const [id, desk] of Object.entries(full.assignment)) expect(more.assignment[id]).toBe(desk);
    const fewer = assignDesks(more, agents(capacity * 2), layoutOf, 0);
    expect(activeFloors(fewer, 0)).toEqual([1, 2]);
    expect(fewer.newFloors).toEqual([]);
  });

  it("keeps a floor while the player stands on it", () => {
    const s = assignDesks(EMPTY_DESK_STATE, agents(3), layoutOf, 4);
    expect(activeFloors(s, 4)).toEqual([1, 2, 3, 4]);
  });

  it("summarises a floor for the tablet", () => {
    const roster: AgentSpec[] = [
      { id: "x", name: "X", department: "support", harness: "kiro", status: "busy" },
      { id: "y", name: "Y", department: "support", harness: "kiro", status: "idle" },
      { id: "z", name: "Z", department: "design", harness: "kiro", status: "busy" },
    ];
    const assignment = { x: "L1-D01", y: "L1-D02", z: "L1-D03" };
    const summary = floorSummary(1, roster, assignment);
    expect(summary).toEqual({ departments: ["Support", "Design"], agents: 3, busy: 2 });
    expect(floorDetail(summary)).toBe("3 agents, 2 busy · with Design");
    expect(floorDetail(floorSummary(2, roster, assignment))).toBe("");
  });
});

describe("the desk store", () => {
  // The office starts empty; these tests sit the sample staff down first.
  beforeEach(() => {
    interiorStore.reset();
    rosterStore.replace(DEMO_ROSTER);
  });
  afterEach(() => rosterStore.replace([]));

  it("assigns on connect, saves, and tells the interior store how many floors there are", () => {
    const storage = memoryStorage();
    const store = createDeskStore(storage);
    const off = store.connect();
    expect(Object.keys(store.get().assignment)).toHaveLength(rosterStore.get().length);
    expect(JSON.parse(storage.data.get(DESK_KEY)!).assignment).toEqual(store.get().assignment);
    expect(interiorStore.get().top).toBe(2);
    // Fill floors 1 and 2 and one more: floor 3 appears with a New badge.
    while (rosterStore.get().length <= 2 * layoutFor(1, interiorStore.get().seed).desks.length) rosterStore.add();
    expect(interiorStore.get().top).toBe(3);
    expect(interiorStore.get().newFloors).toEqual([3]);
    store.clearBadge(3);
    expect(interiorStore.get().newFloors).toEqual([]);
    off();
  });

  it("keeps working in memory when storage throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    const store = createDeskStore(broken);
    const off = store.connect();
    expect(Object.keys(store.get().assignment)).toHaveLength(rosterStore.get().length);
    off();
  });
});
