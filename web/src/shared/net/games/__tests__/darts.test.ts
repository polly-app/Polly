import { describe, expect, it } from "vitest";
import { BOARD, land, scoreAt, segmentCentre, SEGMENTS } from "../darts/board";
import * as darts from "../darts/rules";
import { readFlick, readPullPush, tiltToAim, type MotionSample } from "../darts/flick";
import { makeRng } from "../rand";
import type { Seat } from "../types";

const seats = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ kind: "person", id: `p${i}`, name: `P${i}` }));

describe("dartboard", () => {
  it("scores regulation rings and the standard order", () => {
    expect(scoreAt(0, 0).label).toBe("BULL");
    expect(scoreAt(0, 0).points).toBe(50);
    expect(scoreAt(0.01, 0)).toMatchObject({ label: "25", points: 25 });
    expect(scoreAt(0, 0.103)).toMatchObject({ label: "T20", points: 60 });
    expect(scoreAt(0, 0.166)).toMatchObject({ label: "D20", points: 40 });
    expect(scoreAt(0, 0.05)).toMatchObject({ label: "20", points: 20 });
    expect(scoreAt(0, -0.103)).toMatchObject({ label: "T3", points: 9 });
    expect(scoreAt(0.103, 0)).toMatchObject({ label: "T6", points: 18 });
    expect(scoreAt(-0.05, 0)).toMatchObject({ label: "11", points: 11 });
    expect(scoreAt(0, 0.2)).toMatchObject({ label: "MISS", points: 0 });
    expect(scoreAt(0, BOARD.doubleOut + 0.0001).label).toBe("MISS");
    for (const seg of SEGMENTS) {
      const [x, y] = segmentCentre(seg, 2);
      expect(scoreAt(x, y).label).toBe(`D${seg}`);
      const [tx, ty] = segmentCentre(seg, 3);
      expect(scoreAt(tx, ty).label).toBe(`T${seg}`);
    }
  });

  it("lands clean throws near the aim, weak ones low and strong ones high", () => {
    const n = 300;
    const mean = (power: number, wobble: number) => {
      const rng = makeRng(42);
      let sx = 0;
      let sy = 0;
      let spread = 0;
      for (let i = 0; i < n; i++) {
        const [x, y] = land([0, 0.1], power, wobble, rng);
        sx += x;
        sy += y;
        spread += Math.abs(x);
      }
      return { x: sx / n, y: sy / n, spread: spread / n };
    };
    const clean = mean(0.62, 0);
    expect(Math.abs(clean.y - 0.1)).toBeLessThan(0.003);
    expect(mean(0.2, 0).y).toBeCloseTo(0.1 - 0.12, 2);
    expect(mean(1, 0).y).toBeCloseTo(0.2, 2);
    expect(mean(0.62, 1).spread).toBeGreaterThan(clean.spread * 4);
  });

  it("clamps the aim to the board's surround", () => {
    const [x, y] = land([3, 0], 0.62, 0, makeRng(1));
    expect(Math.sqrt(x * x + y * y)).toBeLessThan(0.3);
  });
});

describe("301", () => {
  it("three darts a turn, then the next player", () => {
    let s = darts.init(seats(2), {}, 7);
    for (let i = 0; i < 3; i++) s = darts.apply(s, 0, { k: "throw", aim: [0, 0.05], power: 0.62, wobble: 0 })!.s;
    expect(s.turn).toBe(1);
    expect(s.scores[0]).toBeLessThan(301);
    expect(s.prev?.darts).toHaveLength(3);
    expect(darts.apply(s, 0, { k: "throw", aim: [0, 0], power: 0.62, wobble: 0 })).toBeNull();
  });

  it("a bust scores nothing and ends the turn", () => {
    for (let seed = 1; seed < 50; seed++) {
      const s: darts.State = { ...darts.init(seats(2), {}, seed), scores: [10, 301], turnStartScore: 10 };
      const r = darts.apply(s, 0, { k: "throw", aim: [0, 0], power: 0.62, wobble: 0 })!;
      const ev = r.events[0] as Extract<darts.Event, { k: "dart" }>;
      if (ev.label === "BULL" || ev.label === "25") {
        expect(ev.bust).toBe(true);
        expect(ev.points).toBe(0);
        expect(r.s.scores[0]).toBe(10);
        expect(r.s.turn).toBe(1);
        return;
      }
    }
    throw new Error("no bull in 50 seeds");
  });

  it("exactly zero wins and records the checkout", () => {
    for (let seed = 1; seed < 200; seed++) {
      const s: darts.State = { ...darts.init(seats(3), {}, seed), scores: [50, 301, 301], turnStartScore: 50 };
      const r = darts.apply(s, 0, { k: "throw", aim: [0, 0], power: 0.62, wobble: 0 })!;
      if (r.s.winner === 0) {
        expect(r.s.best).toBe(50);
        expect(r.events).toContainEqual({ k: "over", winner: 0 });
        expect(darts.apply(r.s, 1, { k: "throw", aim: [0, 0], power: 0.62, wobble: 0 })).toBeNull();
        return;
      }
    }
    throw new Error("no bullseye in 200 seeds");
  });

  it("the same seed lands the same dart", () => {
    const s = darts.init(seats(2), {}, 99);
    const a = darts.apply(s, 0, { k: "throw", aim: [0.02, 0.1], power: 0.7, wobble: 0.3 })!;
    const b = darts.apply(s, 0, { k: "throw", aim: [0.02, 0.1], power: 0.7, wobble: 0.3 })!;
    expect(a.events).toEqual(b.events);
    expect(a.s.seed).not.toBe(s.seed);
  });

  it("a player leaving: the rest play on, one left wins", () => {
    let s = darts.init(seats(3), {}, 1);
    s = darts.drop(s, 0).s;
    expect(s.players).toBe(2);
    expect(s.turn).toBe(0);
    const last = darts.drop(s, 1);
    expect(last.s.winner).toBe(0);
  });
});

describe("flick and pull-push", () => {
  const sample = (t: number, fwd: number, ax = 0, gamma = 0): MotionSample => ({ t, ax, ay: 0, az: -fwd, beta: 60, gamma });

  it("tilt maps 20 degrees to 0.2 m from the calibration", () => {
    expect(tiltToAim(80, 10, { beta: 60, gamma: 0 })).toEqual([0.1, 0.2]);
    expect(tiltToAim(0, -90, { beta: 60, gamma: 0 })).toEqual([-0.25, -0.25]);
  });

  it("reads a forward flick; a gentle move is not one", () => {
    const flick = [sample(0, 0), sample(40, 2), sample(80, 10), sample(120, 30), sample(160, 12), sample(200, 1)];
    const t = readFlick(flick)!;
    expect(t.power).toBeGreaterThan(0.5);
    expect(t.power).toBeLessThan(0.8);
    expect(t.wobble).toBeLessThan(0.1);
    expect(readFlick([sample(0, 0), sample(50, 4), sample(100, 6), sample(150, 3)])).toBeNull();
  });

  it("sideways motion and twist at release add wobble", () => {
    const shaky = [sample(0, 0), sample(40, 2), sample(80, 10, 8, -10), sample(120, 30, 14, 5), sample(160, 12, 6, 15)];
    expect(readFlick(shaky)!.wobble).toBeGreaterThan(0.5);
  });

  it("pull down then push up: speed is power, drift is wobble", () => {
    const pts = [
      { t: 0, x: 100, y: 100 },
      { t: 100, x: 100, y: 140 },
      { t: 200, x: 100, y: 160 },
      { t: 240, x: 100, y: 100 },
      { t: 280, x: 100, y: 20 },
    ];
    const t = readPullPush(pts)!;
    expect(t.power).toBeGreaterThan(0.5);
    expect(t.wobble).toBe(0);
    const drift = readPullPush(pts.map((p, i) => (i > 2 ? { ...p, x: p.x + 60 } : p)))!;
    expect(drift.wobble).toBeGreaterThan(0.5);
    expect(readPullPush(pts.slice(0, 2))).toBeNull();
    expect(readPullPush([{ t: 0, x: 0, y: 0 }, { t: 50, x: 0, y: 10 }, { t: 100, x: 0, y: -50 }])).toBeNull();
  });
});
