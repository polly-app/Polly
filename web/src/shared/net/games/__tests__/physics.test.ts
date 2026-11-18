import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tt } from "..";
import type { Vec3 } from "../vec";

const { stepBall, DT, TABLE_TOP, TABLE_Y, TABLE_HALF_L, TABLE_HALF_W, BALL_R, NET_H, TABLE_E } = tt;
type Ball = tt.Ball;
type Ev = tt.PhysEvent;

/** Steps a ball until `until` says stop or `max` ticks pass; returns the ball and every event. */
function fly(ball: Ball, max = 240, until: (e: Ev[]) => boolean = () => false) {
  const events: Ev[] = [];
  for (let i = 0; i < max; i++) {
    const r = stepBall(ball, DT);
    ball = r.ball;
    events.push(...r.events);
    if (until(r.events)) break;
  }
  return { ball, events };
}

const live = (p: Vec3, v: Vec3): Ball => ({ p, v, live: true });

describe("free flight", () => {
  it("falls under gravity and is slowed by drag", () => {
    const b = fly(live([0, 5, 0], [0, 0, 0]), 30).ball;
    // Without drag: 0.5 s at g gives 4.905 m/s down; drag (k v^2, about 2.7 m/s^2 at 4.4 m/s)
    // takes some off.
    expect(b.v[1]).toBeLessThan(-4.3);
    expect(b.v[1]).toBeGreaterThan(-4.905);
    const fast = stepBall(live([0, 3, 0], [20, 0, 0]), DT).ball;
    expect(fast.v[0]).toBeLessThan(20);
    expect(fast.v[0]).toBeGreaterThan(19);
  });

  it("approaches the terminal speed sqrt(g / k)", () => {
    const b = fly(live([0, 500, 0], [0, 0, 0]), 600, () => false).ball;
    expect(-b.v[1]).toBeCloseTo(Math.sqrt(tt.GRAVITY / tt.DRAG_K), 1);
  });

  it("is deterministic: the same ball gives the same result, bit for bit", () => {
    fc.assert(
      fc.property(
        fc.tuple(fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: 0.3, max: 2, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true })),
        fc.tuple(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -10, max: 10, noNaN: true }), fc.double({ min: -5, max: 5, noNaN: true })),
        (p, v) => {
          expect(fly(live(p, v), 90)).toEqual(fly(live(p, v), 90));
        },
      ),
    );
  });
});

describe("table", () => {
  it("bounces a dropped ball with the table's restitution and reports the side", () => {
    const r = fly(live([-0.6, 1.2, 0.2], [0, 0, 0]), 120, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "bounce", side: 0 }]);
    // Bounced during the step, then rose for the rest of it.
    expect(r.ball.p[1]).toBeGreaterThanOrEqual(TABLE_TOP);
    expect(r.ball.p[1]).toBeLessThan(TABLE_TOP + 0.05);
    // Impact speed is about sqrt(2 g h) less drag; the rebound keeps TABLE_E of it.
    const impact = Math.sqrt(2 * tt.GRAVITY * (1.2 - TABLE_TOP));
    expect(r.ball.v[1]).toBeGreaterThan(0.85 * TABLE_E * impact);
    expect(r.ball.v[1]).toBeLessThan(TABLE_E * impact);
    const other = fly(live([0.6, 1.2, 0.2], [0, 0, 0]), 120, (e) => e.length > 0);
    expect(other.events).toEqual([{ k: "bounce", side: 1 }]);
  });

  it("comes to rest instead of bouncing forever", () => {
    const r = fly(live([0.5, 1, 0], [0, 0, 0]), 600);
    expect(r.ball.p[1]).toBeCloseTo(TABLE_TOP, 6);
    expect(r.ball.v[1]).toBe(0);
  });

  it("never lets a fast ball through the table top (swept)", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -TABLE_HALF_L + 0.05, max: TABLE_HALF_L - 0.05, noNaN: true }),
        fc.double({ min: -TABLE_HALF_W + 0.05, max: TABLE_HALF_W - 0.05, noNaN: true }),
        fc.double({ min: 1, max: 25, noNaN: true }),
        (x, z, speed) => {
          if (Math.abs(x) < 0.1) return; // keep clear of the net
          // Start just above the surface, heading straight down: one step would cross it.
          const r = stepBall(live([x, TABLE_TOP + 0.01, z], [0, -speed, 0]), DT);
          expect(r.events).toEqual([{ k: "bounce", side: x < 0 ? 0 : 1 }]);
          expect(r.ball.p[1]).toBeGreaterThanOrEqual(TABLE_TOP - 1e-9);
          expect(r.ball.v[1]).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });

  it("does not bounce off the table past its edge", () => {
    const r = fly(live([TABLE_HALF_L + 0.05, 1, 0], [0, 0, 0]), 120, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "out" }]);
  });
});

describe("net", () => {
  it("stops a low ball on the side it came from", () => {
    const r = fly(live([-0.5, TABLE_Y + 0.08, 0], [8, 0, 0]), 10, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "net" }]);
    expect(r.ball.p[0]).toBeLessThan(0);
    expect(r.ball.v[0]).toBeLessThan(0);
    expect(Math.abs(r.ball.v[0])).toBeLessThan(1);
  });

  it("lets a ball clipping the net top roll over, slowed", () => {
    const y = TABLE_Y + NET_H + BALL_R * 0.7;
    const r = fly(live([0.06, y, 0], [-4, 0, 0]), 10, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "net" }]);
    expect(r.ball.p[0]).toBeLessThan(0);
    expect(r.ball.v[0]).toBeLessThan(0);
    expect(Math.abs(r.ball.v[0])).toBeLessThan(4 * tt.NET_CLIP_KEEP + 0.1);
  });

  it("is missed by a ball that passes over it", () => {
    const r = fly(live([-0.5, TABLE_Y + NET_H + 0.1, 0], [8, 0, 0]), 10);
    expect(r.events.some((e) => e.k === "net")).toBe(false);
    expect(r.ball.p[0]).toBeGreaterThan(0);
  });

  it("covers the overhang past the side lines", () => {
    const r = fly(live([-0.5, TABLE_Y + 0.08, TABLE_HALF_W + 0.1], [8, 0, 0]), 10, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "net" }]);
  });

  it("never lets a fast low ball through (swept), from either side", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 25, noNaN: true }),
        fc.double({ min: TABLE_Y + BALL_R, max: TABLE_Y + NET_H - 0.005, noNaN: true }),
        fc.double({ min: -TABLE_HALF_W, max: TABLE_HALF_W, noNaN: true }),
        fc.constantFrom(-1, 1),
        (speed, y, z, side) => {
          const start: Vec3 = [side * 0.15, y, z];
          let ball = live(start, [-side * speed, 0, 0]);
          for (let i = 0; i < 3; i++) ball = stepBall(ball, DT).ball;
          expect(Math.sign(ball.p[0])).toBe(side);
        },
      ),
    );
  });
});

describe("out", () => {
  it("goes out once below the table top off the table, and reports it only once", () => {
    const r = fly(live([-1.6, 1, 0], [-1, 0, 0]), 240);
    expect(r.events).toEqual([{ k: "out" }]);
    expect(r.ball.live).toBe(false);
  });

  it("goes out far from the table even when high", () => {
    const r = fly(live([0, 3, 0], [20, 5, 0]), 60, (e) => e.length > 0);
    expect(r.events).toEqual([{ k: "out" }]);
    expect(r.ball.p[1]).toBeGreaterThan(TABLE_Y);
  });

  it("reports nothing for a dead ball, which settles on the floor", () => {
    const r = fly({ p: [-0.5, 1.2, 0], v: [3, 0, 0], live: false }, 600);
    expect(r.events).toEqual([]);
    expect(r.ball.p[1]).toBeCloseTo(BALL_R, 6);
  });
});

describe("sweptPaddle", () => {
  const n: Vec3 = [1, 0, 0];
  const pad: Vec3 = [-1.7, 1, 0];

  it("finds a ball crossing the face", () => {
    const t = tt.sweptPaddle([-1.5, 1, 0.02], [-1.8, 1, 0.02], pad, pad, n);
    expect(t).not.toBeNull();
    // The ball's surface meets the face when its centre is BALL_R in front: (0.2 - 0.02) / 0.3.
    expect(t as number).toBeCloseTo(0.6, 9);
  });

  it("misses a ball passing beside the disc or moving away", () => {
    expect(tt.sweptPaddle([-1.5, 1, 0.3], [-1.8, 1, 0.3], pad, pad, n)).toBeNull();
    expect(tt.sweptPaddle([-1.65, 1, 0], [-1.4, 1, 0], pad, pad, n)).toBeNull();
    expect(tt.sweptPaddle([-1.4, 1, 0], [-1.6, 1, 0], pad, pad, n)).toBeNull();
  });

  it("counts the paddle's own motion: a swing into a still ball", () => {
    const ball: Vec3 = [-1.6, 1, 0];
    expect(tt.sweptPaddle(ball, ball, [-1.75, 1, 0], [-1.5, 1, 0], n)).not.toBeNull();
  });

  it("never misses a fast ball through the disc (swept)", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 25, noNaN: true }), fc.double({ min: -0.07, max: 0.07, noNaN: true }), (speed, off) => {
        // Step a ball from in front of the paddle to behind it: some step must find the contact.
        let hits = 0;
        for (let x = pad[0] + 0.3; x > pad[0] - 0.3; x -= speed * DT) {
          if (tt.sweptPaddle([x, 1 + off, 0], [x - speed * DT, 1 + off, 0], pad, pad, n) !== null) hits++;
        }
        expect(hits).toBeGreaterThanOrEqual(1);
      }),
    );
  });
});
