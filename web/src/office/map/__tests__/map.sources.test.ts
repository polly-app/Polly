import { describe, expect, it } from "vitest";
import type { Agent, Approval } from "../../hub/contract";
import { EMPTY_HUB, type HubData } from "../../hub/hubState";
import { CHIEF_SEAT, CHIEF_STAND } from "../../hub/office/chiefSeat";
import { liveAgents } from "../../interior/agentPoses";
import { layoutFor } from "../../interior/layouts";
import { DEMO_ROSTER } from "../../interior/roster";
import { EMPTY_TEAMS, type TeamsState } from "../../teams/teamsStore";
import type { Team } from "../../teams/types";
import { buildMap, dotOfAgent } from "../mapModel";
import { moveFocus, parseNav } from "../mapNav";
import { agentSpot, chiefIdOf, collectAgents, collectAsks, collectFloors, collectLive, collectSeats, collectTeams, sameLive } from "../mapSources";

/** Office floors 1 to `n`, as the desk store reports them. */
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);


const agent = (id: string, patch: Partial<Agent> = {}): Agent => ({
  id,
  name: id,
  appearance: "",
  harness: "kiro",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state: "idle",
  currentTask: "",
  ...patch,
});
const approval = (id: string, agentId: string, createdAt: number): Approval => ({ id, agentId, kind: "approval", title: `ask ${id}`, detail: "", options: [], createdAt });
const hub = (patch: Partial<HubData>): HubData => ({ ...EMPTY_HUB, ...patch });

const team: Team = {
  id: "t1",
  name: "Launch",
  goal: "Ship it",
  floor: 3,
  leadId: "lead",
  memberIds: ["m1"],
  people: [
    { id: "lead", name: "Mira", role: "lead", title: "Team Lead" },
    { id: "m1", name: "Theo", role: "member", title: "Researcher" },
  ],
  deliverables: [],
  signoffs: [],
  status: "working",
  round: 1,
  summary: "",
  result: "",
  createdAt: 1,
};
const teams = (patch: Partial<TeamsState> = {}): TeamsState => ({ ...EMPTY_TEAMS, source: "fake", ...patch });

describe("reading the stores", () => {
  it("lists the tablet's agents and the building's people once each", () => {
    const data = hub({ agents: [agent("chief", { role: "chief", name: "Chief of Staff" }), agent("agent-ava", { name: "Ava", state: "working", currentTask: "Refund queue" })] });
    const roster = [
      ...DEMO_ROSTER.slice(0, 2),
      { id: "lead", name: "Mira", department: "research" as const, harness: "claude-code" as const, status: "idle" as const, teamId: "t1" },
      { id: "m1", name: "Theo", department: "research" as const, harness: "claude-code" as const, status: "busy" as const, teamId: "t1" },
    ];
    const state = teams({ teams: [team], agents: { m1: { id: "m1", teamId: "t1", state: "stuck", currentTask: "Waiting on a file" } } });
    const all = collectAgents(data, roster, state);
    expect(all.map((a) => a.id)).toEqual(["chief", "agent-ava", "agent-ben", "lead", "m1"]);
    expect(all[0].role).toBe("Chief of Staff");
    // The tablet's record wins over the roster's for the same person.
    expect(all[1]).toMatchObject({ state: "working", task: "Refund queue", role: "Staff" });
    // A demo roster entry with no backend state: busy is working, idle is idle.
    expect(all[2]).toMatchObject({ name: "Ben", state: "idle" });
    // Team people: their title, their team, and the state the teams store has for them.
    expect(all[3]).toMatchObject({ name: "Mira", role: "Team Lead", teamId: "t1", state: "idle" });
    expect(all[4]).toMatchObject({ name: "Theo", role: "Researcher", teamId: "t1", state: "stuck", task: "Waiting on a file" });
  });

  it("says why an agent is stuck or offline instead of its task", () => {
    const data = hub({ agents: [agent("a", { state: "offline", currentTask: "Old task", stateDetail: "The CLI is not signed in" }), agent("b", { state: "working" })], activity: { b: "Reading the brief" } });
    const all = collectAgents(data, [], EMPTY_TEAMS);
    expect(all[0].task).toBe("The CLI is not signed in");
    expect(all[1].task).toBe("Reading the brief");
  });

  it("seats each agent at the chair of its desk, and the Chief on the top floor", () => {
    const data = hub({ agents: [agent("chief", { role: "chief" }), agent("ava"), agent("nodesk")] });
    const all = collectAgents(data, [], EMPTY_TEAMS);
    const desk = layoutFor(1, 1000).desks[2];
    const seats = collectSeats(all, { ava: desk.id, nodesk: "L1-D99" }, 1000, chiefIdOf(data));
    expect(seats.chief).toEqual({ level: 27, x: CHIEF_SEAT.x, z: CHIEF_SEAT.z });
    expect(seats.ava).toEqual({ level: 1, x: desk.seat[0], z: desk.seat[1] });
    expect(seats.nodesk).toBeUndefined();
  });

  it("uses the live pose of an agent on a mounted floor, and the Chief's stand when it is on its feet", () => {
    const data = hub({ agents: [agent("chief", { role: "chief", state: "needs_you" }), agent("ava")] });
    const all = collectAgents(data, [], EMPTY_TEAMS);
    liveAgents.set("ava", { level: 1, brain: { pose: { x: 3.14159, z: -2.71828, yaw: 0.5, y: 0, sit: 0 } } });
    try {
      const live = collectLive(all, "chief");
      expect(live.ava).toEqual({ level: 1, x: 3.1, z: -2.7 });
      expect(live.chief).toEqual({ level: 27, x: CHIEF_STAND.x, z: CHIEF_STAND.z });
      expect(sameLive(live, collectLive(all, "chief"))).toBe(true);
      liveAgents.set("ava", { level: 1, brain: { pose: { x: 4, z: -2.7, yaw: 0.5, y: 0, sit: 0 } } });
      expect(sameLive(live, collectLive(all, "chief"))).toBe(false);

      // Landing next to them: the live pose and facing, with the desk's approach point as the fallback.
      const desk = layoutFor(1, 1000).desks[0];
      const spot = agentSpot(all[1], { ava: desk.id }, 1000, "chief")!;
      expect(spot.level).toBe(1);
      expect(spot.pose).toEqual({ x: 4, z: -2.7, yaw: 0.5 });
      expect(spot.fallback).toEqual({ x: desk.approach[0], z: desk.approach[1] });
    } finally {
      liveAgents.delete("ava");
    }
    // Not mounted: the chair, facing the desk.
    const desk = layoutFor(1, 1000).desks[0];
    expect(agentSpot(all[1], { ava: desk.id }, 1000, "chief")!.pose).toEqual({ x: desk.seat[0], z: desk.seat[1], yaw: desk.facing });
    expect(agentSpot(all[1], {}, 1000, "chief")).toBeNull();
    // The Chief, seated and standing.
    expect(agentSpot({ id: "chief", state: "idle" }, {}, 1000, "chief")!.pose).toMatchObject({ x: CHIEF_SEAT.x, z: CHIEF_SEAT.z });
    expect(agentSpot({ id: "chief", state: "needs_you" }, {}, 1000, "chief")!.pose).toMatchObject({ x: CHIEF_STAND.x, z: CHIEF_STAND.z });
  });

  it("lists the lobby, the office floors, the special floors, with a team's name on its floor", () => {
    const roster = DEMO_ROSTER;
    const assignment = Object.fromEntries(DEMO_ROSTER.map((a, i) => [a.id, `L1-D${String(i + 1).padStart(2, "0")}`]));
    const floors = collectFloors(upTo(3), true, roster, assignment, teams({ teams: [team] }));
    expect(floors.map((f) => [f.level, f.kind])).toEqual([
      [0, "lobby"],
      [1, "office"],
      [2, "office"],
      [3, "office"],
      [28, "meeting"],
      [26, "amenity"],
      [27, "chief"],
    ]);
    expect(floors[3].label).toBe("Launch");
    expect(floors[2].label).not.toBe("Launch");
    expect(floors[0].label).toBe("Lobby");
    // The Meeting floor is on the office plate, under its name.
    expect(floors[4].label).toBe("Meeting floor");
    expect(floors[4].half).toBe(floors[1].half);
    // The Game Room is on the office plate too; the CEO office's top plate is narrower.
    expect(floors[5].half).toBe(floors[1].half);
    expect(floors[6].half).toBeLessThan(floors[5].half);
    expect(collectFloors(upTo(1), false, roster, assignment, EMPTY_TEAMS).map((f) => f.level)).toEqual([0, 1, 28, 27]);
  });

  it("builds the whole map from store snapshots", () => {
    const data = hub({
      agents: [agent("chief", { role: "chief", name: "Chief of Staff" }), ...DEMO_ROSTER.map((r) => agent(r.id, { name: r.name }))],
      approvals: [approval("p2", "agent-dev", 20), approval("p1", "agent-ava", 10)],
    });
    const assignment = Object.fromEntries(DEMO_ROSTER.map((a, i) => [a.id, layoutFor(1, 1000).desks[i].id]));
    const state = teams();
    const agents = collectAgents(data, DEMO_ROSTER, state);
    const model = buildMap({
      agents,
      teams: collectTeams(state),
      asks: collectAsks(data),
      floors: collectFloors(upTo(1), true, DEMO_ROSTER, assignment, state),
      seats: collectSeats(agents, assignment, 1000, chiefIdOf(data)),
    });
    expect(model.count).toBe(9);
    expect(model.unplaced).toEqual([]);
    expect(model.floors.find((f) => f.level === 1)!.dots).toHaveLength(8);
    expect(model.floors.find((f) => f.level === 27)!.dots.map((d) => d.agentId)).toEqual(["chief"]);
    expect(dotOfAgent(model, "agent-ava")).toMatchObject({ ask: "ask p1", needsAt: 10, level: 1 });
  });
});

describe("moving the focus on the Map tab", () => {
  // Row 0: the island (2 places). Then floors: 27 (floor + 1 dot), 26 (floor), 1 (floor + 8 dots), lobby (floor).
  const rows = [2, 2, 1, 9, 1];
  const start = { row: 3, col: 0 };

  it("reads a stop's place from its attribute", () => {
    expect(parseNav("3:7")).toEqual({ row: 3, col: 7 });
    expect(parseNav("x")).toBeNull();
    expect(parseNav(undefined)).toBeNull();
  });

  it("lands on the player's floor first", () => {
    expect(moveFocus(null, { dx: 0, dy: 1 }, rows, start)).toEqual({ row: 3, col: 0 });
    expect(moveFocus(null, { dx: 1, dy: 0 }, rows, start)).toEqual({ row: 3, col: 0 });
    // A start that is not there any more: the first stop.
    expect(moveFocus(null, { dx: 0, dy: 1 }, rows, { row: 9, col: 0 })).toEqual({ row: 0, col: 0 });
    expect(moveFocus(null, { dx: 0, dy: 1 }, [], start)).toBeNull();
  });

  it("moves left and right inside a floor and stops at its ends", () => {
    expect(moveFocus({ row: 3, col: 0 }, { dx: 1, dy: 0 }, rows, start)).toEqual({ row: 3, col: 1 });
    expect(moveFocus({ row: 3, col: 8 }, { dx: 1, dy: 0 }, rows, start)).toEqual({ row: 3, col: 8 });
    expect(moveFocus({ row: 3, col: 0 }, { dx: -1, dy: 0 }, rows, start)).toEqual({ row: 3, col: 0 });
  });

  it("moves up and down between floors, keeping the column where it can", () => {
    expect(moveFocus({ row: 3, col: 5 }, { dx: 0, dy: -1 }, rows, start)).toEqual({ row: 2, col: 0 });
    expect(moveFocus({ row: 3, col: 1 }, { dx: 0, dy: 1 }, rows, start)).toEqual({ row: 4, col: 0 });
    expect(moveFocus({ row: 1, col: 1 }, { dx: 0, dy: -1 }, rows, start)).toEqual({ row: 0, col: 1 });
    // The ends stay put.
    expect(moveFocus({ row: 0, col: 1 }, { dx: 0, dy: -1 }, rows, start)).toEqual({ row: 0, col: 1 });
    expect(moveFocus({ row: 4, col: 0 }, { dx: 0, dy: 1 }, rows, start)).toEqual({ row: 4, col: 0 });
  });

  it("skips a row with nothing in it", () => {
    expect(moveFocus({ row: 1, col: 0 }, { dx: 0, dy: 1 }, [2, 1, 0, 3], start)).toEqual({ row: 3, col: 0 });
  });
});
