import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RIDE, rideAdvance } from "../ride";

// Feature: hq-lobby-lift-floors (First_Spec), Property 15: The ride waits for the destination

describe("rideAdvance", () => {
  it("never passes 2.5 s while the destination is not ready, and ends no earlier than max(3.0, r + 0.5)", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 8, noNaN: true }),
        fc.array(fc.double({ min: 1 / 240, max: 0.1, noNaN: true }), { minLength: 1, maxLength: 800 }),
        (readyAt, frames) => {
          let clock = 0;
          let wall = 0;
          let finishedAt: number | null = null;
          for (const dt of frames) {
            const ready = wall >= readyAt;
            clock = rideAdvance(clock, dt, ready);
            wall += dt;
            if (!ready) expect(clock).toBeLessThanOrEqual(RIDE.travelEnd);
            if (finishedAt === null && clock >= RIDE.duration) finishedAt = wall;
          }
          if (finishedAt !== null) expect(finishedAt).toBeGreaterThanOrEqual(Math.max(3.0, readyAt + 0.5) - 1e-9);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("only moves forward and stops at 3.0 s", () => {
    expect(rideAdvance(2.9, 1, true)).toBe(3.0);
    expect(rideAdvance(1, -5, true)).toBe(1);
    expect(rideAdvance(2.5, 1, false)).toBe(2.5);
  });
});
