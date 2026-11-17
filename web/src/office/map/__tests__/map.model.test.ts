import { describe, expect, it } from "vitest";
import {
  buildMap,
  cellCentre,
  dotOfAgent,
  type FloorInput,
  floorPlaceId,
  GRID,
  ISLAND_HALF,
  type MapAgent,
  type MapInput,
  type MapState,
  placeLevel,
  projectFloor,
  projectWorld,
  type Seat,
  spread,
  STATE_SIGN,
  unreachable,
  worstState,
} from "../mapModel";

const agent = (id: string, patch: Partial<MapAgent> = {}): MapAgent => ({ id, name: id, role: "Staff", state: "idle", task: "", teamId: null, ...patch });

const FLOORS: FloorInput[] = [
  { level: 0, label: "Lobby", kind: "lobby", half: 17 },
  { level: 1, label: "Support", kind: "office", half: 17 },
  { level: 2, label: "Launch", kind: "office", half: 17 },
  { level: 27, label: "CEO Office", kind: "chief", half: 10.2 },
];

const input = (patch: Partial<MapInput> = {}): MapInput => ({ agents: [], teams: [], asks: [], floors: FLOORS, seats: {}, ...patch });

describe("projection", () => {
  it("maps the corners and the centre of the island square", () => {
    expect(projectWorld(-ISLAND_HALF, -ISLAND_HALF)).toEqual({ x: 0, y: 0 });
    expect(projectWorld(ISLAND_HALF, ISLAND_HALF)).toEqual({ x: 1, y: 1 });
    expect(projectWorld(0, 0)).toEqual({ x: 0.5, y: 0.5 });
    expect(projectWorld(ISLAND_HALF, -ISLAND_HALF)).toEqual({ x: 1, y: 0 });
  });

  it("is linear, and clamps what lies outside", () => {
    const a = projectWorld(-100, 40);
    const b = projectWorld(100, 40);
    expect(b.x - 0.5).toBeCloseTo(0.5 - a.x, 10);
    expect(a.y).toBe(b.y);
    expect(projectWorld(9999, -9999)).toEqual({ x: 1, y: 0 });
  });

  it("puts the lift side of a floor at the top of its strip and the front at the bottom", () => {
    expect(projectFloor(0, -17, 17)).toEqual({ x: 0.5, y: 0 });
    expect(projectFloor(0, 17, 17)).toEqual({ x: 0.5, y: 1 });
    expect(projectFloor(-17, 0, 17)).toEqual({ x: 0, y: 0.5 });
    // A narrower plate fills its own strip.
    expect(projectFloor(10.2, 0, 10.2).x).toBe(1);
  });
});

describe("state signs", () => {
  it("gives every state its own shape, so colour is never the only sign", () => {
    const shapes = Object.values(STATE_SIGN).map((s) => s.shape);
    expect(new Set(shapes).size).toBe(shapes.length);
    expect(Object.keys(STATE_SIGN).sort()).toEqual(["idle", "needs_you", "offline", "stuck", "working"]);
  });

  it("ranks needs you over stuck over working over idle over offline", () => {
    expect(worstState(["idle", "working", "offline"])).toBe("working");
    expect(worstState(["working", "stuck"])).toBe("stuck");
    expect(worstState(["stuck", "needs_you", "working"])).toBe("needs_you");
    expect(worstState(["offline", "idle"])).toBe("idle");
    expect(worstState([])).toBe("idle");
  });
});

describe("spread", () => {
  const at = (x: number, y: number) => ({ x, y });

  it("gives each dot its own cell, even when all stand on one spot", () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: `a${String(i).padStart(2, "0")}`, at: at(0.5, 0.5) }));
    const { cells, overflow } = spread(items, 8, 2);
    expect(overflow).toEqual([]);
    const keys = [...cells.values()].map((c) => `${c.col},${c.row}`);
    expect(new Set(keys).size).toBe(12);
  });

  it("keeps a lone dot in the cell it really stands in", () => {
    const { cells } = spread([{ id: "a", at: at(0.95, 0.9) }], 8, 2);
    expect(cells.get("a")).toEqual({ col: 7, row: 1 });
    expect(spread([{ id: "a", at: at(0, 0) }], 8, 2).cells.get("a")).toEqual({ col: 0, row: 0 });
  });

  it("does not depend on the order the dots come in", () => {
    const items = [
      { id: "c", at: at(0.2, 0.2) },
      { id: "a", at: at(0.2, 0.2) },
      { id: "b", at: at(0.8, 0.7) },
      { id: "d", at: at(0.21, 0.2) },
    ];
    const one = spread(items, 8, 2).cells;
    const two = spread([...items].reverse(), 8, 2).cells;
    for (const { id } of items) expect(two.get(id)).toEqual(one.get(id));
  });

  it("leaves everyone else where they were when one more arrives after them", () => {
    const before = [
      { id: "a", at: at(0.1, 0.2) },
      { id: "b", at: at(0.5, 0.5) },
    ];
    const one = spread(before, 8, 2).cells;
    const two = spread([...before, { id: "z", at: at(0.5, 0.5) }], 8, 2).cells;
    expect(two.get("a")).toEqual(one.get("a"));
    expect(two.get("b")).toEqual(one.get("b"));
    expect(two.get("z")).not.toEqual(two.get("b"));
  });

  it("caps at the grid size and keeps whoever wants attention first", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ id: `a${String(i).padStart(2, "0")}`, at: at(0.5, 0.5) }));
    const urgent = new Set(["a17", "a19"]);
    const { cells, overflow } = spread(items, 8, 2, (id) => (urgent.has(id) ? 0 : 1));
    expect(cells.size).toBe(16);
    expect(overflow).toHaveLength(4);
    expect(cells.has("a17")).toBe(true);
    expect(cells.has("a19")).toBe(true);
    expect(overflow).not.toContain("a17");
  });

  it("puts cell centres inside the strip", () => {
    expect(cellCentre(0, 0, 8, 2)).toEqual({ x: 0.0625, y: 0.25 });
    expect(cellCentre(7, 1, 8, 2)).toEqual({ x: 0.9375, y: 0.75 });
  });
});

describe("the map", () => {
  const seat = (level: number, x = 0, z = 0): Seat => ({ level, x, z });

  it("lists floors top to bottom: the Chief's office, the offices, then the lobby", () => {
    const map = buildMap(input());
    expect(map.floors.map((f) => f.level)).toEqual([27, 2, 1, 0]);
    // The stack narrows like the tower.
    expect(map.floors[0].width).toBeCloseTo(0.6, 5);
    expect(map.floors[1].width).toBe(1);
  });

  it("puts each agent on the floor of its desk, at its desk", () => {
    const map = buildMap(
      input({
        agents: [agent("ava"), agent("ben"), agent("chief", { role: "Chief of Staff" })],
        seats: { ava: seat(1, -17, -17), ben: seat(2, 17, 17), chief: seat(27, 4, -3) },
      }),
    );
    const level = (l: number) => map.floors.find((f) => f.level === l)!;
    expect(level(1).dots.map((d) => d.agentId)).toEqual(["ava"]);
    expect(level(2).dots.map((d) => d.agentId)).toEqual(["ben"]);
    expect(level(27).dots.map((d) => d.agentId)).toEqual(["chief"]);
    expect(level(0).dots).toEqual([]);
    const ava = dotOfAgent(map, "ava")!;
    expect(ava.at).toEqual({ x: 0, y: 0 });
    expect([ava.col, ava.row]).toEqual([0, 0]);
    const ben = dotOfAgent(map, "ben")!;
    expect([ben.col, ben.row]).toEqual([GRID.face.cols - 1, GRID.face.rows - 1]);
    expect(map.count).toBe(3);
  });

  it("uses the live spot when the agent is away from its desk", () => {
    const map = buildMap(input({ agents: [agent("ava")], seats: { ava: seat(1, -17, -17) }, live: { ava: seat(1, 17, 17) } }));
    expect(dotOfAgent(map, "ava")!.at).toEqual({ x: 1, y: 1 });
  });

  it("ignores a live spot for an agent with no desk", () => {
    const map = buildMap(input({ agents: [agent("ava")], live: { ava: seat(1, 0, 0) } }));
    expect(map.unplaced.map((d) => d.agentId)).toEqual(["ava"]);
  });

  it("dims an offline agent and an agent with no desk, and says why", () => {
    const map = buildMap(
      input({
        agents: [agent("ava", { name: "Ava", state: "offline", task: "The Kiro CLI is not signed in" }), agent("ben", { name: "Ben" }), agent("cleo", { name: "Cleo", state: "working" })],
        seats: { ava: seat(1), cleo: seat(1, 3, 3) },
      }),
    );
    const ava = dotOfAgent(map, "ava")!;
    expect(ava.dimmed).toBe(true);
    expect(ava.reason).toContain("Ava is offline");
    expect(ava.reason).toContain("The Kiro CLI is not signed in");
    expect(ava.level).toBe(1);
    const ben = dotOfAgent(map, "ben")!;
    expect(ben.dimmed).toBe(true);
    expect(ben.level).toBeNull();
    expect(ben.reason).toContain("no desk");
    expect(map.unplaced.map((d) => d.agentId)).toEqual(["ben"]);
    const cleo = dotOfAgent(map, "cleo")!;
    expect(cleo.dimmed).toBe(false);
    expect(cleo.reason).toBeNull();
  });

  it("treats a desk on a floor that is not listed as no place", () => {
    const map = buildMap(input({ agents: [agent("ava")], seats: { ava: seat(9) } }));
    expect(map.unplaced).toHaveLength(1);
    expect(unreachable({ name: "Ava", state: "idle", task: "" }, undefined)).toContain("no desk");
  });

  it("marks each team at its floor with its head count and worst state", () => {
    const map = buildMap(
      input({
        agents: [agent("l", { state: "working", teamId: "t1" }), agent("m1", { state: "stuck", teamId: "t1" }), agent("m2", { state: "idle", teamId: "t1" }), agent("solo", { state: "needs_you" })],
        teams: [{ id: "t1", name: "Launch", floor: 2, memberIds: ["l", "m1", "m2", "gone"] }],
        seats: { l: seat(2, -5, 0), m1: seat(2, 0, 0), m2: seat(2, 5, 0), solo: seat(1) },
      }),
    );
    expect(map.teams).toEqual([{ teamId: "t1", name: "Launch", level: 2, count: 3, worstState: "stuck" }]);
    expect(map.floors.find((f) => f.level === 2)!.team?.name).toBe("Launch");
    expect(map.floors.find((f) => f.level === 1)!.team).toBeNull();
    expect(map.floors.find((f) => f.level === 1)!.worstState).toBe("needs_you");
  });

  it("carries each agent's oldest ask on its dot", () => {
    const map = buildMap(
      input({
        agents: [agent("ava", { state: "needs_you" }), agent("ben")],
        seats: { ava: seat(1), ben: seat(1, 4, 4) },
        asks: [
          { agentId: "ava", title: "Second", createdAt: 20 },
          { agentId: "ava", title: "First", createdAt: 10 },
        ],
      }),
    );
    expect(dotOfAgent(map, "ava")).toMatchObject({ needsAt: 10, ask: "First" });
    expect(dotOfAgent(map, "ben")).toMatchObject({ needsAt: null, ask: null });
  });

  it("stays readable with 40 on one floor: plain dots, no overlap, nobody lost", () => {
    const agents = Array.from({ length: 40 }, (_, i) => agent(`a${String(i).padStart(2, "0")}`));
    // Everyone crowded into one corner pod.
    const seats = Object.fromEntries(agents.map((a, i) => [a.id, seat(1, -12 + (i % 4) * 0.8, -10 + Math.floor(i / 4) * 0.4)]));
    const map = buildMap(input({ agents, seats }));
    const floor = map.floors.find((f) => f.level === 1)!;
    expect(floor.mode).toBe("dot");
    expect(floor.dots).toHaveLength(40);
    expect(floor.overflow).toBe(0);
    expect(new Set(floor.dots.map((d) => `${d.col},${d.row}`)).size).toBe(40);
    for (const d of floor.dots) {
      expect(d.point.x).toBeGreaterThan(0);
      expect(d.point.x).toBeLessThan(1);
    }
    expect(map.count).toBe(40);
  });

  it("shows faces while a floor has room, and +N beyond the largest grid", () => {
    const few = Array.from({ length: 16 }, (_, i) => agent(`f${i}`));
    const faces = buildMap(input({ agents: few, seats: Object.fromEntries(few.map((a) => [a.id, seat(1)])) }));
    expect(faces.floors.find((f) => f.level === 1)!.mode).toBe("face");

    const many = Array.from({ length: 52 }, (_, i) => agent(`m${String(i).padStart(2, "0")}`, { state: (i === 51 ? "needs_you" : "idle") as MapState }));
    const crowded = buildMap(input({ agents: many, seats: Object.fromEntries(many.map((a) => [a.id, seat(1)])) }));
    const floor = crowded.floors.find((f) => f.level === 1)!;
    expect(floor.dots).toHaveLength(GRID.dot.cols * GRID.dot.rows);
    expect(floor.overflow).toBe(4);
    // Whoever needs the user is never the one hidden behind +N.
    expect(floor.dots.some((d) => d.agentId === "m51")).toBe(true);
    expect(crowded.count).toBe(52);
  });

  it("offers the plaza and every listed floor as places", () => {
    const map = buildMap(input({ plaza: { x: 0, z: 30 } }));
    expect(map.places.map((p) => p.id)).toEqual(["plaza", "floor:27", "floor:2", "floor:1", "floor:0"]);
    expect(map.places[0]).toMatchObject({ kind: "plaza", level: null });
    expect(map.places[0].point.y).toBeGreaterThan(0.5);
    expect(map.places[1]).toMatchObject({ kind: "office", level: 27, label: "CEO Office" });
    expect(placeLevel(floorPlaceId(12))).toBe(12);
    expect(placeLevel("plaza")).toBeNull();
  });
});

describe("the map follows the data (a store snapshot in, dots out)", () => {
  const seats = { ava: { level: 1, x: -6, z: 2 }, ben: { level: 1, x: 6, z: 2 } };
  const before = buildMap(input({ agents: [agent("ava", { state: "working" }), agent("ben")], seats }));

  it("changes a dot's state when the agent's state changes", () => {
    const after = buildMap(input({ agents: [agent("ava", { state: "needs_you" }), agent("ben")], seats, asks: [{ agentId: "ava", title: "Send it?", createdAt: 5 }] }));
    expect(dotOfAgent(before, "ava")!.state).toBe("working");
    expect(dotOfAgent(after, "ava")).toMatchObject({ state: "needs_you", ask: "Send it?" });
    // Nobody else moved.
    expect(dotOfAgent(after, "ben")!.point).toEqual(dotOfAgent(before, "ben")!.point);
  });

  it("moves a dot when the agent changes floor", () => {
    const after = buildMap(input({ agents: [agent("ava", { state: "working" }), agent("ben")], seats: { ...seats, ava: { level: 2, x: 0, z: 0 } } }));
    expect(dotOfAgent(after, "ava")!.level).toBe(2);
    expect(after.floors.find((f) => f.level === 1)!.dots.map((d) => d.agentId)).toEqual(["ben"]);
  });

  it("drops the dot when the agent leaves staff", () => {
    const after = buildMap(input({ agents: [agent("ben")], seats }));
    expect(dotOfAgent(after, "ava")).toBeUndefined();
    expect(after.count).toBe(1);
  });
});
