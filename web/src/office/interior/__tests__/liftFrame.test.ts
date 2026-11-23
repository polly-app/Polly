import { describe, expect, it } from "vitest";
import { insideOctagon, rectContains, rectInsideOctagon } from "../geom";
import { isWalkableIn } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { CORE_DEPTH, CORE_HALF_W, backLine, centreOf, liftFrame, liftFrameFor } from "../liftFrame";
import { panelCount, wallLineCorners } from "../panelPosts";
import { PLATES } from "../specialFloors";

// Feature: hq-interior-redesign, Requirement 1: the lift core sits at the centre of the back edge.

describe("liftFrame", () => {
  it("puts the Core against the back face of every plate, centred on x = 0, doors facing +z", () => {
    for (const plate of PLATES) {
      const f = liftFrameFor(plate);
      const [a, b] = wallLineCorners(plate); // the back face, -x end to +x end
      expect(f.back).toBeCloseTo(a[1], 9);
      expect(f.core.z0).toBeCloseTo(f.back, 9);
      expect(f.core.z1 - f.core.z0).toBeCloseTo(CORE_DEPTH, 9);
      expect(f.core.x1).toBeCloseTo(CORE_HALF_W, 9);
      expect(f.core.x0).toBeCloseTo(-CORE_HALF_W, 9);
      // On the straight back face, not on a corner: the Core lies within the face's span.
      expect(f.core.x0).toBeGreaterThan(a[0]);
      expect(f.core.x1).toBeLessThan(b[0]);
      // The doors open toward +z, into the floor.
      expect(f.cabinFrontZ).toBeGreaterThan(f.cabin.z1);
      expect(f.recess.z0).toBeCloseTo(f.cabinFrontZ, 9);
      expect(f.liftLobby.z1).toBeGreaterThan(f.core.z1);
      expect(rectInsideOctagon(f.core, 0, plate)).toBe(true);
      expect(panelCount(plate, 0)).toBeGreaterThan(0);
    }
  });

  it("uses the same offsets from the Back_Line on every plate", () => {
    const rel = (i: 0 | 1 | 2) => {
      const f = liftFrameFor(PLATES[i]);
      const b = backLine(PLATES[i]);
      return [f.cabin.z0 - b, f.cabin.z1 - b, f.cabinFrontZ - b, f.liftLobby.z1 - b, f.rideStand[1] - b, f.cabinZone.z0 - b, f.aisle.z1 - b];
    };
    for (const i of [1, 2] as const) rel(i).forEach((v, k) => expect(v).toBeCloseTo(rel(0)[k], 9));
  });

  it("keeps the ride stand point in the cabin zone, inside the cabin", () => {
    for (const level of [0, 1, 25, 26, 27]) {
      const f = liftFrame(level);
      expect(rectContains(f.cabinZone, ...f.rideStand)).toBe(true);
      expect(rectContains(f.cabin, ...f.rideStand)).toBe(true);
      expect(insideOctagon(...f.rideStand)).toBe(true);
    }
  });

  it("leaves the Lift_Lobby and the ride stand point walkable on every level", () => {
    for (const level of [0, 1, 7, 25, 26, 27]) {
      const layout = layoutFor(level, 1000);
      const f = liftFrame(level);
      expect(isWalkableIn(layout, ...centreOf(f.liftLobby))).toBe(true);
      expect(isWalkableIn(layout, ...f.rideStand)).toBe(true);
    }
  });

  it("is cached per plate and throws for a level that is not one", () => {
    expect(liftFrame(3)).toBe(liftFrame(17));
    expect(liftFrame(26)).not.toBe(liftFrame(27));
    // Office floors past the named ones are on the office plate.
    expect(liftFrame(28)).toBe(liftFrame(3));
    expect(() => liftFrame(-1)).toThrow(RangeError);
  });
});
