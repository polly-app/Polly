import { describe, expect, it } from "vitest";
import { team } from "../../teams/__tests__/fixtures";
import type { Team } from "../../teams/types";
import { towerAgentIds, towerPlan } from "../teamPlaces";
import type { Department, DepartmentKind } from "../types";

const kind = { id: "media-studio", residents: [{ name: "Ada", title: "Director" }, { name: "Bo", title: "Editor" }] } as unknown as DepartmentKind;
const dept = (over: Partial<Department> & { extraResidents?: unknown[] } = {}): Department =>
  ({ id: "dept-1", kindId: "media-studio", plotId: "plot-west", name: "Media Studio", status: "ready", residentIds: ["r0", "r1"], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 0, ...over }) as Department;

const split = (over: Partial<Team> = {}): Team =>
  team({
    people: [
      { id: "a0", name: "Mira", role: "lead", title: "Team Lead" },
      { id: "a1", name: "Theo", role: "member", title: "Video maker", studio: "media-studio" },
      { id: "a2", name: "Nia", role: "member", title: "Writer" },
      { id: "a3", name: "Omar", role: "member", title: "Sound designer", studio: "media-studio" },
    ],
    ...over,
  });

describe("who sits where in a studio's tower", () => {
  it("gives the studio its own floor first, then each team a floor under the team's name", () => {
    const plan = towerPlan(dept({ extraResidents: [{ agentId: "ada", spec: { title: "Designer" } }] }), kind, [split()]);
    expect(plan.floors).toEqual([
      { level: 1, name: "Media Studio", teamId: null },
      { level: 2, name: "Blue Team", teamId: "team-1" },
    ]);
    expect(plan.seats.get("r0")).toEqual({ level: 1, desk: 0, name: "Ada", title: "Director", teamId: null });
    expect(plan.seats.get("ada")).toEqual({ level: 1, desk: 2, name: "", title: "Designer", teamId: null });
    expect(plan.seats.get("a1")).toEqual({ level: 2, desk: 0, name: "Theo", title: "Video maker", teamId: "team-1" });
    expect(plan.seats.get("a3")?.desk).toBe(1);
    // The Lead and the HQ people are not in the tower.
    expect(plan.seats.has("a0")).toBe(false);
    expect(plan.seats.has("a2")).toBe(false);
  });

  it("gives a team a second floor past four people, and orders teams by their HQ floor", () => {
    const five = team({
      id: "big",
      name: "Big",
      floor: 2,
      people: [{ id: "l", name: "L", role: "lead", title: "" }, ...Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, role: "member" as const, title: "", studio: "media-studio" }))],
    });
    const plan = towerPlan(dept(), kind, [split({ floor: 5 }), five]);
    expect(plan.floors.map((f) => f.name)).toEqual(["Media Studio", "Big", "Big 2", "Blue Team"]);
    expect(plan.seats.get("m4")).toMatchObject({ level: 3, desk: 0 });
    expect(plan.seats.get("a1")).toMatchObject({ level: 4 });
  });

  it("leaves out teams with nobody in this studio, and keeps one floor for an empty studio", () => {
    const plan = towerPlan(dept({ residentIds: [] }), kind, [team()]);
    expect(plan.floors).toEqual([{ level: 1, name: "Media Studio", teamId: null }]);
    expect(towerPlan(dept({ kindId: "ui-studio" }), kind, [split()]).floors).toHaveLength(1);
  });

  it("knows everyone who sits in a tower rather than the HQ", () => {
    const ids = towerAgentIds([dept({ extraResidents: [{ agentId: "ada" }] })], [split()]);
    expect([...ids].sort()).toEqual(["a1", "a3", "ada", "r0", "r1"]);
  });
});

describe("a team that works all in one studio", () => {
  const studioTeam = team({
    people: [
      { id: "l", name: "Ann", role: "lead", title: "Design lead", studio: "media-studio" },
      { id: "m1", name: "Bo", role: "member", title: "Web designer", studio: "media-studio" },
      { id: "m2", name: "Cy", role: "member", title: "Mobile designer", studio: "media-studio" },
    ],
  });

  it("sits on its own floor of the studio, Lead first, and nowhere in the HQ", async () => {
    const { hqPeople, teamFloorNames, teamSeats } = await import("../../teams/teamFloors");
    const plan = towerPlan(dept(), kind, [studioTeam]);
    expect(plan.seats.get("l")).toEqual({ level: 2, desk: 0, name: "Ann", title: "Design lead", teamId: "team-1" });
    expect(plan.seats.get("m2")?.desk).toBe(2);
    expect(towerAgentIds([dept()], [studioTeam]).has("l")).toBe(true);
    expect(hqPeople(studioTeam)).toEqual([]);
    expect(teamSeats([studioTeam])).toEqual({});
    expect(teamFloorNames([studioTeam])).toEqual({});
  });

  it("sees only its own work on its floor's canvas", async () => {
    const { worksOf } = await import("../work");
    const { departmentParts } = await import("../departmentState");
    const job = (id: string, from: { kind: "user" | "team"; id: string }) => ({ id, departmentId: "dept-1", from: { ...from, name: "", agentId: "" }, brief: id, count: 1, status: "review", reason: "", takenAsIs: false, createdAt: 0, updatedAt: 0 });
    const item = (id: string, jobId: string) => ({ id, jobId, departmentId: "dept-1", kind: "design", brief: "", group: id, version: 1, state: "review", madeBy: "", file: "", updatedAt: 0, createdAt: 0 });
    const data = {
      departments: {},
      jobs: { mine: job("mine", { kind: "team", id: "team-1" }), theirs: job("theirs", { kind: "team", id: "team-2" }), user: job("user", { kind: "user", id: "" }) },
      items: { a: item("a", "mine"), b: item("b", "theirs"), c: item("c", "user") },
      notes: {},
      progress: {},
    } as unknown as Parameters<typeof worksOf>[0];
    expect(worksOf(data, "dept-1", "designs", "team-1").map((w) => w.newest.id)).toEqual(["a"]);
    expect(worksOf(data, "dept-1", "designs").length).toBe(3);
    const parts = departmentParts(data, "dept-1", "team-1");
    expect(parts.jobs.map((j) => j.id)).toEqual(["mine"]);
    expect(parts.items.map((i) => i.id)).toEqual(["a"]);
  });
});
