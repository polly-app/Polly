import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CABIN, CABIN_FRONT_Z, CORE, DOOR_HALF, LIFT_LOBBY } from "../dimensions";
import { layoutFor } from "../layouts";
import { lobbyLayout } from "../lobby";
import { clearHeight, coreBlockers } from "../shell";
import { specialLayout } from "../specialLayout";

// Feature: hq-ceo-office-dollhouse-amenity, Property 3: The shell, the Core and the lift are the same on every level

describe("the shell on every level", () => {
  const level = fc.integer({ min: 0, max: 27 });
  const seed = fc.integer({ min: -1000, max: 9999 });
  const lobbyCore = lobbyLayout().walkable.blockers.filter((b) => b.kind === "core");

  it("has the same Lift_Lobby, Core blocks and cabin walls", () => {
    fc.assert(
      fc.property(level, seed, (L, s) => {
        const layout = layoutFor(L, s);
        expect(layout.level).toBe(L);
        expect(layout.liftLobby).toEqual(LIFT_LOBBY);
        const core = layout.walkable.blockers.filter((b) => b.kind === "core");
        // The same blocks as the lobby (the Core, the alcove sides and the cabin walls), as rectangles...
        expect(core.map((b) => b.rect)).toEqual(lobbyCore.map((b) => b.rect));
        // ...as high as the level's ceiling.
        for (const b of core) expect(b.height).toBeCloseTo(clearHeight(L), 9);
        expect(core).toEqual(coreBlockers(clearHeight(L)));
        // Spot checks against the constants: the Core mass and the cabin walls.
        expect(core.some((b) => b.rect.x0 === CORE.x0 && b.rect.z0 === CORE.z0)).toBe(true);
        expect(core.some((b) => b.rect.x0 === CABIN.x1 && b.rect.z0 === CABIN.z0)).toBe(true);
        expect(core.some((b) => b.rect.x1 === -DOOR_HALF && b.rect.z1 === CABIN_FRONT_Z)).toBe(true);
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
