import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layoutFor } from "../layouts";
import { backLine, liftFrame } from "../liftFrame";
import { clearHeight, coreBlockers } from "../shell";
import { plateFor } from "../specialFloors";
import { specialLayout } from "../specialLayout";

// Feature: hq-interior-redesign (amends hq-ceo-office-dollhouse-amenity Property 3): the Core and
// the lift sit on the back edge of the plate of every level, with the same offsets on every plate.

describe("the shell on every level", () => {
  const level = fc.integer({ min: 0, max: 27 });
  const seed = fc.integer({ min: -1000, max: 9999 });

  it("has the Lift_Lobby, Core blocks and cabin walls of its plate's Lift_Frame", () => {
    fc.assert(
      fc.property(level, seed, (L, s) => {
        const layout = layoutFor(L, s);
        const frame = liftFrame(L);
        expect(layout.level).toBe(L);
        expect(layout.liftLobby).toEqual(frame.liftLobby);
        const core = layout.walkable.blockers.filter((b) => b.kind === "core");
        // The Core blocks of the frame, as high as the level's ceiling.
        expect(core).toEqual(coreBlockers(frame, clearHeight(L)));
        for (const b of core) expect(b.height).toBeCloseTo(clearHeight(L), 9);
        // The Core stands on the back face of the plate, centred on x = 0.
        expect(frame.core.z0).toBeCloseTo(backLine(plateFor(L)), 9);
        expect(frame.core.x0 + frame.core.x1).toBeCloseTo(0, 9);
        // Spot checks: the Core mass, a cabin wall and the door jamb.
        expect(core.some((b) => b.rect.x0 === frame.core.x0 && b.rect.z0 === frame.core.z0)).toBe(true);
        expect(core.some((b) => b.rect.x0 === frame.cabin.x1 && b.rect.z0 === frame.cabin.z0)).toBe(true);
        expect(core.some((b) => b.rect.x1 === -frame.doorHalf && b.rect.z1 === frame.cabinFrontZ)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("returns the special layout whatever the seed on levels 26 and 27", () => {
    fc.assert(
      fc.property(fc.constantFrom(26, 27), seed, seed, (L, a, b) => {
        expect(layoutFor(L, a)).toEqual(specialLayout(L as 26 | 27));
        expect(layoutFor(L, a)).toBe(layoutFor(L, b));
      }),
      { numRuns: 100 },
    );
  });

  it("throws RangeError for a level outside 0 to 27", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: -1000, max: -1 }),
          fc.integer({ min: 28, max: 1000 }),
          fc.double({ min: 0, max: 27, noNaN: true }).filter((v) => !Number.isInteger(v)),
          fc.constantFrom(NaN, Infinity, -Infinity),
        ),
        seed,
        (L, s) => {
          expect(() => layoutFor(L, s)).toThrow(RangeError);
        },
      ),
      { numRuns: 100 },
    );
  });
});
