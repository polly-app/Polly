import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tt } from "..";
import { botMatch } from "./bot";

const def = tt.tableTennis;
type S = tt.TTState;
const none = [null, null] as const;

function stepN(s: S, n: number, inputs: readonly (tt.PaddlePose | null)[] = none) {
  const events: tt.TTEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = def.step(s, inputs);
    s = r.s;
    events.push(...r.events);
  }
  return { s, events };
}

describe("match flow", () => {
  it("the seed picks the first server; the match starts with the ball held", () => {
    const servers = new Set<number>();
    for (let seed = 0; seed < 20; seed++) {
      const s = def.init(seed);
      servers.add(s.rules.firstServer);
      expect(s.phase).toBe("hold");
      expect(s.ball.live).toBe(false);
      expect(s.rules.server).toBe(s.rules.firstServer);
    }
    expect(servers).toEqual(new Set([0, 1]));
  });

  it("holds, tosses, and gives the point away when the server misses", () => {
    const s0 = def.init(3);
    const server = s0.rules.server;
    let r = stepN(s0, tt.HOLD_TICKS - 1);
    expect(r.s.phase).toBe("hold");
    r = stepN(r.s, 1);
    expect(r.s.phase).toBe("toss");
    expect(r.events).toEqual([{ k: "serve", seat: server }]);
    expect(r.s.ball.v[1]).toBeGreaterThanOrEqual(tt.TOSS_VY_MIN);
    expect(r.s.ball.v[1]).toBeLessThanOrEqual(tt.TOSS_VY_MAX);
    // Nobody swings: the toss falls out.
    r = stepN(r.s, 60);
    const point = r.events.find((e) => e.k === "point");
    expect(point).toEqual({ k: "point", winner: server === 0 ? 1 : 0, reason: "missed-serve", score: server === 0 ? [0, 1] : [1, 0] });
    expect(r.events.some((e) => e.k === "bounce")).toBe(false);
    expect(r.s.phase).toBe("dead");
  });

  it("the held ball follows the server's paddle height and side, behind the end line", () => {
    const s0 = def.init(3);
    const seat = s0.rules.server;
    const pose = tt.mouseToPose(seat, 0.9, 0.2);
    const inputs: (tt.PaddlePose | null)[] = [null, null];
    inputs[seat] = pose;
    const r = def.step(s0, inputs);
    expect(r.s.ball.p[1]).toBeCloseTo(pose.p[1] + tt.HOLD_UP, 9);
    expect(r.s.ball.p[2]).toBeCloseTo(pose.p[2], 9);
    expect(Math.abs(r.s.ball.p[0])).toBeGreaterThan(tt.TABLE_HALF_L);
    expect(r.s.paddles[seat].at).toBe(1);
  });

  it("clamps inputs into the seat's box", () => {
    const wild: tt.PaddlePose = { p: [5, 9, -9], n: [0, 0, 2], v: [99, 0, 0] };
    const r = def.step(def.init(1), [wild, wild]);
    for (const seat of [0, 1] as const) {
      expect(tt.inBox(seat, r.s.paddles[seat].p)).toBe(true);
      expect(Math.hypot(...r.s.paddles[seat].n)).toBeCloseTo(1, 9);
      expect(Math.hypot(...r.s.paddles[seat].v)).toBeLessThanOrEqual(tt.PADDLE_MAX_SPEED + 1e-9);
    }
  });

  it("pauses after a point for DEAD_TICKS, then holds for the next serve; serve passes after 2", () => {
    let s = def.init(5);
    const first = s.rules.server;
    for (let pt = 1; pt <= 4; pt++) {
      // Step to the point (a missed toss), then through the pause.
      let r = stepN(s, 1);
      while (!r.events.some((e) => e.k === "point")) r = stepN(r.s, 1);
      expect(r.s.phase).toBe("dead");
      const deadAt = r.s.tick;
      r = stepN(r.s, tt.DEAD_TICKS - 1);
      expect(r.s.phase).toBe("dead");
      r = stepN(r.s, 1);
      expect(r.s.phase).toBe("hold");
      expect(r.s.tick - deadAt).toBe(tt.DEAD_TICKS);
      expect(r.s.serves).toBe(pt);
      expect(r.s.rules.score[0] + r.s.rules.score[1]).toBe(pt);
      expect(r.s.rules.server).toBe(tt.serverFor(r.s.rules.score, first));
      s = r.s;
    }
    // After 4 points the serve has gone across and back.
    expect(s.rules.server).toBe(first);
  });

  it("is deterministic: the same seed and inputs give the same states", () => {
    fc.assert(
      fc.property(fc.integer(), fc.array(fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })), { minLength: 1, maxLength: 30 }), (seed, moves) => {
        const run = () => {
          let s = def.init(seed);
          for (let i = 0; i < 300; i++) {
            const [u, w] = moves[i % moves.length];
            s = def.step(s, i % 2 ? none : [tt.mouseToPose(0, u, w), tt.mouseToPose(1, w, u)]).s;
          }
          return s;
        };
        expect(run()).toEqual(run());
      }),
      { numRuns: 20 },
    );
  });
});

describe("a full match between two scripted bots (server side)", () => {
  it("plays to 11, won by 2, with real rallies, and ends", () => {
    const m = botMatch(11, { swing: 3, miss: 0.15 });
    expect(m.s.phase).toBe("over");
    expect(def.isOver(m.s)).toBe(true);
    const [a, b] = m.s.rules.score;
    expect(Math.max(a, b)).toBeGreaterThanOrEqual(11);
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
    expect(m.s.rules.winner).toBe(a > b ? 0 : 1);
    // Rallies happen: more hits than points, and no claim was refused.
    expect(m.hits).toBeGreaterThan(2 * (a + b));
    expect(m.refused).toBe(0);
    const over = m.events.filter((e) => e.k === "over");
    expect(over).toEqual([{ k: "over", winner: m.s.rules.winner, score: [a, b] }]);
    // Scores in point events only ever go up by one.
    let prev = 0;
    for (const e of m.events) if (e.k === "point") expect(e.score[0] + e.score[1]).toBe(++prev);
  });

  it("a stepped-but-otherwise idle match stays over", () => {
    const m = botMatch(4, { swing: 4, miss: 0.3 });
    expect(m.s.phase).toBe("over");
    const r = stepN(m.s, 60, [tt.restPose(0), tt.restPose(1)]);
    expect(r.events).toEqual([]);
    expect(r.s.phase).toBe("over");
    expect(r.s.rules).toEqual(m.s.rules);
  });
});
