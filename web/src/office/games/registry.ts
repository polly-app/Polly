// The four games' parts (spec game-room-play, part B), imported statically. The core reads only
// this; each game's folder exports its layer, HUD, lobby rows and screen painter.

import type { GameKind } from "../../shared/net";
import { BowlingHud, BowlingLayer, paintBowling } from "./bowling";
import { ChessHud, ChessLayer, ChessLobby } from "./chess";
import { DartsHud, DartsLayer, paintDarts } from "./darts";
import { DrawHud, DrawLayer, paintDraw } from "./draw";
import type { GameEntry } from "./types";

export const GAMES: Record<GameKind, GameEntry> = {
  chess: { Layer: ChessLayer, Hud: ChessHud, Lobby: ChessLobby },
  darts: { Layer: DartsLayer, Hud: DartsHud, paint: paintDarts },
  bowling: { Layer: BowlingLayer, Hud: BowlingHud, paint: paintBowling },
  draw: { Layer: DrawLayer, Hud: DrawHud, paint: paintDraw },
};
