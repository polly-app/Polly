// The Game Room's station data (gameRoom.ts): every pose sits on the piece the floor draws for it.

import { describe, expect, it } from "vitest";
import { LANE } from "../../../shared/net/games/bowling/lane";
import { DRAW_CORNER_RECT as SHARED_RECT } from "../../../shared/net/games/draw/corner";
import { BALL_RETURN, BOWLING, DARTBOARD, FURNITURE_SIZE, GAME_SCREENS, yawOfPlacement } from "../furniture";
import { DRAW_CORNER_RECT, gameRoomLayout, gameRoomScreens, type ScreenPose } from "../gameRoom";
import { clearHeight } from "../shell";
import { specialLayout } from "../specialLayout";
import type { FurnitureType, Placement } from "../types";

const room = specialLayout(26);
const g = gameRoomLayout();
const of = (type: FurnitureType) => room.furniture.filter((p) => p.type === type);
const near = (p: Placement, x: number, z: number, tol = 1e-9) => Math.abs(p.x - x) <= tol && Math.abs(p.z - z) <= tol;
/** The unit direction a yaw faces. */
const dir = (yaw: number) => [Math.sin(yaw), Math.cos(yaw)] as const;

describe("Game Room layout", () => {
  it("is the same every call and names every screen", () => {
    expect(gameRoomLayout()).toEqual(g);
    expect(gameRoomScreens(g).map((s) => s.id).sort()).toEqual(["L26-BOWL", "L26-BOWL2", "L26-DARTS", "L26-DARTS-SIGN", "L26-DRAW", "L26-G1", "L26-MASK", "L26-PIN1", "L26-PIN2", "L26-POSTER1", "L26-POSTER2", "L26-POSTER3"]);
    expect(g.arcade.map((a) => a.screen.id)).toEqual(["L26-ARC1", "L26-ARC2", "L26-ARC3", "L26-ARC4"]);
    expect(g.chess.map((c) => c.id)).toEqual(["chess1", "chess2"]);
  });

  it("puts each chess board on its table top and the two seats on the Chesterfields across it", () => {
    for (const c of g.chess) {
      const table = of("chessTable").find((t) => near(t, c.board.x, c.board.z));
      expect(table, c.id).toBeDefined();
      expect(c.board.y).toBeCloseTo(FURNITURE_SIZE.chessTable.h, 9);
      expect(c.board.square * 8).toBeLessThan(FURNITURE_SIZE.chessTable.w);
      const [white, black] = c.seats;
      // From white's side to black's side.
      const [dx, dz] = dir(c.board.yaw);
      expect((black.x - white.x) * dx + (black.z - white.z) * dz).toBeGreaterThan(1);
      for (const s of c.seats) {
        const chair = of("chesterfield").find((a) => Math.hypot(a.x - s.x, a.z - s.z) < 0.15);
        expect(chair, `${c.id} seat`).toBeDefined();
        // Seated facing the board, the way the chair faces.
        expect(Math.cos(yawOfPlacement(chair!) - s.yaw)).toBeCloseTo(1, 6);
        const [fx, fz] = dir(s.yaw);
        expect((c.board.x - s.x) * fx + (c.board.z - s.z) * fz).toBeGreaterThan(0.5);
        expect(s.seatY).toBeGreaterThan(0.3);
      }
    }
  });

  it("hangs the dartboard at regulation height with the oche 2.37 m from its face", () => {
    const [board] = of("dartboard");
    const d = g.darts;
    // The board faces the way its piece does; its face is DARTBOARD.face out from the piece's centre.
    const [nx, nz] = dir(yawOfPlacement(board));
    expect(Math.cos(d.board.yaw - yawOfPlacement(board))).toBeCloseTo(1, 9);
    expect(d.board.x).toBeCloseTo(board.x + nx * DARTBOARD.face, 9);
    expect(d.board.z).toBeCloseTo(board.z + nz * DARTBOARD.face, 9);
    expect(d.board.y).toBe(1.73);
    expect((d.oche.x - d.board.x) * nx + (d.oche.z - d.board.z) * nz).toBeCloseTo(2.37, 6);
    // The oche's board-side edge is the line.
    const [oche] = of("oche");
    expect(oche.x - nx * FURNITURE_SIZE.oche.d / 2).toBeCloseTo(d.oche.x, 9);
    expect(oche.z).toBeCloseTo(d.oche.z, 9);
    // The line faces the board.
    const [dx, dz] = dir(d.oche.yaw);
    expect((d.board.x - d.oche.x) * dx + (d.board.z - d.oche.z) * dz).toBeCloseTo(2.37, 6);
    expect(d.oche.halfWidth * 2).toBeLessThanOrEqual(FURNITURE_SIZE.oche.w);
  });

  it("frames the bowling lane on its piece, the shared LANE's length long", () => {
    const b = g.bowling;
    expect(b.length).toBe(LANE.length);
    const [lane] = of("bowlingLane");
    // Games use lane 1 of the pair; lane 2 stands beside it.
    expect(b.foul.x).toBeCloseTo(lane.x + BOWLING.lanes[0], 9);
    expect(b.other.x).toBeCloseTo(lane.x + BOWLING.lanes[1], 9);
    expect(b.other.z).toBe(b.foul.z);
    expect(b.foul.z).toBeCloseTo(lane.z + BOWLING.foulZ, 9);
    expect(b.down).toEqual({ x: 0, z: -1 });
    expect(b.surfaceY).toBe(BOWLING.surfaceY);
    // The head pin and the pin deck lie on the piece, the approach in front of the foul line.
    const f = lane.footprint!;
    expect(b.foul.z - b.length - BOWLING.deck).toBeGreaterThan(f.z0);
    expect(b.approach.z1 - b.approach.z0).toBeCloseTo(LANE.approach, 9);
    expect(b.approach.z1).toBeCloseTo(f.z1, 9);
    expect(b.approach.x0).toBeGreaterThanOrEqual(f.x0);
    expect(b.approach.x1).toBeLessThanOrEqual(f.x1);
    const [ret] = of("ballReturn");
    expect(b.ballReturn.x).toBeCloseTo(ret.x + BALL_RETURN.settleX, 9);
    expect(b.ballReturn.z).toBeCloseTo(ret.z + BALL_RETURN.settleZ, 9);
    // Behind the approach, between the two lanes.
    expect(ret.footprint!.z0).toBeGreaterThanOrEqual(f.z1);
    expect(ret.x).toBeCloseTo(lane.x, 9);
  });

  it("re-exports the shared drawing corner, with its screen and seats inside it", () => {
    expect(DRAW_CORNER_RECT).toBe(SHARED_RECT);
    expect(g.draw.rect).toBe(SHARED_RECT);
    const r = g.draw.rect;
    const s = g.draw.screen;
    expect(s.x > r.x0 && s.x < r.x1 && s.z > r.z0 && s.z < r.z1).toBe(true);
    // Facing into the corner.
    expect(dir(s.yaw)[0]).toBeCloseTo(1, 9);
  });

  it("puts every screen on its piece, below the ceiling", () => {
    const pieces: [ScreenPose, FurnitureType, keyof typeof GAME_SCREENS][] = [
      [g.darts.score, "scoreScreen", "score"],
      [g.bowling.score, "overheadScreen", "overhead"],
      [g.bowling.board, "overheadScreen", "overhead"],
      [g.draw.screen, "screenStand", "stand"],
      [g.board, "gameScreen", "game"],
    ];
    for (const [pose, type, size] of pieces) {
      // The piece nearest the screen (there are two overhead screens).
      const p = of(type).sort((a, b) => Math.hypot(a.x - pose.x, a.z - pose.z) - Math.hypot(b.x - pose.x, b.z - pose.z))[0];
      const yaw = yawOfPlacement(p);
      const [fx, fz] = dir(yaw);
      // The face: the piece's centre moved out along its facing by the face's local z.
      expect(pose.x, pose.id).toBeCloseTo(p.x + fx * GAME_SCREENS[size].face, 9);
      expect(pose.z, pose.id).toBeCloseTo(p.z + fz * GAME_SCREENS[size].face, 9);
      expect(Math.cos(pose.yaw - yaw), pose.id).toBeCloseTo(1, 9);
      expect([pose.w, pose.h, pose.y]).toEqual([GAME_SCREENS[size].w, GAME_SCREENS[size].h, GAME_SCREENS[size].cy]);
      expect(pose.w / pose.h).toBeCloseTo(16 / 9, 1);
      expect(pose.y + pose.h / 2).toBeLessThan(clearHeight(26));
    }
  });
});
