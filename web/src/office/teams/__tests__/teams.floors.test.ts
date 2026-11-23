import { describe, expect, it } from "vitest";
import { assignDesks, EMPTY_DESK_STATE } from "../../interior/assignment";
import { floorLabel } from "../../interior/floorLabel";
import { layoutFor } from "../../interior/layouts";
import { DEMO_ROSTER } from "../../interior/roster";
import { boardPlace } from "../boardPlace";
import { teamDesk, teamFloorNames, teamOnFloor, teamRoster, teamSeats } from "../teamFloors";
import { team } from "./fixtures";

const layoutOf = (level: number) => layoutFor(level, 1000);

describe("team floors", () => {
  it("seats the Lead at the first desk and the members after it", () => {
    expect(teamSeats([team()])).toEqual({ a0: "L3-D01", a1: "L3-D02", a2: "L3-D03" });
    expect(teamDesk(12, 6)).toBe("L12-D07");
  });

  it("never lets two teams share a floor, and ignores a level a team cannot have", () => {
    const second = team({ id: "team-2", people: [{ id: "b0", name: "Jo", role: "lead", title: "" }] });
    expect(Object.keys(teamSeats([team(), second]))).toEqual(["a0", "a1", "a2"]);
    // Floor 1 is the Open office and 26, 27 are named floors; from 2 up there is no top.
    expect(teamSeats([team({ floor: 1 })])).toEqual({});
    expect(teamSeats([team({ floor: 26 })])).toEqual({});
    expect(teamSeats([team({ floor: 2 })])).toEqual({ a0: "L2-D01", a1: "L2-D02", a2: "L2-D03" });
    expect(teamSeats([team({ floor: 40 })]).a0).toBe("L40-D01");
    expect(teamOnFloor([team()], 3)?.id).toBe("team-1");
    expect(teamOnFloor([team()], 4)).toBeNull();
  });

  it("every office floor has room for a full team of seven", () => {
    for (let level = 3; level <= 25; level++) {
      const ids = new Set(layoutOf(level).desks.map((d) => d.id));
      for (let i = 0; i < 7; i++) expect(ids.has(teamDesk(level, i))).toBe(true);
    }
  });

  it("names the team's floor in the lift picker, and leaves the others alone", () => {
    const names = teamFloorNames([team()]);
    expect(names).toEqual({ 3: "Blue Team" });
    expect(floorLabel(3, [], {}, names)).toBe("Blue Team");
    expect(floorLabel(4, [], {}, names)).toBe("Open office 2");
    expect(floorLabel(0, [], {}, names)).toBe("Lobby");
    expect(floorLabel(27, [], {}, { 27: "nope" })).not.toBe("nope");
  });

  it("seats in the HQ only the people who work there: studio members sit in their tower", () => {
    const split = team({
      people: [
        { id: "a0", name: "Ann", role: "lead", title: "Lead" },
        { id: "a1", name: "Bo", role: "member", title: "Video maker", studio: "media-studio" },
        { id: "a2", name: "Cy", role: "member", title: "Writer" },
      ],
    });
    expect(teamSeats([split])).toEqual({ a0: "L3-D01", a2: "L3-D02" });
    expect(teamRoster(split, {}).map((a) => a.id)).toEqual(["a0", "a2"]);
  });

  it("shows a working agent as busy and marks team agents", () => {
    const roster = teamRoster(team(), { a1: { id: "a1", state: "working", currentTask: "x" }, a2: { id: "a2", state: "needs_you", currentTask: "" } });
    expect(roster.map((a) => a.status)).toEqual(["idle", "busy", "idle"]);
    expect(roster.every((a) => a.teamId === "team-1")).toBe(true);
  });
});

describe("desk assignment with teams", () => {
  const t = team();
  const seats = teamSeats([t]);
  const roster = [...DEMO_ROSTER, ...teamRoster(t, {})];

  it("seats the team on its floor and everyone else off it", () => {
    const state = assignDesks(EMPTY_DESK_STATE, roster, layoutOf, 0, seats);
    expect(state.assignment.a0).toBe("L3-D01");
    expect(state.assignment.a2).toBe("L3-D03");
    for (const a of DEMO_ROSTER) expect(state.assignment[a.id].startsWith("L1-")).toBe(true);
  });

  it("moves someone found on a team's floor, and opens new floors past it", () => {
    const squatter = { assignment: { "agent-ava": "L3-D01" as const }, newFloors: [] };
    const state = assignDesks(squatter, roster, layoutOf, 0, seats);
    expect(state.assignment["agent-ava"].startsWith("L1-")).toBe(true);
    expect(state.assignment.a0).toBe("L3-D01");

    const crowd = Array.from({ length: 30 }, (_, i) => ({ ...DEMO_ROSTER[0], id: `x${i}` }));
    const full = assignDesks(EMPTY_DESK_STATE, [...crowd, ...teamRoster(t, {})], layoutOf, 0, seats);
    const levels = new Set(crowd.map((a) => Number(/^L(\d+)-/.exec(full.assignment[a.id])![1])));
    expect(levels.has(2)).toBe(true);
    expect(levels.has(3)).toBe(false);
    expect(levels.has(4)).toBe(true);
  });

  it("frees the floor when the team is gone", () => {
    const before = assignDesks(EMPTY_DESK_STATE, roster, layoutOf, 0, seats);
    const after = assignDesks(before, DEMO_ROSTER, layoutOf, 0, {});
    expect(Object.values(after.assignment).some((d) => d.startsWith("L3-"))).toBe(false);
  });

  it("behaves as before without teams", () => {
    expect(assignDesks(EMPTY_DESK_STATE, DEMO_ROSTER, layoutOf, 0)).toEqual(assignDesks(EMPTY_DESK_STATE, DEMO_ROSTER, layoutOf, 0, {}));
  });
});

describe("the wall board's place", () => {
  it("is on a wall of every office floor, inside the plate and clear of the floor", () => {
    for (const seed of [1000, 7, 4242])
      for (let level = 1; level <= 25; level++) {
        const place = boardPlace(layoutFor(level, seed));
        expect(place, `level ${level} seed ${seed}`).not.toBeNull();
        expect(place!.width).toBeGreaterThanOrEqual(1.2);
        expect(place!.y - place!.height / 2).toBeGreaterThan(0.5);
        expect(Math.abs(place!.x)).toBeLessThan(17);
        expect(Math.abs(place!.z)).toBeLessThan(17);
      }
  });

  it("is absent on a floor without a display", () => {
    expect(boardPlace({ ...layoutFor(2, 1000), features: [] })).toBeNull();
  });
});
