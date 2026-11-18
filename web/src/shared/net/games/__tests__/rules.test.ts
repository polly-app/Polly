import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tt } from "..";

type Rules = tt.Rules;
type Seat = tt.Seat;
const { onBounce, onHit, onNet, onOut, award, serverFor, winnerOf } = tt;

const start = (server: Seat = 0): Rules => ({
  score: [0, 0],
  firstServer: server,
  server,
  lastHitter: null,
  serving: false,
  bounces: [0, 0],
  netOnServe: false,
  winner: null,
});

type Act = ["hit", Seat] | ["bounce", Seat] | ["net"] | ["out"];

/** Runs actions until one decides the rally; returns the outcome (or null) and the rules. */
function play(r: Rules, acts: Act[]) {
  for (const a of acts) {
    const s = a[0] === "hit" ? onHit(r, a[1]) : a[0] === "bounce" ? onBounce(r, a[1]) : a[0] === "net" ? onNet(r) : onOut(r);
    r = s.r;
    if (s.outcome) return { r, outcome: s.outcome };
  }
  return { r, outcome: null };
}

describe("scoring", () => {
  it("wins at 11 by 2", () => {
    expect(winnerOf([11, 9])).toBe(0);
    expect(winnerOf([9, 11])).toBe(1);
    expect(winnerOf([11, 10])).toBeNull();
    expect(winnerOf([10, 10])).toBeNull();
    expect(winnerOf([12, 10])).toBe(0);
    expect(winnerOf([15, 17])).toBe(1);
    expect(winnerOf([11, 0])).toBe(0);
    expect(winnerOf([10, 0])).toBeNull();
  });

  it("award adds the point, sets the next server and the winner", () => {
    let r = start(1);
    for (let i = 0; i < 11; i++) r = award(r, 0);
    expect(r.score).toEqual([11, 0]);
    expect(r.winner).toBe(0);
    expect(r.lastHitter).toBeNull();
  });

  it("any sequence of points ends once a side leads by 2 at 11 or more, and not before", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<Seat>(0, 1), { maxLength: 60 }), (pts) => {
        let r = start(0);
        for (const p of pts) {
          if (r.winner !== null) break;
          r = award(r, p);
          const [a, b] = r.score;
          const done = (a >= 11 || b >= 11) && Math.abs(a - b) >= 2;
          expect(r.winner !== null).toBe(done);
        }
      }),
    );
  });
});

describe("serve rotation", () => {
  it("changes every 2 points", () => {
    const seq = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]].map(([a, b]) => serverFor([a, b], 0));
    expect(seq).toEqual([0, 0, 1, 1, 0, 0]);
    expect(serverFor([0, 0], 1)).toBe(1);
    expect(serverFor([1, 1], 1)).toBe(0);
  });

  it("changes every point from 10-10", () => {
    // 20 points played: 10 turns of 2, so the first server serves again at 10-10.
    expect(serverFor([10, 10], 0)).toBe(0);
    expect(serverFor([11, 10], 0)).toBe(1);
    expect(serverFor([11, 11], 0)).toBe(0);
    expect(serverFor([12, 11], 0)).toBe(1);
    expect(serverFor([10, 10], 1)).toBe(1);
    expect(serverFor([10, 11], 1)).toBe(0);
  });

  it("before deuce, depends only on the points played", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10 }), fc.integer({ min: 0, max: 9 }), (a, b) => {
        expect(serverFor([a, b], 0)).toBe(serverFor([b, a], 0));
        expect(serverFor([a, b], 0)).toBe(Math.floor((a + b) / 2) % 2);
      }),
    );
  });
});

describe("serve", () => {
  it("a good serve: own side, then the receiver's, then the return", () => {
    const r = play(start(0), [["hit", 0], ["bounce", 0], ["bounce", 1], ["hit", 1]]);
    expect(r.outcome).toBeNull();
    expect(r.r.serving).toBe(false);
    expect(r.r.lastHitter).toBe(1);
  });

  it("faults when it does not bounce on the server's side first", () => {
    expect(play(start(0), [["hit", 0], ["bounce", 1]]).outcome).toEqual({ k: "point", winner: 1, reason: "fault" });
  });

  it("faults when it bounces twice on the server's side", () => {
    expect(play(start(0), [["hit", 0], ["bounce", 0], ["bounce", 0]]).outcome).toEqual({ k: "point", winner: 1, reason: "fault" });
  });

  it("is a let when it touches the net and lands in", () => {
    const r = play(start(1), [["hit", 1], ["bounce", 1], ["net"], ["bounce", 0]]);
    expect(r.outcome).toEqual({ k: "let" });
  });

  it("is lost when it touches the net and does not land in", () => {
    expect(play(start(1), [["hit", 1], ["bounce", 1], ["net"], ["bounce", 1]]).outcome).toEqual({ k: "point", winner: 0, reason: "fault" });
    expect(play(start(1), [["hit", 1], ["bounce", 1], ["net"], ["out"]]).outcome).toEqual({ k: "point", winner: 0, reason: "net" });
  });

  it("is lost when the server misses the toss", () => {
    expect(play(start(1), [["out"]]).outcome).toEqual({ k: "point", winner: 0, reason: "missed-serve" });
  });

  it("only the server can strike the toss", () => {
    const r = play(start(0), [["hit", 1]]);
    expect(r.outcome).toBeNull();
    expect(r.r.lastHitter).toBeNull();
  });

  it("is won when the receiver lets a good serve go", () => {
    expect(play(start(0), [["hit", 0], ["bounce", 0], ["bounce", 1], ["out"]]).outcome).toEqual({ k: "point", winner: 0, reason: "missed" });
    expect(play(start(0), [["hit", 0], ["bounce", 0], ["bounce", 1], ["bounce", 1]]).outcome).toEqual({ k: "point", winner: 0, reason: "double-bounce" });
  });

  it("is won when the receiver touches a serve that has not bounced on their side (it was long)", () => {
    expect(play(start(0), [["hit", 0], ["bounce", 0], ["hit", 1]]).outcome).toEqual({ k: "point", winner: 1, reason: "long" });
  });
});

describe("rally", () => {
  const rally = (): Rules => play(start(0), [["hit", 0], ["bounce", 0], ["bounce", 1], ["hit", 1]]).r;

  it("a return must bounce once on the far side", () => {
    const r = play(rally(), [["bounce", 0], ["hit", 0], ["bounce", 1], ["hit", 1]]);
    expect(r.outcome).toBeNull();
    expect(r.r.lastHitter).toBe(1);
  });

  it("loses on the hitter's own side", () => {
    expect(play(rally(), [["bounce", 1]]).outcome).toEqual({ k: "point", winner: 0, reason: "own-side" });
  });

  it("loses when out before the far side", () => {
    expect(play(rally(), [["out"]]).outcome).toEqual({ k: "point", winner: 0, reason: "out" });
  });

  it("net touches in a rally change nothing", () => {
    const r = play(rally(), [["net"], ["bounce", 0]]);
    expect(r.outcome).toBeNull();
  });

  it("wins on a double bounce or a miss", () => {
    expect(play(rally(), [["bounce", 0], ["bounce", 0]]).outcome).toEqual({ k: "point", winner: 1, reason: "double-bounce" });
    expect(play(rally(), [["bounce", 0], ["out"]]).outcome).toEqual({ k: "point", winner: 1, reason: "missed" });
  });

  it("loses on a double hit", () => {
    expect(play(rally(), [["hit", 1]]).outcome).toEqual({ k: "point", winner: 0, reason: "double-hit" });
  });

  it("does nothing once the game is won", () => {
    const won: Rules = { ...rally(), winner: 0 };
    for (const a of [["hit", 0], ["bounce", 1], ["out"]] as Act[]) expect(play(won, [a]).outcome).toBeNull();
  });
});
