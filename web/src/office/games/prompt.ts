// The one prompt at a Game Room station (spec game-room-play, requirement 1.1 and 1.6), as a pure
// rule for the HUD and the tests.

import { kindOf, MAX_SEATS, type Station, STATION_NAMES, type StationView } from "../../shared/net";
import { mySeat } from "./gameStore";
import { JOIN_WORD } from "./stations";

/** What the prompt says at a station, or null for none. */
export function promptFor(st: Exclude<Station, "draw">, view: StationView | null, isShared: boolean, id: string): { key: boolean; text: string } | null {
  const kind = kindOf(st);
  if (kind !== "chess" && !isShared) return { key: false, text: "Needs friends in a shared office" };
  if (view && mySeat(view, id) >= 0 && view.phase !== "over") return null;
  if (view?.phase === "playing") return null;
  if (view?.phase === "lobby" && view.seats.length >= MAX_SEATS[kind]) return { key: false, text: `${STATION_NAMES[st]} is full` };
  return { key: true, text: `Join ${JOIN_WORD[st]}` };
}

