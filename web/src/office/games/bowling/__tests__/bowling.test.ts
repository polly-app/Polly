// Bowling on the Game Room floor (spec game-room-play, C2): the lane frame on the floor, a pin's
// pose from a roll frame, the camera's plan through a roll, the pinsetter's timing, the ball
// return, the swipe layer's ball position, and the score screen's painter.

import { describe, expect, it } from "vitest";
import type { StationView } from "../../../../shared/net";
import { FULL_RACK, LANE, PIN_SPOTS } from "../../../../shared/net/games/bowling/lane";
import { simulate } from "../../../../shared/net/games/bowling/sim";
import { standFromDrag } from "../../../../shared/net/games/bowling/swipe";
import { gameRoomLayout } from "../../../interior/gameRoom";
import { ballXFor } from "../BowlingHud";
import { laneDir, laneToLocal, rightOf } from "../lane";
import { pinGeometry } from "../models";
import { paintBowling } from "../paint";
import { BAR, cameraPlan, DECK, FOLLOW_SHARE, HOLD_AFTER, pinPose, pinsetterAt, pinTop, returnAt, setterTime } from "../plan";

const b = gameRoomLayout().bowling;
const close = (a: number, x: number, d = 1e-9) => expect(Math.abs(a - x)).toBeLessThan(d);

describe("the lane frame", () => {
  it("puts the foul line and the head pin where the floor has them", () => {
    expect(laneToLocal(0, 0)).toEqual([b.foul.x, b.foul.z]);
    const [x, z] = laneToLocal(0, LANE.length);
    close(x, b.foul.x + b.down.x * b.length);
    close(z, b.foul.z + b.down.z * b.length);
  });

  it("has the bowler's right on +x while the lane runs toward -z", () => {
    expect(b.down).toEqual({ x: 0, z: -1 });
    const [rx, rz] = rightOf(b);
    close(rx, 1);
    close(rz, 0);
    const [x] = laneToLocal(0.3, 2);
    close(x, b.foul.x + 0.3);
    const [dx, dz] = laneDir(0, 1);
    close(dx, 0);
    close(dz, -1);
  });

  it("matches the floor's pin spots (the lane piece draws them at foul - y)", () => {
    for (const [px, py] of PIN_SPOTS) {
      const [x, z] = laneToLocal(px, py);
      close(x, b.foul.x + px);
      close(z, b.foul.z - py);
    }
  });
});

describe("pins", () => {
  it("are turned to the shared size, with red at the neck", () => {
    const g = pinGeometry();
    g.computeBoundingBox();
    const box = g.boundingBox!;
    close(box.max.y, LANE.pinHeight, 1e-6);
    close(box.max.x, LANE.pinRadius, 0.002);
    const pos = g.getAttribute("position");
    const col = g.getAttribute("color");
    let redNeck = 0;
    let redElsewhere = 0;
    for (let i = 0; i < pos.count; i++) {
      const red = col.getX(i) > 0.3 && col.getY(i) < 0.1;
      const y = pos.getY(i) / LANE.pinHeight;
      if (red && y > 0.6 && y < 0.7) redNeck++;
      else if (red) redElsewhere++;
    }
    expect(redNeck).toBeGreaterThan(0);
    expect(redElsewhere).toBe(0);
  });

  it("stand straight with no tilt", () => {
    const p = pinPose(0, LANE.length, 0, 0, 1);
    const top = pinTop(p);
    close(top[0], p.pos[0]);
    close(top[2], p.pos[2]);
    close(top[1], p.pos[1] + LANE.pinHeight);
  });

  it("fall toward their fall direction", () => {
    // Knocked to the bowler's right and back: the top goes +x and -z on the floor.
    const p = pinPose(0, LANE.length, 1, 1, 1);
    const top = pinTop(p);
    expect(top[0]).toBeGreaterThan(p.pos[0] + 0.15);
    expect(top[2]).toBeLessThan(p.pos[2] - 0.15);
    expect(top[1] - p.pos[1]).toBeLessThan(0.05);
    // Straight back down the lane.
    const q = pinTop(pinPose(0, LANE.length, 1, 0, 1));
    expect(q[2]).toBeLessThan(laneToLocal(0, LANE.length)[1] - 0.3);
  });
});

describe("the camera through a roll", () => {
  const roll = simulate({ stand: 0.05, aim: 0, speed: 8, curve: 0.2 }, FULL_RACK, 7);
  const ball = (t: number): [number, number] => {
    const n = roll.frames.length / roll.stride;
    const i = Math.min(n - 1, Math.floor(t * roll.fps)) * roll.stride;
    return [roll.frames[i], roll.frames[i + 1]];
  };
  const settle = (roll.frames.length / roll.stride - 1) / roll.fps;

  it("follows the ball to 60% of the lane, then holds on the pins, then lets go", () => {
    expect(cameraPlan(0, ball, settle).mode).toBe("follow");
    let switched: number | null = null;
    for (let t = 0; t <= settle; t += 1 / 60) {
      const m = cameraPlan(t, ball, settle).mode;
      if (m === "hold" && switched === null) switched = t;
      if (switched !== null) expect(m).toBe("hold");
    }
    expect(switched).not.toBe(null);
    expect(ball(switched!)[1]).toBeGreaterThanOrEqual(FOLLOW_SHARE * LANE.length);
    expect(ball(switched! - 1 / 60)[1]).toBeLessThan(FOLLOW_SHARE * LANE.length);
    expect(cameraPlan(settle + HOLD_AFTER - 0.01, ball, settle).mode).toBe("hold");
    expect(cameraPlan(settle + HOLD_AFTER + 0.01, ball, settle).mode).toBe("done");
  });

  it("stays behind the ball while it follows", () => {
    const { shot } = cameraPlan(0.4, ball, settle);
    const [, by] = ball(0.4);
    // The lane runs toward -z: behind the ball is larger z.
    expect(shot!.pos[2]).toBeGreaterThan(laneToLocal(0, by)[1]);
    expect(shot!.look[2]).toBeLessThan(laneToLocal(0, by)[1]);
  });
});

describe("the pinsetter", () => {
  it("runs each cycle in under 2.5 s and ends at rest", () => {
    for (const reset of ["full", "standing"] as const) {
      expect(setterTime(reset)).toBeLessThan(2.5);
      const end = pinsetterAt(setterTime(reset) + 0.01, reset);
      expect(end.done).toBe(true);
      close(end.barY, BAR.restY, 1e-6);
      close(end.deckH, DECK.up, 1e-6);
      expect(end.held).toBe(0);
    }
  });

  it("clears the deck with the bar down on the lane", () => {
    const mid = pinsetterAt(0.8, "standing");
    expect(mid.barH).toBeLessThan(0.01);
    expect(mid.clear).toBeGreaterThan(0);
    // The standing pins are lifted clear of the bar while it sweeps.
    expect(mid.held).toBeGreaterThan(0.2);
    const full = pinsetterAt(0.7, "full");
    expect(full.rack).toBe(false);
    expect(pinsetterAt(1.2, "full").rack).toBe(true);
  });
});

describe("the ball return", () => {
  it("comes up out of the hood and rolls to its rest", () => {
    expect(returnAt(-0.1)).toBe(null);
    const end = returnAt(5)!;
    close(end.pos[0], b.ballReturn.x, 1e-9);
    close(end.pos[2], b.ballReturn.z, 1e-9);
    close(end.pos[1], b.ballReturn.y, 1e-9);
    // It comes out of the hood's mouth, toward the pins from its rest.
    expect(returnAt(0)!.pos[2]).toBeCloseTo(b.ballReturn.mouthZ, 9);
    expect(b.ballReturn.mouthZ).toBeLessThan(b.ballReturn.z);
  });
});

describe("the swipe layer", () => {
  it("puts the ball where the drag sets the stand", () => {
    for (const x of [0, 120, 400, 799]) close(ballXFor(standFromDrag(x, { w: 800 }), 800), x, 1.1);
  });
});

describe("the score screen", () => {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : k === "measureText" ? () => ({ width: 10 }) : (...a: unknown[]) => void calls.push(`${String(k)}:${String(a[0])}`)),
    set: (t, k, v) => ((t[k as string] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  const seats = [
    { kind: "person" as const, id: "ada", name: "Ada" },
    { kind: "person" as const, id: "bo", name: "Bo" },
  ];
  const view = (v: Partial<StationView>): StationView => ({ st: "bowling", phase: "idle", seats: [], game: null, notice: null, pads: [], opts: {}, ...v });
  const game = (rolls: number[][], done: boolean) => ({ frames: 5, players: 2, rolls, turn: 1, ball: 1, standing: FULL_RACK, seed: 1, done, frame: 2, totals: [0, 0] });

  it("paints idle, playing and over", () => {
    paintBowling(ctx, 1280, 720, null);
    paintBowling(ctx, 1280, 720, view({ phase: "lobby", seats }));
    calls.length = 0;
    paintBowling(ctx, 1280, 720, view({ phase: "playing", seats, game: game([[10, 7, 3, 4], [9, 0, 6, 4]], false) as never }));
    const texts = calls.filter((c) => c.startsWith("fillText")).map((c) => c.slice(9));
    expect(texts).toContain("Frame 3 of 5");
    expect(texts).toContain("X");
    expect(texts).toContain("/");
    expect(texts).toContain("Bo, ball 1");
    calls.length = 0;
    const rolls = [Array(12).fill(10).slice(0, 7), [3, 4, 3, 4, 3, 4, 3, 4, 3, 4]];
    paintBowling(ctx, 1280, 720, view({ phase: "over", seats, game: game(rolls, true) as never }));
    const final = calls.filter((c) => c.startsWith("fillText")).map((c) => c.slice(9));
    expect(final).toContain("Final");
    expect(final.some((t) => t.startsWith("Ada wins"))).toBe(true);
  });
});
