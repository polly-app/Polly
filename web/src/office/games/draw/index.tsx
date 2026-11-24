// Draw & guess (spec game-room-play, C1): the panel on each player's screen (DrawPanel.tsx) and the
// corner's big screen (screen.ts). Nothing moves in 3D: the corner's seats and screen are the
// floor's, and the picture on the screen is the core's canvas texture.

import type { LayerProps } from "../types";

export { DrawHud } from "./DrawPanel";
export { paintDraw } from "./screen";

export function DrawLayer(_p: LayerProps) {
  return null;
}
