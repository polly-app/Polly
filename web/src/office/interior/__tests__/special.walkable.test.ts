import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BODY_RADIUS, WALL_INSET } from "../dimensions";
import { insideOctagon } from "../geom";
import { interiorCast } from "../interiorRay";
import { isInteriorWalkable, nearestWalkable } from "../interiorWalkable";
import { layoutFor } from "../layouts";
import { clearHeight } from "../shell";
import { plateFor } from "../specialFloors";

// Feature: hq-ceo-office-dollhouse-amenity, Property 4: Walkability and the camera ray follow the plate of the level

/**
 * The walkable test written out from the plate numbers and the layout data only: the body is a
 * circle of BODY_RADIUS, kept that far inside the wall octagon and that far from every blocker.
 * A blocker is its rect, turned by `angle` (radians) about the rect's centre when it has one.
 */
function oracle(x: number, z: number, level: number, seed: number): boolean {
  const plate = plateFor(level);
  const layout = layoutFor(level, seed);
  const half = plate.half - WALL_INSET - BODY_RADIUS;
  const diag = plate.diag - (WALL_INSET + BODY_RADIUS) * Math.SQRT2;
  const inPlate = Math.abs(x) <= half && Math.abs(z) <= half && Math.abs(x) + Math.abs(z) <= diag;
  const inExtension = layout.walkable.extensions.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  if (!inPlate && !inExtension) return false;
  return !layout.walkable.blockers.some(({ rect: r, angle = 0 }) => {
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    // The point in the blocker's own frame (turned back by its angle).
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const lx = c * (x - cx) - s * (z - cz);
    const lz = s * (x - cx) + c * (z - cz);
    const ox = Math.max(Math.abs(lx) - (r.x1 - r.x0) / 2, 0);
    const oz = Math.max(Math.abs(lz) - (r.z1 - r.z0) / 2, 0);
    return Math.hypot(ox, oz) < BODY_RADIUS;
  });
}

describe("plate-aware walkability", () => {
  const level = fc.integer({ min: 0, max: 27 });
  const seed = fc.integer({ min: 0, max: 9999 });
  const coord = fc.double({ min: -18, max: 21, noNaN: true });

  it("equals the oracle built from the plate and the layout", () => {
    fc.assert(
      fc.property(level, seed, coord, coord, (L, s, x, z) => {
        expect(isInteriorWalkable(x, z, L, s)).toBe(oracle(x, z, L, s));
      }),
      { numRuns: 300 },
    );
  });

  it("never lets anyone stand outside the octagon of a special plate", () => {
    fc.assert(
      fc.property(fc.constantFrom(26, 27), seed, coord, coord, (L, s, x, z) => {
        const plate = plateFor(L);
        const outside = Math.abs(x) > plate.half || Math.abs(z) > plate.half || Math.abs(x) + Math.abs(z) > plate.diag;
        if (outside) expect(isInteriorWalkable(x, z, L, s)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("lets Plate_0 reach farther than the upper plates", () => {
    expect(isInteriorWalkable(12, 10, 5, 0)).toBe(true);
    // The Game Room is on Plate_0 too (its bowling lanes stand there); the CEO office is not.
    expect(isInteriorWalkable(-12, 10, 26, 0)).toBe(true);
    expect(isInteriorWalkable(12, 10, 27, 0)).toBe(false);
  });
});

describe("plate-aware camera ray", () => {
  it("ends inside the octagon of the plate of the level", () => {
    // Level 0 is left out: its front doorway lets a ray leave the building by design.
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 27 }),
        fc.integer({ min: 0, max: 9999 }),
        fc.double({ min: -18, max: 18, noNaN: true }),
        fc.double({ min: -18, max: 18, noNaN: true }),
        fc.double({ min: 0, max: Math.PI * 2, noNaN: true }),
        fc.double({ min: -Math.PI / 2, max: Math.PI / 2, noNaN: true }),
        (L, s, x, z, yaw, pitch) => {
          const layout = layoutFor(L, s);
          const [ox, oz] = nearestWalkable(x, z, L, s);
          const oy = Math.min(1.6, clearHeight(L) - 0.1);
          const dx = Math.cos(pitch) * Math.sin(yaw);
          const dy = Math.sin(pitch);
          const dz = Math.cos(pitch) * Math.cos(yaw);
          const maxDist = 100;
          const t = interiorCast(layout, ox, oy, oz, dx, dy, dz, maxDist);
          expect(t).toBeGreaterThanOrEqual(0);
          expect(t).toBeLessThanOrEqual(maxDist);
          expect(insideOctagon(ox + dx * t, oz + dz * t, -1e-6, plateFor(L))).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });
});
