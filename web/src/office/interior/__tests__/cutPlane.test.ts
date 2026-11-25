// Feature: hq-ceo-office-dollhouse-amenity, Property 13: The cut plane keeps exactly the geometry at and below the current ceiling
import fc from "fast-check";
import { Plane, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CUT_OFF, CUT_PLANE, cutConstant } from "../cutPlane";
import { ceilingY, floorY } from "../dimensions";
import { CEO_LEVEL } from "../specialFloors";

const level = fc.integer({ min: 0, max: CEO_LEVEL });
const baseY = fc.double({ min: -50, max: 50, noNaN: true });
const EPS = 1e-6;

/** The plane as the renderer sees it: a point is kept when its signed distance is not negative. */
const keeps = (constant: number, y: number) => new Plane(new Vector3(0, -1, 0), constant).distanceToPoint(new Vector3(3, y, -7)) >= -EPS;

describe("Property 13: the cut plane", () => {
  it("keeps exactly the geometry at and below the ceiling of the level in the Dollhouse", () => {
    fc.assert(
      fc.property(level, baseY, fc.double({ min: -100, max: 400, noNaN: true }), (l, base, y) => {
        const top = base + ceilingY(l, 0);
        // Points within 1e-3 of the cut are covered by the boundary test below.
        fc.pre(Math.abs(y - top) > 1e-3);
        expect(keeps(cutConstant(true, l, base), y)).toBe(y < top);
      }),
      { numRuns: 300 },
    );
  });

  it("keeps the ceiling underside and removes anything above it", () => {
    fc.assert(
      fc.property(level, baseY, (l, base) => {
        const c = cutConstant(true, l, base);
        expect(c).toBeCloseTo(base + ceilingY(l, 0), 9);
        expect(keeps(c, base + ceilingY(l, 0))).toBe(true);
        expect(keeps(c, base + ceilingY(l, 0) + 0.01)).toBe(false);
        // The floor surface of the level itself is always kept.
        expect(keeps(c, floorY(l, base))).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("keeps every point outside the Dollhouse, so the HQ is drawn unchanged", () => {
    fc.assert(
      fc.property(level, baseY, fc.double({ min: -100, max: 400, noNaN: true }), (l, base, y) => {
        const c = cutConstant(false, l, base);
        expect(c).toBe(CUT_OFF);
        expect(keeps(c, y)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("starts with the shared plane switched off", () => {
    expect(CUT_PLANE.constant).toBe(CUT_OFF);
    expect(CUT_PLANE.normal.toArray()).toEqual([0, -1, 0]);
    expect(keeps(CUT_PLANE.constant, 400)).toBe(true);
  });

  it("never reaches the floor surface of the next level", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 24 }), baseY, (l, base) => {
        // The stacked storeys 0 .. 25. The Game Room (26) and the Meeting floor (28) are drawn in
        // office storeys (25 and 1), and the CEO office (27) on row 38: none is the next level up.
        const next = l + 1;
        expect(cutConstant(true, l, base)).toBeLessThanOrEqual(floorY(next, base) + EPS);
      }),
      { numRuns: 200 },
    );
  });
});
