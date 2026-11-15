import { describe, expect, it } from "vitest";
import { footprintOf } from "../furniture";
import { layoutFor } from "../layouts";
import { panelPosts } from "../panelPosts";
import { PLATES } from "../specialFloors";
import { bigWindowSpan, doorwayWidth, MIN_DOORWAY, specialLayout } from "../specialLayout";
import type { FloorLayout, Placement } from "../types";

const count = (l: FloorLayout, type: Placement["type"], cell?: string) =>
  l.furniture.filter((p) => p.type === type && (cell === undefined || p.cell === cell)).length;

describe("CEO office content", () => {
  const ceo = specialLayout(27);

  it("has one executive desk with its chair, a sofa and a coffee table, and one screen wall", () => {
    expect(count(ceo, "executiveDesk")).toBe(1);
    expect(count(ceo, "chair")).toBe(1);
    expect(count(ceo, "sofa")).toBeGreaterThanOrEqual(1);
    expect(count(ceo, "coffeeTable")).toBe(1);
    expect(count(ceo, "wallScreen")).toBe(1);
    expect(ceo.desks).toHaveLength(0);
  });

  it("puts the executive desk at the back, facing the window", () => {
    const desk = ceo.furniture.find((p) => p.type === "executiveDesk")!;
    expect(desk).toMatchObject({ x: 0, z: -7.4, rot: 2 });
    expect(ceo.zones.find((z) => z.cell === "executive")?.approach).toEqual([0, -5.4]);
  });

  it("has a Big_Window of at least 6 m with no posts inside the span", () => {
    const span = bigWindowSpan();
    expect(span.x1 - span.x0).toBeGreaterThanOrEqual(6.0);
    const posts = panelPosts(PLATES[2], { skipSpan: { edge: "back", ...span } });
    const onBack = posts.filter(([, z]) => Math.abs(z - span.z) < 1e-9);
    expect(onBack).toHaveLength(2); // the two end posts
    expect(posts.some(([x, z]) => Math.abs(z - span.z) < 1e-9 && x > span.x0 + 1e-6 && x < span.x1 - 1e-6)).toBe(false);
  });
});

describe("Amenity floor content", () => {
  const amenity = specialLayout(26);

  it("has a cafeteria with at least 3 dining tables and 12 chairs", () => {
    expect(count(amenity, "diningTable", "cafeteria")).toBeGreaterThanOrEqual(3);
    expect(count(amenity, "chair", "cafeteria")).toBeGreaterThanOrEqual(12);
  });

  it("has 2 meeting rooms, each with a table, 4 or more chairs and a 1.6 m doorway", () => {
    const rooms = amenity.zones.filter((z) => z.type === "meetingRoom");
    expect(rooms.map((r) => r.cell)).toEqual(["meetingA", "meetingB"]);
    const partitions = amenity.walkable.blockers.filter((b) => b.partition);
    for (const room of rooms) {
      expect(count(amenity, "meetingTable", room.cell)).toBe(1);
      expect(count(amenity, "chair", room.cell)).toBeGreaterThanOrEqual(4);
      const door = doorwayWidth(partitions, room.rect);
      expect(door).toBeCloseTo(1.6, 6);
      expect(door).toBeGreaterThanOrEqual(MIN_DOORWAY);
    }
  });

  it("has a game table, 4 arcade cabinets and a sofa", () => {
    expect(count(amenity, "gameTable")).toBe(1);
    expect(count(amenity, "arcadeCabinet")).toBe(4);
    expect(count(amenity, "sofa")).toBeGreaterThanOrEqual(1);
    expect(amenity.desks).toHaveLength(0);
  });
});

describe("special layouts", () => {
  it("use the footprint sizes of the furniture module", () => {
    for (const level of [26, 27] as const) {
      for (const p of specialLayout(level).furniture) {
        if (p.type === "monitor") expect(p.footprint).toBeNull();
        else expect(p.footprint).toEqual(footprintOf(p.type, p.x, p.z, p.rot));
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
