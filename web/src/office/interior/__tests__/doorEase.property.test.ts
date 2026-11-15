import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { doorOffset, doorSpeed, smootherstep } from "../doorEase";
import { RIDE, rideCameraWeight } from "../ride";

// Feature: office-performance-and-feel, Property 21: Door easing.

describe("door easing", () => {
  it("starts at 0, ends at the open width, rises monotonically, with zero speed at both ends", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 5, noNaN: true }), fc.double({ min: 0.1, max: 2, noNaN: true }), (duration, width) => {
        expect(doorOffset(0, duration, width)).toBe(0);
        expect(doorOffset(-1, duration, width)).toBe(0);
        expect(doorOffset(duration, duration, width)).toBeCloseTo(width, 12);
        expect(doorOffset(duration * 2, duration, width)).toBeCloseTo(width, 12);
        expect(doorSpeed(0, duration, width)).toBe(0);
        expect(doorSpeed(duration, duration, width)).toBe(0);
        let last = 0;
        for (let i = 1; i <= 50; i++) {
          const v = doorOffset((duration * i) / 50, duration, width);
          expect(v).toBeGreaterThanOrEqual(last - 1e-12);
          last = v;
        }
      }),
    );
  });

  it("has a speed that matches the slope of the offset", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.05, max: 0.95, noNaN: true }), (u) => {
        const h = 1e-6;
        const slope = (smootherstep(u + h) - smootherstep(u - h)) / (2 * h);
        expect(doorSpeed(u, 1, 1)).toBeCloseTo(slope, 4);
      }),
    );
  });

  it("blends the ride camera continuously, with continuous speed, over the ride time", () => {
    const step = 1e-3;
    let prev = rideCameraWeight(0, false);
    let prevSlope = 0;
    expect(prev).toBe(0);
    for (let t = step; t <= RIDE.duration; t += step) {
      const w = rideCameraWeight(t, false);
      const slope = (w - prev) / step;
      expect(Math.abs(w - prev)).toBeLessThan(0.01);
      expect(Math.abs(slope - prevSlope)).toBeLessThan(0.5);
      prev = w;
      prevSlope = slope;
    }
    expect(rideCameraWeight(1.5, false)).toBe(1);
    expect(rideCameraWeight(RIDE.duration, false)).toBeCloseTo(0, 9);
    // Reduced motion: a switch, held until the doors open.
    expect(rideCameraWeight(0.01, true)).toBe(1);
    expect(rideCameraWeight(RIDE.travelEnd, true)).toBe(0);
  });
});
