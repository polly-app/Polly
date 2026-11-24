// Chess (spec game-room-play, C1): two tables, played with a friend or with one of my idle agents.
// The first table's layer also draws every piece on both tables (one set of instanced meshes);
// each table adds its picking, rings, camera and seated agent. On the page that owns an agent seat,
// the bridge asks the owner's backend for the agent's moves (agentBridge.ts).

import { useGames } from "../gameStore";
import type { HudProps, LayerProps } from "../types";
import { startChessBridge } from "./agentBridge";
import { ChessAgent } from "./ChessAgent";
import { ChessHud as Hud } from "./ChessHud";
import { ChessLobby as Lobby } from "./ChessLobby";
import { ChessSets } from "./ChessSets";
import { ChessTable } from "./ChessTable";
import type { ChessStation } from "./chessStore";

startChessBridge();

export function ChessLayer({ st, view, floor }: LayerProps) {
  const views = useGames().views;
  const table = st as ChessStation;
  return (
    <>
      {table === "chess1" && <ChessSets views={{ chess1: views.chess1 ?? null, chess2: views.chess2 ?? null }} floor={floor} />}
      <ChessTable st={table} view={view} floor={floor} />
      <ChessAgent st={table} view={view} floor={floor} />
    </>
  );
}

export function ChessHud(p: HudProps) {
  return <Hud {...p} />;
}

/** Rows in the chess lobby card (Play an agent). */
export function ChessLobby(p: HudProps) {
  return <Lobby {...p} />;
}
