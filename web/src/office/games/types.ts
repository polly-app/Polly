// The contract between the Game Room's core (spec game-room-play, part B) and each game's folder
// (games/chess, games/darts, games/bowling, games/draw). The core mounts a game's parts; a game
// never touches the core, so the four can be built and changed apart.

import type { FC } from "react";
import type { GameAction, Station, StationView } from "../../shared/net";

/** In the world (inside the level 26 interior group): HQ-local x and z, y from `floor` up. */
export type LayerProps = {
  st: Station;
  /** The station's view, or null before the room sent one. */
  view: StationView | null;
  /** My person id (my presence id, or "me" alone). */
  me: string;
  /** The floor's height in the interior group's frame (building-local). */
  floor: number;
};

/** The game's HUD while I am in its lobby or game (or watching it, for draw & guess). */
export type HudProps = {
  st: Station;
  view: StationView;
  me: string;
  /** Sends one of the game's own actions (`g-act`). */
  send: (a: GameAction) => void;
};

/**
 * Draws a game screen's picture on a 2D canvas of `w` by `h` pixels. Called only when `view` or
 * `extra` changed. `extra`: the drawing so far for draw & guess (`Stroke[]`).
 */
export type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, view: StationView | null, extra?: unknown) => void;

export type GameEntry = {
  Layer: FC<LayerProps>;
  Hud: FC<HudProps>;
  /** Extra rows in the lobby card (chess: Play an agent, the clock). */
  Lobby?: FC<HudProps>;
  /** The game's screen on the floor, if it has one. */
  paint?: Painter;
};
