// What this page keeps about its chess tables (spec game-room-play, C1), beside the room's views:
// the square I picked, a move waiting for its promotion piece, and, on the page that owns an agent
// seat, that agent's backend game (or the built-in pick when no backend answers).

import { useSyncExternalStore } from "react";

export type ChessStation = "chess1" | "chess2";

export type TableLocal = {
  /** The square of the piece I picked up, or null. */
  picked: string | null;
  /** A pawn move to the last rank, waiting for which piece. */
  promote: { from: string; to: string } | null;
  /** My agent's game on my backend, or "demo" for the built-in pick. */
  agentGame: { agentId: string; gameId: string | null; demo: boolean; at: number } | null;
};

const EMPTY: TableLocal = { picked: null, promote: null, agentGame: null };

let state: Record<ChessStation, TableLocal> = { chess1: EMPTY, chess2: EMPTY };
const listeners = new Set<() => void>();

export const chessLocal = {
  get: (st: ChessStation): TableLocal => state[st],
  set(st: ChessStation, patch: Partial<TableLocal>) {
    const next = { ...state[st], ...patch };
    if ((Object.keys(patch) as (keyof TableLocal)[]).every((k) => Object.is(state[st][k], next[k]))) return;
    state = { ...state, [st]: next };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  reset() {
    state = { chess1: EMPTY, chess2: EMPTY };
    listeners.forEach((l) => l());
  },
};

export const useChessLocal = (st: ChessStation): TableLocal => useSyncExternalStore(chessLocal.subscribe, () => state[st]);
