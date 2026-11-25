import { describe, expect, it } from "vitest";
import { footprintOf } from "../furniture";
import { layoutFor } from "../layouts";
import { panelPosts } from "../panelPosts";
import { PLATES } from "../specialFloors";
import { bigWindowSpan, specialLayout } from "../specialLayout";
import type { FloorLayout, Placement } from "../types";

const count = (l: FloorLayout, type: Placement["type"], cell?: string) =>
  l.furniture.filter((p) => p.type === type && (cell === undefined || p.cell === cell)).length;

describe("CEO office content", () => {
  const ceo = specialLayout(27);

  it("is an executive suite: desk, chair, guest chairs, a lounge, a meeting table, bookcases, a credenza, one screen wall", () => {
    expect(count(ceo, "executiveDesk")).toBe(1);
    expect(count(ceo, "executiveChair")).toBe(1);
    expect(count(ceo, "guestChair", "executive")).toBe(2);
    expect(count(ceo, "leatherSofa", "lounge")).toBe(2);
    expect(count(ceo, "loungeChair")).toBeGreaterThanOrEqual(2);
    expect(count(ceo, "coffeeTable", "lounge")).toBe(1);
    expect(count(ceo, "rugLarge", "lounge")).toBe(1);
    expect(count(ceo, "desk", "assistant")).toBe(1);
    expect(count(ceo, "kitchenCounter", "bar")).toBe(1);
    expect(count(ceo, "stool", "bar")).toBe(3);
    expect(count(ceo, "meetingTable", "boardroom")).toBe(1);
    expect(count(ceo, "chair", "boardroom")).toBe(7);
    expect(count(ceo, "bookcase")).toBeGreaterThanOrEqual(4);
    expect(count(ceo, "credenza")).toBeGreaterThanOrEqual(2);
    expect(count(ceo, "wallScreen")).toBe(1);
    expect(count(ceo, "tallPlant") + count(ceo, "plant")).toBeGreaterThanOrEqual(4);
    expect(ceo.desks).toHaveLength(0);
  });

  it("puts the executive desk at the front, the CEO facing the lift with the Big_Window behind", () => {
    const desk = ceo.furniture.find((p) => p.type === "executiveDesk")!;
    const chair = ceo.furniture.find((p) => p.type === "executiveChair")!;
    expect(desk).toMatchObject({ x: 0, z: 6.7, rot: 2 });
    // The chair sits in the L's notch: inside the desk's footprint, between the desk and the window.
    expect(chair).toMatchObject({ rot: 2 });
    expect(chair.z).toBeGreaterThan(desk.z);
    expect(chair.z).toBeLessThan(desk.footprint!.z1);
    expect(chair.z).toBeLessThan(bigWindowSpan().z);
  });

  it("has a Big_Window of at least 6 m on the front face with no posts inside the span", () => {
    const span = bigWindowSpan();
    expect(span.z).toBeGreaterThan(0);
    expect(span.x1 - span.x0).toBeGreaterThanOrEqual(6.0);
    const posts = panelPosts(PLATES[2], { skipSpan: { edge: "front", ...span } });
    const onFront = posts.filter(([, z]) => Math.abs(z - span.z) < 1e-9);
    expect(onFront).toHaveLength(2); // the two end posts
    expect(posts.some(([x, z]) => Math.abs(z - span.z) < 1e-9 && x > span.x0 + 1e-6 && x < span.x1 - 1e-6)).toBe(false);
  });
});

describe("Game Room content", () => {
  const room = specialLayout(26);

  it("keeps the snack bar: its counters, two tables and eight chairs", () => {
    expect(count(room, "kitchenCounter", "cafeteria")).toBeGreaterThanOrEqual(2);
    expect(count(room, "diningTable", "cafeteria")).toBeGreaterThanOrEqual(2);
    expect(count(room, "chair", "cafeteria")).toBeGreaterThanOrEqual(8);
  });

  it("is one open floor: no partitions, every game area its own zone", () => {
    expect(room.walkable.blockers.filter((b) => b.partition)).toHaveLength(0);
    const cells = room.zones.map((z) => z.cell);
    for (const c of ["cafeteria", "chess", "darts", "bowling", "drawing", "gameRoom"]) expect(cells).toContain(c);
  });

  it("has two chess tables with four armchairs, a lamp and a side table", () => {
    expect(count(room, "chessTable", "chess")).toBe(2);
    expect(count(room, "armchair", "chess")).toBe(4);
    expect(count(room, "floorLamp", "chess")).toBe(1);
    expect(count(room, "sideTable", "chess")).toBe(1);
  });

  it("keeps the plants few: two, in the front corners", () => {
    expect(count(room, "tallPlant") + count(room, "plant") + count(room, "planter")).toBe(2);
  });

  it("has the games for fun: arcade cabinets, a pool table and a foosball table", () => {
    expect(count(room, "arcade", "gameRoom")).toBe(4);
    expect(count(room, "poolTable", "gameRoom")).toBe(1);
    expect(count(room, "foosball", "gameRoom")).toBe(1);
  });

  it("has a dartboard, its score screen, the oche and bar stools with a high table", () => {
    expect(count(room, "dartboard", "darts")).toBe(1);
    expect(count(room, "scoreScreen", "darts")).toBe(1);
    expect(count(room, "oche", "darts")).toBe(1);
    expect(count(room, "barStool", "darts")).toBeGreaterThanOrEqual(2);
    expect(count(room, "highTable", "darts")).toBe(1);
  });

  it("has one lane pair with a score screen over each lane, a ball return and two settees", () => {
    for (const t of ["bowlingLane", "ballReturn"] as const) expect(count(room, t, "bowling"), t).toBe(1);
    expect(count(room, "overheadScreen", "bowling")).toBe(2);
    expect(count(room, "ballRack")).toBe(0);
    expect(count(room, "sofa", "bowling")).toBe(2);
  });

  it("has the drawing corner's screen and seats, and the game board on the Core", () => {
    expect(count(room, "screenStand", "drawing")).toBe(1);
    expect(count(room, "sofa", "drawing") + count(room, "armchair", "drawing")).toBe(3);
    expect(count(room, "gameScreen")).toBe(1);
  });

  it("has no meeting tables, no displays and no desks; the Core's sides are clad green and slate", () => {
    expect(count(room, "meetingTable")).toBe(0);
    expect((room.features ?? []).filter((f) => f.finish === "display")).toHaveLength(0);
    expect((room.features ?? []).map((f) => f.finish).sort()).toEqual(["accentLobby", "accentMeeting"]);
    expect(room.zones.some((z) => z.type === "meetingRoom" || z.cell === "meetingA" || z.cell === "meetingB")).toBe(false);
    expect(room.desks).toHaveLength(0);
  });
});

describe("special layouts", () => {
  it("use the footprint sizes of the furniture module", () => {
    for (const level of [26, 27] as const) {
      for (const p of specialLayout(level).furniture) {
        if (["monitor", "executiveChair", "rug", "rugAlt", "rugLarge", "oche", "overheadScreen", "neonSign"].includes(p.type)) expect(p.footprint).toBeNull();
        else expect(p.footprint).toEqual(footprintOf(p.type, p.x, p.z, p.rot, p.yaw));
      }
    }
  });

  it("do not depend on the seed, and never use the office-floor generator", () => {
    // `layoutFloor` does not exist yet (First_Spec task 15), so there is nothing to spy on: the
    // special levels are served by one cached `specialLayout` result for every seed.
    for (const level of [26, 27]) {
      const first = layoutFor(level, 1);
      for (const seed of [0, 7, 1000, 9999]) expect(layoutFor(level, seed)).toBe(first);
      expect(first.seed).toBe(0);
      expect(first).toEqual(specialLayout(level as 26 | 27));
    }
  });
});
