import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { replay, StateHistory, tt } from "..";
import type { Vec3 } from "../vec";

const def = tt.tableTennis;
type S = tt.TTState;
type Pose = tt.PaddlePose;
const speed = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

describe("reflect", () => {
  it("returns a ball off a still paddle with the paddle's restitution", () => {
    const v = tt.reflect([-6, 0, 0], [1, 0, 0], [0, 0, 0]);
    expect(v[0]).toBeCloseTo(6 * tt.PADDLE_E, 9);
    expect(v[1]).toBeCloseTo(0, 9);
  });

  it("uses whichever side of the face the ball meets", () => {
    expect(tt.reflect([-6, 0, 0], [-1, 0, 0], [0, 0, 0])).toEqual(tt.reflect([-6, 0, 0], [1, 0, 0], [0, 0, 0]));
  });

  it("hits harder with a faster swing", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 5, noNaN: true }), fc.double({ min: 0.1, max: 5, noNaN: true }), (a, d) => {
        const n: Vec3 = [1, 0, 0];
        expect(tt.reflect([-5, -1, 0], n, [a + d, 0, 0])[0]).toBeGreaterThan(tt.reflect([-5, -1, 0], n, [a, 0, 0])[0]);
      }),
    );
  });

  it("lets the face angle set the direction", () => {
    const left = tt.reflect([-6, 0, 0], tt.faceNormal(0, -0.4, 0), [0, 0, 0]);
    const right = tt.reflect([-6, 0, 0], tt.faceNormal(0, 0.4, 0), [0, 0, 0]);
    // Seat 0's right is +z.
    expect(right[2]).toBeGreaterThan(0.5);
    expect(left[2]).toBeLessThan(-0.5);
  });

  it("never exceeds the ball's top speed", () => {
    expect(speed(tt.reflect([-25, 0, 0], [1, 0, 0], [12, 0, 0]))).toBeLessThanOrEqual(tt.BALL_MAX_SPEED + 1e-9);
  });
});

describe("aim help", () => {
  const pos = fc.tuple(fc.constant(-1.6), fc.double({ min: 0.85, max: 1.45, noNaN: true }), fc.double({ min: -0.5, max: 0.5, noNaN: true }));

  it("a fair forward rally swing lands on the far half", () => {
    fc.assert(
      fc.property(
        pos,
        fc.tuple(fc.double({ min: 3, max: 14, noNaN: true }), fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -1.5, max: 1.5, noNaN: true })),
        (p, v) => {
          const out = tt.aimHelp(p, v, 0, false);
          expect(tt.landsRight(p, out, 0, false)).toBe(true);
        },
      ),
    );
  });

  it("a fair serve bounces on the server's half, then the receiver's", () => {
    fc.assert(
      fc.property(
        pos,
        fc.tuple(fc.double({ min: 1.5, max: 8, noNaN: true }), fc.double({ min: -2.5, max: 1, noNaN: true }), fc.double({ min: -0.8, max: 0.8, noNaN: true })),
        (p, v) => {
          const out = tt.aimHelp(p, v, 0, true);
          expect(tt.landsRight(p, out, 0, true)).toBe(true);
        },
      ),
    );
  });

  it("works the same for seat 1, mirrored", () => {
    const p: Vec3 = [1.6, 1.1, 0.2];
    const out = tt.aimHelp(p, [-9, 2, -0.5], 1, false);
    expect(tt.landsRight(p, out, 1, false)).toBe(true);
  });

  it("leaves a shot that already lands alone, and swings away from the opponent", () => {
    const p: Vec3 = [-1.6, 1.0, 0];
    const good = tt.aimedArc(p, 0.9, 0.3, 6);
    expect(tt.landsRight(p, good, 0, false)).toBe(true);
    expect(tt.aimHelp(p, good, 0, false)).toBe(good);
    const back: Vec3 = [-3, 1, 0];
    expect(tt.aimHelp(p, back, 0, false)).toBe(back);
    const long: Vec3 = [15, 3, 0];
    expect(tt.aimHelp(p, long, 0, false, 0)).toBe(long);
  });

  it("keeps the player's side: a shot heading left lands left", () => {
    const p: Vec3 = [-1.6, 1.0, 0];
    const l = tt.aimHelp(p, [14, 3, -3], 0, false);
    const r = tt.aimHelp(p, [14, 3, 3], 0, false);
    expect((tt.landing(p, l) as Vec3)[2]).toBeLessThan(-0.3);
    expect((tt.landing(p, r) as Vec3)[2]).toBeGreaterThan(0.3);
  });
});

/** A rally state: seat 1 has just hit, the ball has bounced on seat 0's side and is coming at them. */
function incoming(): { h: StateHistory<S, Pose>; s: S } {
  const base = def.init(2);
  const ball: tt.Ball = { p: [-1.5, 1.0, 0.05], v: [-5, -0.5, 0], live: true };
  const rules: tt.Rules = { ...base.rules, lastHitter: 1, serving: false, bounces: [1, 0] };
  const pad0: tt.Paddle = { p: [-1.62, 1.0, 0.05], n: [1, 0, 0], v: [0, 0, 0], at: 0 };
  const s: S = { ...base, tick: 0, phase: "rally", ball, rules, paddles: [pad0, base.paddles[1]] };
  const h = new StateHistory<S, Pose>(def.historyTicks);
  h.push(0, s);
  return { h, s };
}

/** Steps the history forward `n` ticks with no inputs. */
function advance(h: StateHistory<S, Pose>, n: number) {
  for (let i = 0; i < n; i++) {
    const t = h.latestTick;
    h.setInputs(t, [null, null]);
    h.push(t + 1, def.step(h.at(t) as S, [null, null]).s);
  }
}

const claimAt = (tick: number, p: Vec3, vel: Vec3 = [3, 0, 0]): tt.HitClaim => ({ tick, pose: { p, n: [1, 0, 0] }, vel });

describe("checkClaim", () => {
  it("accepts a fair hit and returns the state at its tick with the ball going back", () => {
    const { h, s } = incoming();
    advance(h, 3);
    const at = h.at(1) as S;
    const r = def.checkClaim(h, 0, claimAt(1, [at.ball.p[0] - 0.05, at.ball.p[1], at.ball.p[2]]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tick).toBe(1);
    expect(r.s.ball.v[0]).toBeGreaterThan(0);
    expect(r.s.rules.lastHitter).toBe(0);
    expect(r.events).toEqual([{ k: "hit", seat: 0 }]);
    expect(s.rules.lastHitter).toBe(1); // the input state is untouched
  });

  it("refuses a claim that is too old or too far ahead", () => {
    const { h } = incoming();
    advance(h, tt.claimMaxAge() + 2);
    const now = h.latestTick;
    const p = (h.at(0) as S).ball.p;
    expect(def.checkClaim(h, 0, claimAt(now - tt.claimMaxAge() - 1, p))).toEqual({ ok: false, why: "too old" });
    expect(def.checkClaim(h, 0, claimAt(now + tt.CLAIM_MAX_AHEAD + 1, p))).toEqual({ ok: false, why: "too new" });
  });

  it("a phone seat's slack widens the age window", () => {
    const { h } = incoming();
    advance(h, tt.claimMaxAge() + 3);
    const tick = h.latestTick - tt.claimMaxAge() - 2;
    const b = (h.at(tick) as S).ball;
    const c = claimAt(tick, [b.p[0] - 0.05, b.p[1], b.p[2]]);
    expect(def.checkClaim(h, 0, c)).toEqual({ ok: false, why: "too old" });
    // The ball has moved on by then, but the window rule passes; any refusal is for another reason.
    const r = def.checkClaim(h, 0, c, { slackMs: 80 });
    if (!r.ok) expect(r.why).not.toBe("too old");
  });

  it("applies a claim from a tick ahead at the newest tick", () => {
    const { h } = incoming();
    advance(h, 1);
    const b = (h.at(1) as S).ball;
    const r = def.checkClaim(h, 0, claimAt(2, [b.p[0] - 0.05, b.p[1], b.p[2]]));
    expect(r.ok && r.tick).toBe(1);
  });

  it("refuses when it is not the hitter's turn or the ball is not coming at them", () => {
    const { h, s } = incoming();
    const p = s.ball.p;
    expect(def.checkClaim(h, 1, claimAt(0, p))).toMatchObject({ ok: false });
    const mine = new StateHistory<S, Pose>(10);
    mine.push(0, { ...s, rules: { ...s.rules, lastHitter: 0 } });
    expect(def.checkClaim(mine, 0, claimAt(0, p))).toEqual({ ok: false, why: "not your turn" });
    const away = new StateHistory<S, Pose>(10);
    away.push(0, { ...s, ball: { ...s.ball, v: [5, 0, 0] } });
    expect(def.checkClaim(away, 0, claimAt(0, p))).toEqual({ ok: false, why: "ball moving away" });
    const far = new StateHistory<S, Pose>(10);
    far.push(0, { ...s, ball: { ...s.ball, p: [0.5, 1, 0] } });
    expect(def.checkClaim(far, 0, claimAt(0, [-1.6, 1, 0]))).toEqual({ ok: false, why: "ball on the other side" });
    const dead = new StateHistory<S, Pose>(10);
    dead.push(0, { ...s, phase: "dead", ball: { ...s.ball, live: false } });
    expect(def.checkClaim(dead, 0, claimAt(0, p))).toEqual({ ok: false, why: "ball not in play" });
    expect(def.checkClaim(h, 2, claimAt(0, p))).toEqual({ ok: false, why: "not a seat" });
  });

  it("only the server may hit the toss", () => {
    const { s } = incoming();
    const toss = new StateHistory<S, Pose>(10);
    toss.push(0, { ...s, phase: "toss", rules: { ...s.rules, server: 1, lastHitter: null, bounces: [0, 0] } });
    expect(def.checkClaim(toss, 0, claimAt(0, s.ball.p))).toEqual({ ok: false, why: "not your serve" });
  });

  it("refuses a paddle out of reach of the ball", () => {
    const { h, s } = incoming();
    const reach = tt.PADDLE_R + tt.BALL_R + tt.REACH_TOL;
    const b = s.ball.p;
    expect(def.checkClaim(h, 0, claimAt(0, [b[0], b[1], b[2] + reach + 0.01]))).toEqual({ ok: false, why: "out of reach" });
    expect(def.checkClaim(h, 0, claimAt(0, [b[0], b[1], b[2] + reach - 0.01])).ok).toBe(true);
  });

  it("refuses a paddle outside its box or teleported from its last input", () => {
    const { s } = incoming();
    const ballIn = (p: Vec3, pad: Vec3, at: number) => {
      const h = new StateHistory<S, Pose>(40);
      h.push(30, { ...s, tick: 30, ball: { ...s.ball, p }, paddles: [{ ...s.paddles[0], p: pad, at }, s.paddles[1]] });
      return h;
    };
    // The ball over the table near the net: a paddle there is out of its box.
    expect(def.checkClaim(ballIn([-0.4, 1, 0], [-0.4, 1, 0], 30), 0, claimAt(30, [-0.4, 1, 0]))).toEqual({ ok: false, why: "paddle out of its box" });
    // The last input put the paddle at the far side of the box a tick ago.
    expect(def.checkClaim(ballIn([-1.6, 1, 0.9], [-1.6, 1, -0.9], 29), 0, claimAt(30, [-1.62, 1, 0.9]))).toEqual({ ok: false, why: "paddle moved too far" });
    // The same jump long after the last input is fine.
    expect(def.checkClaim(ballIn([-1.6, 1, 0.9], [-1.6, 1, -0.9], 10), 0, claimAt(30, [-1.62, 1, 0.9])).ok).toBe(true);
  });

  it("refuses a swing over the speed cap", () => {
    const { h, s } = incoming();
    const p: Vec3 = [s.ball.p[0] - 0.05, s.ball.p[1], s.ball.p[2]];
    expect(def.checkClaim(h, 0, claimAt(0, p, [tt.PADDLE_MAX_SPEED + 0.1, 0, 0]))).toEqual({ ok: false, why: "swing too fast" });
    expect(def.checkClaim(h, 0, claimAt(0, p, [tt.PADDLE_MAX_SPEED, 0, 0])).ok).toBe(true);
  });

  it("an accepted claim rewinds and replays to now, the same as if the hit had arrived in time", () => {
    const { h } = incoming();
    advance(h, 6);
    const b = (h.at(2) as S).ball;
    const c = claimAt(2, [b.p[0] - 0.05, b.p[1], b.p[2]]);
    const r = def.checkClaim(h, 0, c);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = replay(def, h, r.tick, r.s);
    expect(h.latestTick).toBe(6);
    // Fresh: the hit applied at tick 2, then 4 steps.
    let fresh = r.s;
    for (let i = 0; i < 4; i++) fresh = def.step(fresh, [null, null]).s;
    expect(out.s).toEqual(fresh);
    expect(out.s.ball.v[0]).toBeGreaterThan(0);
    expect(out.s.tick).toBe(6);
  });
});

describe("applyHit", () => {
  it("striking the toss starts the rally as a serve", () => {
    const base = def.init(9);
    const server = base.rules.server;
    const s: S = { ...base, phase: "toss", ball: { ...base.ball, live: true, v: [0, -1, 0] } };
    const f = tt.facing(server);
    const r = tt.applyHit(s, server, { p: s.ball.p, n: [f, 0, 0] }, [f * 3, 0, 0]);
    expect(r.s.phase).toBe("rally");
    expect(r.s.rules.serving).toBe(true);
    expect(r.s.rules.lastHitter).toBe(server);
    expect(tt.landsRight(r.s.ball.p, r.s.ball.v, server, true)).toBe(true);
  });

  it("a double hit loses the point at once", () => {
    const { s } = incoming();
    const mine: S = { ...s, rules: { ...s.rules, lastHitter: 0 } };
    const r = tt.applyHit(mine, 0, { p: s.ball.p, n: [1, 0, 0] }, [3, 0, 0]);
    expect(r.events.map((e) => e.k)).toEqual(["hit", "point"]);
    expect(r.s.phase).toBe("dead");
  });
});
