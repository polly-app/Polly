// The drawing corner of the Game Room (spec game-room-server): being in it is being in the draw &
// guess game. HQ-local metres (+z toward the plaza), like the Meeting hall's rect. The floor's
// layout (interior/gameRoom.ts) re-exports it and may tune the numbers; nothing depends on them.

import { hqLocal } from "../../meeting";
import type { PeerState } from "../../protocol";

/** The Game Room: HQ level 26. */
export const GAME_ROOM_SPACE = { id: "hq", level: 26 } as const;

export const DRAW_CORNER_RECT = { x0: -5.3, z0: -2.8, x1: -0.9, z1: 4.4 } as const;

/** HQ-local (x, z) inside the corner. */
export function inDrawCornerRect(x: number, z: number): boolean {
  const r = DRAW_CORNER_RECT;
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

/** A person (by their presence state) is on the Game Room floor. */
export const onGameRoomFloor = (s: Pick<PeerState, "sp"> | null): boolean =>
  !!s && s.sp.k === "building" && s.sp.id === GAME_ROOM_SPACE.id && s.sp.level === GAME_ROOM_SPACE.level;

/** A person (by their presence state) is inside the drawing corner. */
export function inDrawCorner(s: Pick<PeerState, "p" | "sp"> | null): boolean {
  if (!s || !onGameRoomFloor(s)) return false;
  const [x, z] = hqLocal(s.p[0], s.p[2]);
  return inDrawCornerRect(x, z);
}
