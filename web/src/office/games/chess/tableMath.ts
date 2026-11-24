// Where things sit on a chess table (spec game-room-play, C1), pure: each table's board frame, the
// glides a new move makes, and the seated camera's view.

import { room } from "../stations";
import { axes, type BoardFrame, type Colour, placements, squareIndex, squarePoint } from "./boardMath";
import type { ChessStation } from "./chessStore";

export type Glide = { to: string; from: [number, number]; at: number; hop: boolean }[];


export const boardOf = (st: ChessStation): BoardFrame => room().chess[st === "chess1" ? 0 : 1].board;

/** The moves a new move list adds that should glide: the piece, and the rook when castling. */
export function glidesFor(b: BoardFrame, last: string, fenAfter: string): Glide {
  const from = last.slice(0, 2);
  const to = last.slice(2, 4);
  const piece = placements(fenAfter).find((p) => p.square === to);
  const out: Glide = [{ to, from: squarePoint(b, from), at: 0, hop: piece?.type === "n" }];
  if (piece?.type === "k" && Math.abs(squareIndex(from)[0] - squareIndex(to)[0]) === 2) {
    const rank = to[1];
    const kingSide = to[0] === "g";
    out.push({ to: `${kingSide ? "f" : "d"}${rank}`, from: squarePoint(b, `${kingSide ? "h" : "a"}${rank}`), at: 0, hop: false });
  }
  return out;
}

/** The seated view from a side: above and behind it, looking down the board. Exported for tests. */
export function seatShot(st: ChessStation, side: Colour): { key: string; pos: [number, number, number]; look: [number, number, number]; fov: number; hideMe: boolean } {
  const b = boardOf(st);
  const { fwd } = axes(b.yaw);
  const k = side === "w" ? 1 : -1;
  return {
    key: `chess:${st}:${side}`,
    // From just over my seat, my own body hidden on this page: the whole board, my front rank and
    // the face of the player opposite are in view.
    pos: [b.x - fwd[0] * k * 1.0, b.y + 1.0, b.z - fwd[1] * k * 1.0],
    look: [b.x, b.y + 0.39, b.z],
    fov: 52,
    hideMe: true,
  };
}


/** In front of a chair, where a body stands before sitting (seatPlayer.ts's STAND_OUT). */
const STAND_OUT = 0.36;
/** Beside the chair, the step before and after (seatPlayer.ts's SIDE_OUT). */
const SIDE_OUT = 0.7;

/** The point in front of a seat, HQ-local (as seatPlayer.ts stands the player). */
export const standPoint = (s: { x: number; z: number; yaw: number }): [number, number] => [s.x + Math.sin(s.yaw) * STAND_OUT, s.z + Math.cos(s.yaw) * STAND_OUT];

/** Beside the chair on the side nearer (x, z). */
export function sidePoint(s: { x: number; z: number; yaw: number }, from: [number, number]): [number, number] {
  const [sx, sz] = standPoint(s);
  const rx = Math.cos(s.yaw);
  const rz = -Math.sin(s.yaw);
  const side = (from[0] - sx) * rx + (from[1] - sz) * rz >= 0 ? 1 : -1;
  return [sx + rx * SIDE_OUT * side, sz + rz * SIDE_OUT * side];
}
