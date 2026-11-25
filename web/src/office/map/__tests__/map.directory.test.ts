import { describe, expect, it } from "vitest";
import { EMPTY_DEPARTMENTS, type DepartmentsData } from "../../departments/departmentState";
import { OFFERED_PLOTS, PLOTS } from "../../departments/plots";
import type { Department, DepartmentKind } from "../../departments/types";
import { buildDirectory, byAttention, placeText } from "../directory";
import { buildMap, entranceOf, type FloorInput, floorOf, type MapAgent, type MapModel, parsePlace } from "../mapModel";

describe("place ids", () => {
  it("names the island's spots", () => {
    expect(parsePlace("spawn")).toEqual({ kind: "spot", spot: "spawn" });
    expect(parsePlace("plaza")).toEqual({ kind: "spot", spot: "plaza" });
    expect(parsePlace("scooter")).toEqual({ kind: "spot", spot: "scooter" });
  });
  it("names entrances, the HQ's and a tower's (in both spellings)", () => {
    expect(parsePlace(entranceOf("hq"))).toEqual({ kind: "entrance", building: "hq" });
    expect(parsePlace(entranceOf("plot-tower-3"))).toEqual({ kind: "entrance", building: "plot-tower-3" });
    expect(parsePlace("tower:plot-tower-3")).toEqual({ kind: "entrance", building: "plot-tower-3" });
  });
  it("names floors of the HQ and of a studio's tower, its lobby included", () => {
    expect(parsePlace(floorOf("hq", 27))).toEqual({ kind: "floor", building: "hq", level: 27 });
    expect(floorOf("hq", 2)).toBe("floor:2");
    expect(parsePlace(floorOf("plot-tower-3", 2))).toEqual({ kind: "floor", building: "plot-tower-3", level: 2 });
    expect(parsePlace(floorOf("plot-tower-3", 0))).toEqual({ kind: "floor", building: "plot-tower-3", level: 0 });
  });
  it("refuses anything else", () => {
    expect(parsePlace("")).toBeNull();
    expect(parsePlace("floor:x")).toBeNull();
    expect(parsePlace("somewhere")).toBeNull();
  });
});

const agent = (id: string, patch: Partial<MapAgent> = {}): MapAgent => ({ id, name: id, role: "Staff", state: "idle", task: "", teamId: null, ...patch });
const FLOORS: FloorInput[] = [
  { level: 0, label: "Lobby", kind: "lobby", half: 17 },
  { level: 1, label: "Open office", kind: "office", half: 17 },
  { level: 27, label: "CEO Office", kind: "chief", half: 10.2 },
];

const plot = OFFERED_PLOTS[0];
const kind = {
  id: "media",
  name: "Media Studio",
  look: { accent: "blue", model: "studio", sign: "Media" },
  residents: [
    { name: "Iris", title: "Video editor" },
    { name: "Juno", title: "Designer" },
  ],
} as unknown as DepartmentKind;
const dept: Department = { id: "d1", kindId: "media", plotId: plot.id, name: "Media Studio", status: "ready", residentIds: ["iris", "juno"], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 1 };
const departments: DepartmentsData = { ...EMPTY_DEPARTMENTS, kinds: [kind], departments: { d1: dept } };

function model(): MapModel {
  return buildMap({
    agents: [agent("chief", { name: "Chief of Staff", role: "Chief of Staff" }), agent("ava", { state: "needs_you" }), agent("bo", { state: "working", task: "Writing" }), agent("iris", { name: "Iris" }), agent("lost")],
    teams: [],
    asks: [{ agentId: "ava", title: "May I send it?", createdAt: 1 }],
    floors: FLOORS,
    seats: { chief: { level: 27, x: 0, z: 0 }, ava: { level: 1, x: 1, z: 1 }, bo: { level: 1, x: -2, z: 3 } },
    away: new Set(["iris"]),
  });
}

describe("the directory", () => {
  const dir = buildDirectory({ model: model(), departments, teams: [], live: {}, current: "" });

  it("lists the HQ first, then the studios, then the empty towers", () => {
    expect(dir.buildings[0].id).toBe("hq");
    expect(dir.buildings[1]).toMatchObject({ id: plot.id, kind: "studio", name: "Media Studio", accent: "blue", enterable: true });
    expect(dir.buildings.slice(2).every((b) => b.kind === "vacant" && b.floors.length === 0)).toBe(true);
    expect(dir.buildings).toHaveLength(1 + PLOTS.length);
  });

  it("gives the HQ its floors top first, with the people on each and who needs you", () => {
    const hq = dir.buildings[0];
    expect(hq.floors.map((f) => f.name)).toEqual(["CEO Office", "Open office", "Lobby"]);
    const office = hq.floors.find((f) => f.level === 1)!;
    expect(office.people.map((p) => p.agentId).sort()).toEqual(["ava", "bo"]);
    expect(office.needs).toBe(1);
    expect(office.placeId).toBe("floor:1");
    expect(hq.needs).toBe(1);
    expect(hq.entranceId).toBe("entrance:hq");
  });

  it("gives a studio its lobby and its own floor, with its residents at their desks", () => {
    const studio = dir.buildings[1];
    expect(studio.floors.map((f) => [f.level, f.name, f.badge])).toEqual([
      [1, "Media Studio", "1"],
      [0, "Lobby", "L"],
    ]);
    const floor = studio.floors[0];
    expect(floor.placeId).toBe(`tower:${plot.id}:1`);
    // Iris is a known agent; Juno is only in the studio's record so far, and is still listed.
    expect(floor.people.map((p) => p.name)).toEqual(["Iris", "Juno"]);
    expect(floor.people.every((p) => p.spot && p.spot.x > 0 && p.spot.x < 1 && p.spot.y > 0 && p.spot.y < 1)).toBe(true);
    expect(placeText(dir.byId.get("iris")!)).toBe("Media Studio");
  });

  it("keeps everyone, placed or not, once", () => {
    const ids = dir.people.map((p) => p.agentId).sort();
    expect(ids).toEqual(["ava", "bo", "chief", "iris", "juno", "lost"]);
    expect(dir.byId.get("lost")).toMatchObject({ building: null, floor: null });
    expect(placeText(dir.byId.get("ava")!)).toBe("Polly HQ · Open office");
  });

  it("orders people by who wants attention first", () => {
    const order = [...dir.people].sort(byAttention).map((p) => p.agentId);
    expect(order[0]).toBe("ava");
    expect(order[1]).toBe("bo");
  });

  it("does not let a studio still moving in be entered", () => {
    const moving = buildDirectory({ model: model(), departments: { ...departments, departments: { d1: { ...dept, status: "starting" } } }, teams: [], live: {}, current: "" });
    expect(moving.buildings[1].enterable).toBe(false);
  });
});
