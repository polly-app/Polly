// Where I stand on the Game Room floor (spec game-room-play, part B): which station's prompt circle
// I am in, and whether I am in the drawing corner. Pure; the director (GameDirector.tsx) asks five
// times a second while I am on HQ level 26.

import { type Station, kindOf } from "../../shared/net";
import { inDrawCornerRect } from "../../shared/net/games/draw/corner";
import { isHq } from "../interior/building";
import { gameRoomLayout, type GameRoomLayout, type SeatPose } from "../interior/gameRoom";
import { interiorSession } from "../interior/interiorStore";
import { AMENITY_LEVEL } from "../interior/specialFloors";

export const GAME_FLOOR = AMENITY_LEVEL;

let cached: GameRoomLayout | null = null;
/** The floor's stations (computed once). */
export const room = (): GameRoomLayout => (cached ??= gameRoomLayout());

/** I am on the Game Room floor now (not riding the lift to or from it). */
export const onGameFloorNow = (): boolean => interiorSession.active && isHq() && interiorSession.level === GAME_FLOOR && !interiorSession.ride;

/** Each station's prompt circle (the drawing corner has none: being in it is joining). */
export function promptCircles(g: GameRoomLayout = room()): { st: Exclude<Station, "draw">; x: number; z: number; r: number }[] {
  return [
    { st: "chess1", ...g.chess[0].prompt },
    { st: "chess2", ...g.chess[1].prompt },
    { st: "darts", ...g.darts.prompt },
    { st: "bowling", ...g.bowling.prompt },
  ];
}

/** The station whose prompt circle holds HQ-local (x, z), nearest first; null if none. */
export function nearStation(x: number, z: number, g: GameRoomLayout = room()): Exclude<Station, "draw"> | null {
  let best: { st: Exclude<Station, "draw">; d: number } | null = null;
  for (const c of promptCircles(g)) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d <= c.r && (!best || d < best.d)) best = { st: c.st, d };
  }
  return best?.st ?? null;
}

export const inCorner = (x: number, z: number): boolean => inDrawCornerRect(x, z);

/** A chess table's chair for a seat index (0 white, 1 black). */
export function chessSeat(st: Station, seat: number, g: GameRoomLayout = room()): SeatPose | null {
  if (kindOf(st) !== "chess" || (seat !== 0 && seat !== 1)) return null;
  return g.chess[st === "chess1" ? 0 : 1].seats[seat];
}

/** The words the HUD prompt uses for a station. */
export const JOIN_WORD: Record<Exclude<Station, "draw">, string> = { chess1: "chess", chess2: "chess", darts: "darts", bowling: "bowling" };
