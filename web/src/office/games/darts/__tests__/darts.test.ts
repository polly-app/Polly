// Darts on the floor (spec game-room-play, C2): board points to the floor's frame and back, a
// pointer ray onto the board, the flight from the hand, the rack's stick and pull, the aim
// throttle, and the score screen's painter.

import { describe, expect, it } from "vitest";
import type { StationView } from "../../../../shared/net";
import { segmentCentre } from "../../../../shared/net/games/darts/board";
import { gameRoomLayout } from "../../../interior/gameRoom";
import { AimThrottle } from "../aim";
import { boardToLocal, drops, FLIGHT_S, flightAt, handPoint, localToBoard, PULL_AFTER, PULL_S, rayToBoard, STICK_DEPTH, throwSpot } from "../flight";
import { paintDartsScore } from "../paint";
import { DartRack } from "../rack";

const d = gameRoomLayout().darts;

describe("the board in the floor's frame", () => {
  it("puts the bull at the board's centre and 20 at the top", () => {
    expect(boardToLocal(d.board, [0, 0])).toEqual([d.board.x, d.board.y, d.board.z]);
    const top = boardToLocal(d.board, segmentCentre(20, 1));
    expect(top[1]).toBeGreaterThan(d.board.y + 0.1);
    expect(Math.abs(top[0] - d.board.x)).toBeLessThan(1e-9);
  });

  it("puts the thrower's right on the board's +x", () => {
    // Someone looking at the board from the oche has the board's +x on their right: the face's
    // normal (sin yaw, cos yaw) turned a quarter, (cos yaw, -sin yaw).
    const [rx, rz] = [Math.cos(d.board.yaw), -Math.sin(d.board.yaw)];
    const six = boardToLocal(d.board, segmentCentre(6, 1));
    expect((six[0] - d.board.x) * rx + (six[2] - d.board.z) * rz).toBeGreaterThan(0.1);
    // And the thrower at the oche faces the board.
    const [fx, fz] = [Math.sin(d.oche.yaw), Math.cos(d.oche.yaw)];
    expect((d.board.x - d.oche.x) * fx + (d.board.z - d.oche.z) * fz).toBeCloseTo(2.37, 6);
  });

  it("goes there and back", () => {
    for (const at of [
      [0.1, -0.05],
      [-0.2, 0.17],
    ] as [number, number][]) {
      const back = localToBoard(d.board, boardToLocal(d.board, at, 0.01));
      expect(back[0]).toBeCloseTo(at[0], 9);
      expect(back[1]).toBeCloseTo(at[1], 9);
    }
  });

  it("meets a ray from the oche at the aimed point", () => {
    const eye: [number, number, number] = [d.oche.x, 1.6, d.oche.z + 0.6];
    const target = boardToLocal(d.board, [0.05, 0.08]);
    const dir: [number, number, number] = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const at = rayToBoard(d.board, eye, dir)!;
    expect(at[0]).toBeCloseTo(0.05, 6);
    expect(at[1]).toBeCloseTo(0.08, 6);
    expect(rayToBoard(d.board, eye, [-dir[0], -dir[1], -dir[2]])).toBe(null);
  });
});

describe("a throw", () => {
  it("flies from the hand to the board on an arc, point first", () => {
    const hand = handPoint(d.oche);
    const to = boardToLocal(d.board, [0, 0], -STICK_DEPTH);
    expect(flightAt(hand, to, 0).p).toEqual(hand);
    const end = flightAt(hand, to, 1).p;
    end.forEach((x, i) => expect(x).toBeCloseTo(to[i], 9));
    const mid = flightAt(hand, to, 0.5);
    expect(mid.p[1]).toBeGreaterThan((hand[1] + to[1]) / 2);
    // Toward the board, and the hand is behind the line on the thrower's right.
    const [fx, fz] = [Math.sin(d.oche.yaw), Math.cos(d.oche.yaw)];
    const [rx, rz] = [-Math.cos(d.oche.yaw), Math.sin(d.oche.yaw)];
    const along = (p: readonly number[]) => (p[0] - d.oche.x) * fx + (p[p.length - 1] - d.oche.z) * fz;
    expect(mid.dir[0] * fx + mid.dir[2] * fz).toBeGreaterThan(0);
    expect(along(hand)).toBeLessThan(0);
    expect((hand[0] - d.oche.x) * rx + (hand[2] - d.oche.z) * rz).toBeGreaterThan(0);
    expect(along(throwSpot(d.oche))).toBeLessThan(0);
  });

  it("sticks, then the turn's darts are pulled", () => {
    const r = new DartRack();
    r.throwTo([0, 0.1], false);
    r.throwTo([0.02, 0.1], false);
    r.throwTo([0.4, 0], true);
    expect(drops([0.4, 0])).toBe(true);
    expect(r.slots).toHaveLength(3);
    r.step(FLIGHT_S + 0.2);
    const stuck = r.poses(d)[0];
    const [nx, nz] = [Math.sin(d.board.yaw), Math.cos(d.board.yaw)];
    expect((stuck.p[0] - d.board.x) * nx + (stuck.p[2] - d.board.z) * nz).toBeCloseTo(-STICK_DEPTH, 6);
    expect(stuck.tail[0] * nx + stuck.tail[2] * nz).toBeGreaterThan(0.9);
    // The dropped one lies on the floor.
    r.step(0.5);
    expect(r.poses(d)[2].p[1]).toBeLessThan(0.05);
    // Pulled after a moment, then gone.
    r.step(PULL_AFTER);
    expect(r.slots.every((s) => s.pulled !== null)).toBe(true);
    let n = 0;
    while (r.step(0.05) && n++ < 100);
    expect(r.slots).toHaveLength(0);
    expect(r.busy).toBe(false);
    expect(PULL_S).toBeGreaterThan(0);
  });

  it("settles a turn's darts already in the board", () => {
    const r = new DartRack();
    r.settle([
      [0, 0],
      [0.1, 0.1],
    ]);
    expect(r.busy).toBe(false);
    expect(r.poses(d)).toHaveLength(2);
  });
});

describe("the aim throttle", () => {
  it("sends at once, then the latest at most every 100 ms", () => {
    let t = 0;
    const timers: { at: number; fn: () => void }[] = [];
    const sent: [number, number][] = [];
    const th = new AimThrottle((v) => sent.push(v), 100, () => t, (fn, ms) => (timers.push({ at: t + ms, fn }), timers.length));
    th.push([0, 0]);
    t = 30;
    th.push([1, 1]);
    t = 60;
    th.push([2, 2]);
    expect(sent).toEqual([[0, 0]]);
    expect(timers).toHaveLength(1);
    expect(timers[0].at).toBe(100);
    t = 100;
    timers[0].fn();
    expect(sent).toEqual([
      [0, 0],
      [2, 2],
    ]);
    t = 150;
    th.push([3, 3]);
    expect(sent).toHaveLength(2);
    expect(timers[1].at).toBe(200);
  });
});

describe("the score screen", () => {
  const ctx = () => {
    const texts: string[] = [];
    const c = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : k === "measureText" ? () => ({ width: 10 }) : k === "fillText" ? (s: string) => void texts.push(s) : () => {}),
      set: (t, k, v) => ((t[k as string] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    return { c, texts };
  };
  const seats = [
    { kind: "person" as const, id: "ada", name: "Ada" },
    { kind: "person" as const, id: "bo", name: "Bo" },
  ];
  const game = { players: 2, scores: [301, 240], turn: 0, darts: [{ at: [0, 0.1] as [number, number], label: "T20", points: 60 }], turnStartScore: 301, bust: false, winner: null, best: null, seed: 1, prev: null };
  const base: StationView = { st: "darts", phase: "playing", seats, game, notice: null, pads: [], opts: {} };

  it("shows Darts 301 with nothing on", () => {
    const { c, texts } = ctx();
    paintDartsScore(c, 1280, 720, null);
    expect(texts).toContain("Darts 301");
  });

  it("shows scores, the thrower and this turn's darts", () => {
    const { c, texts } = ctx();
    paintDartsScore(c, 1280, 720, base);
    expect(texts).toEqual(expect.arrayContaining(["Ada to throw", "301", "240", "T20", "60 scored", "Then Bo"]));
  });

  it("shows a bust and the winner", () => {
    const bust = ctx();
    paintDartsScore(bust.c, 1280, 720, { ...base, game: { ...game, darts: [], prev: { seat: 1, darts: [{ at: [0, 0], label: "BULL", points: 0 }], bust: true } } });
    expect(bust.texts).toEqual(expect.arrayContaining(["Last turn, Bo", "Bust"]));
    const won = ctx();
    paintDartsScore(won.c, 1280, 720, { ...base, phase: "over", game: { ...game, scores: [0, 240], winner: 0, best: 40 } });
    expect(won.texts).toEqual(expect.arrayContaining(["Ada wins", "Checkout 40"]));
  });
});
