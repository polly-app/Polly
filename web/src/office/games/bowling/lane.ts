// The bowling lane's frame on the Game Room floor (spec game-room-play, C2): the shared roll works
// in the lane's own frame (x across, + to the bowler's right; y down the lane from the foul line),
// the floor in HQ-local metres. `room().bowling` places the frame: the foul line's centre and the
// unit vector down the lane. Facing down the lane, the bowler's right is (-down.z, down.x): with
// the lane running toward -z, that is +x. Pure.

import { LANE } from "../../../shared/net/games/bowling/lane";
import type { GameRoomLayout } from "../../interior/gameRoom";
import { room } from "../stations";

type Lane = GameRoomLayout["bowling"];

/** The bowler's right on the floor: (-down.z, down.x). */
export const rightOf = (b: Lane = room().bowling): [number, number] => [-b.down.z, b.down.x];

/** A lane-frame point (x across, y down the lane) in HQ-local (x, z). */
export function laneToLocal(x: number, y: number, b: Lane = room().bowling): [number, number] {
  const [rx, rz] = rightOf(b);
  return [b.foul.x + rx * x + b.down.x * y, b.foul.z + rz * x + b.down.z * y];
}

/** A lane-frame direction in HQ-local. */
export function laneDir(dx: number, dy: number, b: Lane = room().bowling): [number, number] {
  const [rx, rz] = rightOf(b);
  return [rx * dx + b.down.x * dy, rz * dx + b.down.z * dy];
}

/** The yaw (0 faces +z) of looking down the lane. */
export const downYaw = (b: Lane = room().bowling): number => Math.atan2(b.down.x, b.down.z);

/** Height of the ball's centre above the floor (on the lane, or a little lower in a gutter). */
export const ballY = (x: number, b: Lane = room().bowling): number => b.surfaceY + LANE.ballRadius - (Math.abs(x) > LANE.width / 2 ? 0.022 : 0);

/** Where the bowler stands to throw: a step behind the foul line at the ball's stand. */
export const bowlerSpot = (stand: number, b: Lane = room().bowling): [number, number] => laneToLocal(stand, -1.1, b);

/** The ready ball: on the approach in front of the bowler, at the stand. */
export const readySpot = (stand: number, b: Lane = room().bowling): [number, number] => laneToLocal(stand, -0.55, b);
