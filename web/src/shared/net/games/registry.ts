// Games by id. The server's GameRoom looks a game up here and knows only the kit interface, so a
// second game is a new folder plus one line below.

import type { AnyGameDef } from "./kit";
import { tableTennis } from "./tableTennis";

export const GAMES: Readonly<Record<string, AnyGameDef>> = Object.freeze({
  [tableTennis.id]: tableTennis,
});

/** The game with this id, or null (an unknown id from the wire). */
export const gameById = (id: unknown): AnyGameDef | null =>
  typeof id === "string" && Object.prototype.hasOwnProperty.call(GAMES, id) ? GAMES[id] : null;

export const GAME_IDS: readonly string[] = Object.keys(GAMES);
