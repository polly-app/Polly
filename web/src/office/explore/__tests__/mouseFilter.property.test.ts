// Feature: office-performance-and-feel, Property 20: Mouse filter conserves user motion
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { filterDelta, initialMouse, LOOK_TAU, type MouseState, noteWarp, smooth } from "../mouseFilter";

/** One pointer event of hand motion (px), optionally preceded by a cursor warp toward the middle. */
type Ev = { ux: number; uy: number; gap: number; warp: { len: number; angle: number; late: boolean } | null };

const ev = fc.record({
  ux: fc.double({ min: -40, max: 40, noNaN: true }),
  uy: fc.double({ min: -40, max: 40, noNaN: true }),
  gap: fc.double({ min: 0.002, max: 0.02, noNaN: true }),
  // Recentres only happen once the cursor is 18% of the view from the middle: offsets of 150 px and up.
  warp: fc.option(
    fc.record({ len: fc.double({ min: 150, max: 900, noNaN: true }), angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), late: fc.boolean() }),
    { nil: null, freq: 4 },
  ),
});

/**
 * Feeds the stream through the filter the way input.ts does. A warp's offset shows up in the
 * movement of the next event; its notice from the app arrives before that event or right after.
 */
function feed(events: Ev[]): { sumX: number; sumY: number; userX: number; userY: number; perEvent: [number, number, number, number][] } {
  let s: MouseState = initialMouse();
  let t = 0;
  let sumX = 0;
  let sumY = 0;
  let userX = 0;
  let userY = 0;
  const perEvent: [number, number, number, number][] = [];
  for (const e of events) {
    t += e.gap;
    const wx = e.warp ? Math.cos(e.warp.angle) * e.warp.len : 0;
    const wy = e.warp ? Math.sin(e.warp.angle) * e.warp.len : 0;
    if (e.warp && !e.warp.late) {
      const n = noteWarp(s, wx, wy, t);
      s = n.state;
      sumX += n.correctX;
      sumY += n.correctY;
    }
    const f = filterDelta(s, { dx: e.ux + wx, dy: e.uy + wy }, t);
    s = f.state;
    sumX += f.userDx;
    sumY += f.userDy;
    perEvent.push([f.userDx, f.userDy, e.ux, e.uy]);
    if (e.warp?.late) {
      const n = noteWarp(s, wx, wy, t + 0.001);
      s = n.state;
      sumX += n.correctX;
      sumY += n.correctY;
    }
    userX += e.ux;
    userY += e.uy;
  }
  return { sumX, sumY, userX, userY, perEvent };
}

describe("Property 20: mouse filter", () => {
  it("applies all of the hand's motion, within 1 px, whatever warps are interleaved", () => {
    fc.assert(
      fc.property(fc.array(ev, { minLength: 1, maxLength: 300 }), (events) => {
        const r = feed(events);
        expect(Math.abs(r.sumX - r.userX)).toBeLessThanOrEqual(1);
        expect(Math.abs(r.sumY - r.userY)).toBeLessThanOrEqual(1);
      }),
      { numRuns: 300 },
    );
  });

  it("takes out only the warp: an event that carries a warp still yields that event's own hand motion", () => {
    fc.assert(
      fc.property(fc.array(ev.map((e) => (e.warp ? { ...e, warp: { ...e.warp, late: false } } : e)), { minLength: 1, maxLength: 200 }), (events) => {
        for (const [dx, dy, ux, uy] of feed(events).perEvent) {
          expect(Math.abs(dx - ux)).toBeLessThan(1e-6);
          expect(Math.abs(dy - uy)).toBeLessThan(1e-6);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("is the identity with no warps (pointer lock in a plain browser)", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: -500, max: 500, noNaN: true })), { maxLength: 200 }), (moves) => {
        let s = initialMouse();
        let t = 0;
        for (const [dx, dy] of moves) {
          t += 0.008;
          const f = filterDelta(s, { dx, dy }, t);
          s = f.state;
          expect(f.userDx).toBe(dx);
          expect(f.userDy).toBe(dy);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("smoothing reaches 95% of a step within 50 ms and gives back everything it was given", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -2000, max: 2000, noNaN: true }).filter((v) => Math.abs(v) > 1),
        fc.array(fc.double({ min: 1 / 240, max: 1 / 30, noNaN: true }), { minLength: 1, maxLength: 20 }),
        (step, dts) => {
          let s = initialMouse();
          let t = 0;
          let sum = 0;
          let k = 0;
          let first = true;
          let at95 = -1;
          while (t < 1) {
            const dt = dts[k++ % dts.length];
            const r = smooth(s, first ? step : 0, first ? step / 2 : 0, dt, LOOK_TAU);
            first = false;
            s = r.state;
            sum += r.outDx;
            t += dt;
            if (at95 < 0 && Math.abs(sum) >= Math.abs(step) * 0.95) at95 = t;
          }
          // Frames are sampled: the first frame at or after 50 ms has 95% applied.
          const frameAfter50 = (() => {
            let tt = 0;
            let i = 0;
            while (tt < 0.05 - 1e-12) tt += dts[i++ % dts.length];
            return tt;
          })();
          expect(at95).toBeGreaterThan(0);
          expect(at95).toBeLessThanOrEqual(frameAfter50 + 1e-9);
          expect(Math.abs(sum - step)).toBeLessThan(1e-6);
          expect(s.smoothX).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
