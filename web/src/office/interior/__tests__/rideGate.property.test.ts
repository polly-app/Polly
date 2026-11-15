import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isDestinationReady } from "../destinationReady";
import { RIDE, rideAdvance } from "../ride";
import { rideReady } from "../rideGate";

// Feature: office-performance-and-feel, Property 22: Ride gate.

const parts = fc.record({ mounted: fc.boolean(), compiled: fc.boolean(), texturesUploaded: fc.boolean(), collidersBuilt: fc.boolean() });

describe("ride gate", () => {
  it("is open only when all four parts are ready", () => {
    fc.assert(
      fc.property(parts, fc.boolean(), (p, cached) => {
        expect(rideReady(p, cached)).toBe(p.mounted && p.compiled && p.texturesUploaded && p.collidersBuilt);
        expect(rideReady(p, cached)).toBe(isDestinationReady(p));
      }),
    );
  });

  it("never lets the doors start opening while the gate is shut, and keeps the phase times when it is open", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.double({ min: 0, max: 0.2, noNaN: true }), parts), { minLength: 1, maxLength: 200 }), (steps) => {
        let t = 0;
        for (const [dt, p] of steps) {
          t = rideAdvance(t, dt, rideReady(p, false));
          if (!rideReady(p, false)) expect(t).toBeLessThanOrEqual(RIDE.travelEnd);
        }
      }),
    );
    // Ready from the start: the ride takes exactly RIDE.duration.
    let t = 0;
    let n = 0;
    while (t < RIDE.duration) {
      t = rideAdvance(t, 0.01, true);
      n += 1;
    }
    // 300 steps of 0.01 s, give or take one for floating-point rounding.
    expect(Math.abs(n - Math.round(RIDE.duration / 0.01))).toBeLessThanOrEqual(1);
  });
});
