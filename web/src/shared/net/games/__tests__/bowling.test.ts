import { describe, expect, it } from "vitest";
import { FULL_RACK, LANE } from "../bowling/lane";
import * as bowling from "../bowling/rules";
import { sheet } from "../bowling/score";
import { ballPath, countPins, simulate, type RollInput } from "../bowling/sim";
import { readSwipe, standFromDrag } from "../bowling/swipe";
import type { Seat } from "../types";

const sources = import.meta.glob<string>("../bowling/sim.ts", { query: "?raw", import: "default", eager: true });
const simSource = Object.values(sources)[0];

const pocketHook: RollInput = { stand: 0.3, aim: 0, speed: 7.5, curve: -0.4 };
const straightPocket: RollInput = { stand: 0.07, aim: 0, speed: 8, curve: 0 };

describe("bowling roll", () => {
  it("is deterministic: the same input and seed give the same frames", () => {
    const a = simulate(pocketHook, FULL_RACK, 1234);
    const b = simulate(pocketHook, FULL_RACK, 1234);
    expect(a.frames.length).toBeGreaterThan(60);
    expect(a.frames.length % 33).toBe(0);
    expect(Array.from(a.frames)).toEqual(Array.from(b.frames));
    expect(a.downMask).toBe(b.downMask);
  });

  it("uses no Math call but sqrt, abs, min and max, and no **", () => {
    expect(simSource.length).toBeGreaterThan(1000);
    const code = simSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const calls = [...code.matchAll(/Math\.(\w+)/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((c) => !["sqrt", "abs", "min", "max"].includes(c))).toEqual([]);
    expect(code).not.toMatch(/\*\*/);
  });

  it("strikes are common on a pocket hit, but not certain", () => {
    let strikes = 0;
    const n = 80;
    for (let seed = 1; seed <= n; seed++) if (simulate(pocketHook, FULL_RACK, seed * 7919).standingAfter === 0) strikes++;
    expect(strikes / n).toBeGreaterThan(0.4);
    expect(strikes / n).toBeLessThan(0.95);
  });

  it("the pocket beats a head-on hit", () => {
    const rate = (inp: RollInput) => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) n += countPins(simulate(inp, FULL_RACK, seed * 31).downMask);
      return n / 60;
    };
    expect(rate(pocketHook)).toBeGreaterThan(rate({ stand: 0, aim: 0, speed: 8, curve: 0 }));
    expect(rate(straightPocket)).toBeGreaterThan(8);
  });

  it("a wide aim goes in the gutter and knocks nothing", () => {
    const r = simulate({ stand: 0.4, aim: 0.05, speed: 8, curve: 0 }, FULL_RACK, 5);
    expect(r.gutter).toBe(true);
    expect(r.downMask).toBe(0);
    expect(r.standingAfter).toBe(FULL_RACK);
  });

  it("straight, fast and curved throws roll visibly differently", () => {
    const at = (inp: RollInput, y: number) => ballPath(simulate(inp, FULL_RACK, 3)).find((p) => p[1] >= y)!;
    const straight = { stand: 0.2, aim: 0, speed: 6, curve: 0 };
    const curved = { ...straight, curve: -0.8 };
    const fast = { ...straight, speed: 11 };
    expect(Math.abs(at(straight, LANE.length - 1)[0] - 0.2)).toBeLessThan(0.02);
    // The hook is late: little break by the middle, a lot by the pins.
    expect(Math.abs(at(curved, LANE.length / 2)[0] - at(straight, LANE.length / 2)[0])).toBeLessThan(0.02);
    expect(at(straight, LANE.length - 1)[0] - at(curved, LANE.length - 1)[0]).toBeGreaterThan(0.2);
    const pf = ballPath(simulate(fast, FULL_RACK, 3));
    const ps = ballPath(simulate(straight, FULL_RACK, 3));
    expect(pf.findIndex((p) => p[1] >= LANE.length - 2)).toBeLessThan(ps.findIndex((p) => p[1] >= LANE.length - 2));
    // A curve the other way breaks the other way.
    expect(at({ ...curved, stand: -0.2, curve: 0.8 }, LANE.length - 1)[0]).toBeGreaterThan(-0.05);
  });

  it("only standing pins are hit; pins already down stay down", () => {
    const standing = 0b1000000000; // the 10 pin alone
    const r = simulate({ stand: 0, aim: 0, speed: 8, curve: 0 }, standing, 9);
    expect(r.downMask & ~standing).toBe(0);
    expect(r.standingAfter).toBe(standing);
    const hit = simulate({ stand: 0.42, aim: 0.0, speed: 8, curve: 0 }, standing, 9);
    expect(hit.downMask).toBe(standing);
  });

  it("frames carry the ball and every pin", () => {
    const r = simulate(pocketHook, FULL_RACK, 77);
    expect(r.frames[0]).toBeCloseTo(pocketHook.stand, 1);
    expect(r.frames[1]).toBe(0);
    expect(r.frames[3 + 1]).toBeCloseTo(LANE.length, 3);
    const lastBallY = r.frames[r.frames.length - 33 + 1];
    expect(lastBallY).toBeGreaterThan(LANE.length);
  });
});

describe("ten-pin score", () => {
  it("a perfect game is 300", () => {
    expect(sheet(Array(12).fill(10), 10)).toMatchObject({ total: 300, done: true });
    expect(sheet(Array(12).fill(10), 10).marks[9]).toEqual(["X", "X", "X"]);
  });
  it("all spares", () => {
    const s = sheet(Array(21).fill(5), 10);
    expect(s.total).toBe(150);
    expect(s.marks[0]).toEqual(["5", "/"]);
    expect(s.marks[9]).toEqual(["5", "/", "5"]);
  });
  it("open frames, gutters and pending bonuses", () => {
    const s = sheet([10, 3, 4, 0, 0], 10);
    expect(s.totals.slice(0, 3)).toEqual([17, 24, 24]);
    expect(s.marks[2]).toEqual(["-", "-"]);
    expect(sheet([10, 3], 10).totals[0]).toBeNull();
    expect(sheet([7, 3], 10).totals[0]).toBeNull();
  });
  it("the tenth: strike then an open pair, and no third ball without a mark", () => {
    const nine = Array(18).fill(0);
    expect(sheet([...nine, 10, 3, 7], 10).marks[9]).toEqual(["X", "3", "/"]);
    expect(sheet([...nine, 10, 3, 7], 10).total).toBe(20);
    expect(sheet([...nine, 3, 4], 10)).toMatchObject({ total: 7, done: true });
  });
  it("5-frame games", () => {
    expect(sheet(Array(7).fill(10), 5)).toMatchObject({ total: 150, done: true });
  });
});

describe("bowling game", () => {
  const seats: Seat[] = [
    { kind: "person", id: "a", name: "A" },
    { kind: "person", id: "b", name: "B" },
  ];
  const wide: RollInput = { stand: 0.4, aim: 0.05, speed: 8, curve: 0 };

  it("two balls a frame, then the next player; callouts", () => {
    let s = bowling.init(seats, {}, 1);
    expect(bowling.apply(s, 1, { k: "throw", input: wide })).toBeNull();
    const r = bowling.apply(s, 0, { k: "throw", input: wide })!;
    const ev = r.events[0] as Extract<bowling.Event, { k: "roll" }>;
    expect(ev.callout).toBe("Gutter");
    expect(ev.reset).toBe("standing");
    expect(ev.seed).toBe(1);
    s = r.s;
    expect(s.ball).toBe(2);
    s = bowling.apply(s, 0, { k: "throw", input: wide })!.s;
    expect(s.turn).toBe(1);
    expect(s.ball).toBe(1);
    expect(s.standing).toBe(FULL_RACK);
  });

  it("the roll event replays to the same result on the client", () => {
    const r = bowling.apply(bowling.init(seats, {}, 4242), 0, { k: "throw", input: pocketHook })!;
    const ev = r.events[0] as Extract<bowling.Event, { k: "roll" }>;
    const replay = simulate(ev.input, ev.standingBefore, ev.seed);
    expect(replay.downMask).toBe(ev.downMask);
    expect(replay.standingAfter).toBe(ev.standingAfter);
  });

  it("a 5-frame game ends after every player's fifth frame", () => {
    let s = bowling.init(seats, { frames: 5 }, 1);
    let guard = 0;
    while (!s.done && guard++ < 100) s = bowling.apply(s, s.turn, { k: "throw", input: wide })!.s;
    expect(s.done).toBe(true);
    expect(s.rolls[0]).toHaveLength(10);
    expect(s.rolls[1]).toHaveLength(10);
    expect(bowling.view(s).totals).toEqual([0, 0]);
  });

  it("the tenth frame gives a third ball after a strike", () => {
    let s: bowling.State = { ...bowling.init(seats.slice(0, 1), {}, 1), players: 1, rolls: [Array(18).fill(0)], frame: 9 };
    // Force a strike: knock the whole rack by rolling at only the 1 pin left standing.
    s = { ...s, standing: 1 };
    const r = bowling.apply(s, 0, { k: "throw", input: { stand: 0, aim: 0, speed: 9, curve: 0 } })!;
    expect(r.s.ball).toBe(2);
    expect(r.s.standing).toBe(FULL_RACK);
  });

  it("splits", () => {
    expect(bowling.isSplit((1 << 6) | (1 << 9))).toBe(true); // 7-10
    expect(bowling.isSplit((1 << 3) | (1 << 4))).toBe(false); // 4-5
    expect(bowling.isSplit(1 | (1 << 6))).toBe(false); // head pin up
  });

  it("a leaver is taken out; one left wins", () => {
    const s = bowling.init([...seats, { kind: "person", id: "c", name: "C" }], {}, 1);
    const two = bowling.drop(s, 1).s;
    expect(two.players).toBe(2);
    const one = bowling.drop(two, 0);
    expect(one.s.done).toBe(true);
    expect(one.s.winner).toBe(0);
  });
});

describe("swipe reader", () => {
  const box = { w: 400, h: 600 };
  const line = (x0: number, x1: number, bow: number, ms = 300) =>
    Array.from({ length: 21 }, (_, i) => {
      const t = i / 20;
      return { t: t * ms, x: x0 + (x1 - x0) * t + bow * 4 * t * (1 - t), y: 550 - 400 * t };
    });

  it("a very short or very quick swipe is not a throw", () => {
    expect(readSwipe(line(200, 200, 0).slice(0, 4), box)).toBeNull();
    expect(readSwipe(line(200, 200, 0, 80), box)).toBeNull();
  });

  it("aim from direction, speed from the finger, curve by side", () => {
    const straight = readSwipe(line(200, 200, 0), box)!;
    expect(straight.aim).toBe(0);
    expect(Math.abs(straight.curve)).toBeLessThan(0.01);
    expect(readSwipe(line(200, 300, 0), box)!.aim).toBeGreaterThan(0);
    expect(readSwipe(line(200, 100, 0), box)!.aim).toBeLessThan(0);
    // Bowing right turns left at the end: a hook to the left (-), and the other way round.
    expect(readSwipe(line(200, 200, 60), box)!.curve).toBeLessThan(-0.5);
    expect(readSwipe(line(200, 200, -60), box)!.curve).toBeGreaterThan(0.5);
    expect(readSwipe(line(200, 200, 0, 150), box)!.speed).toBeGreaterThan(readSwipe(line(200, 200, 0, 600), box)!.speed);
  });

  it("stand from a drag across the box", () => {
    expect(standFromDrag(0, box)).toBe(-0.45);
    expect(standFromDrag(200, box)).toBe(0);
    expect(standFromDrag(400, box)).toBe(0.45);
  });
});
