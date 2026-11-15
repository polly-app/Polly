import { describe, expect, it } from "vitest";
import { ENTRANCE_CORRIDOR, LIFT_CABIN_ZONE, RIDE_STAND } from "../dimensions";
import { insideOctagon, rectCenter, rectContains, rectInsideOctagon } from "../geom";
import { isInteriorWalkable, nearestWalkable } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { lobbyLayout } from "../lobby";
import { findPathBfs } from "./helpers/flood";

describe("lobbyLayout", () => {
  const lobby = lobbyLayout();

  it("is deterministic and level 0", () => {
    expect(lobbyLayout()).toEqual(lobby);
    expect(lobby.level).toBe(0);
    expect(lobby.zones).toHaveLength(8);
    expect(lobby.desks).toHaveLength(0);
  });

  it("holds a reception, a waiting lounge, reading corners and plants", () => {
    const count = (type: string) => lobby.furniture.filter((p) => p.type === type).length;
    expect(count("receptionDesk")).toBe(1);
    expect(count("sofa")).toBe(2);
    expect(count("shelf")).toBe(6);
    expect(count("tallPlant")).toBeGreaterThanOrEqual(4);
    expect(lobby.furniture.find((p) => p.type === "receptionDesk")).toMatchObject({ x: -9, z: 10.5 });
  });

  it("lays rugs flat: they have no footprint and block nobody", () => {
    const rugs = lobby.furniture.filter((p) => p.type === "rug" || p.type === "rugAlt");
    expect(rugs.length).toBeGreaterThan(0);
    for (const r of rugs) expect(r.footprint).toBeNull();
    expect(isInteriorWalkable(0, 13.2, 0, 0)).toBe(true);
  });

  it("keeps all furniture inside the walls and clear of each other", () => {
    const rects = lobby.furniture.flatMap((p) => (p.footprint ? [p.footprint] : []));
    for (const r of rects) expect(rectInsideOctagon(r)).toBe(true);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        expect(a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0).toBe(false);
      }
  });

  it("is cached per level and ignores the seed", () => {
    expect(layoutFor(0, 1)).toBe(layoutFor(0, 999));
    expect(layoutFor(0, 1)).toEqual(lobby);
  });

  it("has a 4 m doorway: walkable on the centre line, blocked beside it", () => {
    for (let z = 16; z <= 20.3; z += 0.1) expect(isInteriorWalkable(0, z, 0, 0)).toBe(true);
    // The jamb lines at z = 17 and z = 19.3 stop a body at |x| >= 1.6.
    for (const z of [17, 19.3]) {
      expect(isInteriorWalkable(1.5, z, 0, 0)).toBe(true);
      expect(isInteriorWalkable(1.7, z, 0, 0)).toBe(false);
      expect(isInteriorWalkable(-1.7, z, 0, 0)).toBe(false);
    }
  });

  it("blocks the Core and the partition, and opens the cabin through its door", () => {
    expect(isInteriorWalkable(3.5, 0, 0, 0)).toBe(false);
    expect(isInteriorWalkable(0, -3, 0, 0)).toBe(false);
    expect(isInteriorWalkable(0, -8, 0, 0)).toBe(false);
    expect(isInteriorWalkable(0, 3.1, 0, 0)).toBe(true); // alcove
    expect(isInteriorWalkable(0, 0.5, 0, 0)).toBe(true); // ride stand point
    expect(rectContains(LIFT_CABIN_ZONE, RIDE_STAND[0], RIDE_STAND[1])).toBe(true);
  });

  it("has a walkable route from the entrance corridor to the lift cabin", () => {
    const from: [number, number] = rectCenter(ENTRANCE_CORRIDOR);
    expect(findPathBfs(lobby, from, [0, 0.5])).toBe(true);
  });

  it("recovers an unwalkable point to a walkable one", () => {
    for (const [x, z] of [[3.5, 0], [0, -8], [-9, 10.5], [40, 40]] as const) {
      const [nx, nz] = nearestWalkable(x, z, 0, 0);
      expect(isInteriorWalkable(nx, nz, 0, 0)).toBe(true);
    }
    expect(insideOctagon(0, 0)).toBe(true);
  });
});
