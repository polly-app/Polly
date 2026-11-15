import { describe, expect, it } from "vitest";
import { ENTRANCE_CORRIDOR } from "../dimensions";
import { insideOctagon, rectCenter, rectContains, rectInsideOctagon, rectsOverlap } from "../geom";
import { isInteriorWalkable, nearestWalkable } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { centreOf, liftFrame } from "../liftFrame";
import { LOBBY_WALKWAY, lobbyLayout } from "../lobby";
import { findPathBfs } from "./helpers/flood";

describe("lobbyLayout", () => {
  const lobby = lobbyLayout();

  it("is deterministic and level 0", () => {
    expect(lobbyLayout()).toEqual(lobby);
    expect(lobby.level).toBe(0);
    expect(lobby.zones).toHaveLength(9);
    expect(lobby.desks).toHaveLength(0);
  });

  it("holds a reception, a waiting lounge, a reading lounge, a coffee point, window lounges and plants", () => {
    const count = (type: string) => lobby.furniture.filter((p) => p.type === type).length;
    expect(count("receptionDesk")).toBe(1);
    expect(count("sofa")).toBe(4);
    expect(count("shelf")).toBe(6);
    expect(count("kitchenCounter")).toBe(1);
    expect(count("stool")).toBe(3);
    expect(count("tallPlant")).toBeGreaterThanOrEqual(4);
    expect(lobby.furniture.find((p) => p.type === "receptionDesk")).toMatchObject({ x: -9, z: 10.5 });
  });

  it("keeps the walkway from the doorway to the lift clear", () => {
    for (const p of lobby.furniture) if (p.footprint) expect(rectsOverlap(p.footprint, LOBBY_WALKWAY)).toBe(false);
    for (let z = LOBBY_WALKWAY.z0; z <= 16.5; z += 0.25) expect(isInteriorWalkable(0, z, 0, 0)).toBe(true);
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
    // The jamb lines at z = 17 and z = 19.3 stop a body (radius 0.3) at |x| > 1.7.
    for (const z of [17, 19.3]) {
      expect(isInteriorWalkable(1.6, z, 0, 0)).toBe(true);
      expect(isInteriorWalkable(1.75, z, 0, 0)).toBe(false);
      expect(isInteriorWalkable(-1.75, z, 0, 0)).toBe(false);
    }
  });

  it("blocks the Core, opens the cabin through its door, and leaves the centre open", () => {
    const f = liftFrame(0);
    expect(isInteriorWalkable(3.5, -14, 0, 0)).toBe(false); // Core mass beside the cabin
    expect(isInteriorWalkable(0, f.core.z0 + 0.1, 0, 0)).toBe(false); // shaft wall on the facade
    expect(isInteriorWalkable(...centreOf(f.liftLobby), 0, 0)).toBe(true);
    expect(isInteriorWalkable(f.rideStand[0], f.rideStand[1], 0, 0)).toBe(true);
    expect(rectContains(f.cabinZone, f.rideStand[0], f.rideStand[1])).toBe(true);
    // Where the old Core stood, the lobby is open floor.
    expect(isInteriorWalkable(0, 0, 0, 0)).toBe(true);
  });

  it("has a walkable route from the entrance corridor to the lift cabin", () => {
    const from: [number, number] = rectCenter(ENTRANCE_CORRIDOR);
    expect(findPathBfs(lobby, from, liftFrame(0).rideStand)).toBe(true);
  });

  it("recovers an unwalkable point to a walkable one", () => {
    for (const [x, z] of [[3.5, -14], [0, -16.8], [-9, 10.5], [40, 40]] as const) {
      const [nx, nz] = nearestWalkable(x, z, 0, 0);
      expect(isInteriorWalkable(nx, nz, 0, 0)).toBe(true);
    }
    expect(insideOctagon(0, 0)).toBe(true);
  });
});
