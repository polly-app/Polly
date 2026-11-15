// Feature: office-performance-and-feel, Property 19: Occlusion easing is smooth and monotone
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cameraLayout } from "../interiorObstacles";
import {
  initialOcclusion,
  isCameraOccluder,
  OCCLUDER_MIN_EXTENT,
  OCCLUDER_MIN_TOP,
  OCCLUSION,
  type OcclusionHit,
  type OcclusionState,
  stepOcclusion,
} from "../occlusionEase";
import { layoutFor } from "../../interior/layouts";

const D = 4.4;
const cfg = { defaultDistance: D, ...OCCLUSION };

/** A stretch of frames with one ray result: clear, or a surface at `at` with near-plane slack `slack`. */
type Segment = { frames: number; hit: { at: number; slack: number } | null };

const segment = fc.record({
  frames: fc.integer({ min: 1, max: 90 }),
  hit: fc.option(fc.record({ at: fc.double({ min: 0.3, max: D, noNaN: true }), slack: fc.double({ min: 0, max: 0.6, noNaN: true }) }), { nil: null }),
});

type Frame = { t: number; dt: number; hit: OcclusionHit | null; goalAge: number; s: OcclusionState; prev: OcclusionState };

/** Runs the easing over the segments with random frame times; records every frame. */
function run(segments: Segment[], dts: number[]): Frame[] {
  let s = initialOcclusion(D);
  let t = 0;
  let k = 0;
  let goalAge = 0;
  let lastGoal: number | null = null;
  const out: Frame[] = [];
  for (const seg of segments) {
    const hit = seg.hit ? { distance: seg.hit.at, limit: seg.hit.at + seg.hit.slack } : null;
    for (let i = 0; i < seg.frames; i++) {
      const dt = dts[k++ % dts.length];
      const goal = hit ? hit.distance : null;
      goalAge = goal !== null && goal === lastGoal ? goalAge + dt : dt;
      lastGoal = goal;
      const prev = s;
      s = stepOcclusion(s, hit, dt, cfg);
      t += dt;
      out.push({ t, dt, hit, goalAge, s, prev });
    }
  }
  return out;
}

const dtList = fc.array(fc.double({ min: 1 / 240, max: 1 / 20, noNaN: true }), { minLength: 1, maxLength: 40 });

describe("Property 19: occlusion easing", () => {
  it("never grows during an Obstruction_Event, reaches the clear distance within 0.15 s and never passes the near-plane limit", () => {
    fc.assert(
      fc.property(fc.array(segment, { minLength: 1, maxLength: 20 }), dtList, (segments, dts) => {
        for (const f of run(segments, dts)) {
          if (f.prev.obstructed && f.s.obstructed) expect(f.s.distance).toBeLessThanOrEqual(f.prev.distance + 1e-9);
          if (f.hit) {
            expect(f.s.distance).toBeLessThanOrEqual((f.hit.limit ?? Infinity) + 1e-9);
            // The same surface for 0.15 s: the camera is at (or in front of) the clear distance.
            if (f.goalAge >= OCCLUSION.inTime + 1e-9) expect(f.s.distance).toBeLessThanOrEqual(f.hit.distance + 1e-6);
          }
          expect(f.s.distance).toBeGreaterThanOrEqual(0);
          expect(f.s.distance).toBeLessThanOrEqual(D + 1e-9);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("moves in, then back out, with at most one reversal per Obstruction_Event", () => {
    fc.assert(
      fc.property(fc.array(segment, { minLength: 1, maxLength: 20 }), dtList, (segments, dts) => {
        const frames = run(segments, dts);
        // Split the run at each event start; count direction changes of the distance within each part.
        let reversals = 0;
        let lastSign = 0;
        for (const f of frames) {
          if (!f.prev.obstructed && f.s.obstructed) {
            reversals = 0;
            lastSign = 0;
          }
          const d = f.s.distance - f.prev.distance;
          const sign = Math.abs(d) < 1e-9 ? 0 : Math.sign(d);
          if (sign !== 0) {
            if (lastSign !== 0 && sign !== lastSign) reversals++;
            lastSign = sign;
          }
          expect(reversals).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("eases back out to the default distance in 0.4 s to 0.8 s after an event ends", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.3, max: D - 0.5, noNaN: true }), fc.integer({ min: 10, max: 60 }), dtList, (at, frames, dts) => {
        let s = initialOcclusion(D);
        let k = 0;
        for (let i = 0; i < frames; i++) s = stepOcclusion(s, { distance: at }, dts[k++ % dts.length], cfg);
        // Clear from here on: the event ends after the hold, then the ease out runs.
        let t = 0;
        let ended = -1;
        let back = -1;
        while (t < 3 && back < 0) {
          const dt = dts[k++ % dts.length];
          const was = s.obstructed;
          s = stepOcclusion(s, null, dt, cfg);
          t += dt;
          if (was && !s.obstructed) ended = t;
          if (ended >= 0 && t > ended && Math.abs(s.distance - D) < 1e-9) back = t - ended;
        }
        expect(ended).toBeGreaterThan(0);
        expect(back).toBeGreaterThanOrEqual(0.4);
        expect(back).toBeLessThanOrEqual(0.8);
      }),
      { numRuns: 200 },
    );
  });

  it("leaves low and small interior objects out of the camera occluders", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 4, noNaN: true }),
        fc.double({ min: 0.01, max: 4, noNaN: true }),
        fc.double({ min: 0.01, max: 4, noNaN: true }),
        (top, ex, ez) => {
          const occludes = isCameraOccluder({ top, extentX: ex, extentZ: ez, interior: true });
          if (top < OCCLUDER_MIN_TOP || Math.max(ex, ez) < OCCLUDER_MIN_EXTENT) expect(occludes).toBe(false);
          else expect(occludes).toBe(true);
          expect(isCameraOccluder({ top, extentX: ex, extentZ: ez, interior: false })).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("tests the camera against each blocker's real height: the camera layout drops only low or small blockers", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 27 }), fc.integer({ min: 0, max: 9999 }), (level, seed) => {
        const layout = layoutFor(level, seed);
        const cam = cameraLayout(layout);
        for (const b of layout.walkable.blockers) {
          const kept = cam.walkable.blockers.includes(b);
          const big = b.height >= OCCLUDER_MIN_TOP && Math.max(b.rect.x1 - b.rect.x0, b.rect.z1 - b.rect.z0) >= OCCLUDER_MIN_EXTENT;
          expect(kept).toBe(big);
        }
        // Walls and the core always stay.
        expect(cam.walkable.blockers.filter((b) => b.kind !== "furniture")).toEqual(layout.walkable.blockers.filter((b) => b.kind !== "furniture"));
        // The layout itself is untouched.
        expect(layoutFor(level, seed)).toBe(layout);
      }),
      { numRuns: 100 },
    );
  });
});
