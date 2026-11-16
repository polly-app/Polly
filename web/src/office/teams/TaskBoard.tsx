// The wall task board of a team floor: a canvas texture on a plane over the meeting room's
// display, showing every task of the team with its owner and status. The canvas is drawn on
// mount and again only when the team's board changes (bindBoard), never per frame.
//
// Coordinates are HQ-local with y up from the HQ base (the parent group sits there), as in the
// other floor components.

import { useEffect, useMemo } from "react";
import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../shared/brand";
import { floorY } from "../interior/dimensions";
import { paletteFor } from "../interior/palette";
import type { Theme } from "../interior/themes";
import type { FloorLayout } from "../interior/types";
import { bindBoard, BOARD_HEIGHT, BOARD_WIDTH, type BoardCanvas, type BoardColours } from "./boardCanvas";
import { boardPlace } from "./boardPlace";
import { BoardFrame, FRAME_SCREEN_Z } from "./TeamProps";
import { boardView } from "./boardRows";
import { boardTasks, teamsStore } from "./teamsStore";

/** The board's colours in a theme: the wall screen's palette roles plus the brand tokens. */
export function boardColours(theme: Theme): BoardColours {
  const p = paletteFor(theme);
  const text = p.screenText.clone();
  const bg = p.screenBackground.clone();
  const mix = (t: number) => bg.clone().lerp(text, t).getStyle();
  return {
    background: bg.getStyle(),
    panel: mix(0.07),
    card: mix(0.16),
    text: text.getStyle(),
    dim: mix(0.62),
    todo: p.statusIdle.getStyle(),
    doing: p.statusBusy.getStyle(),
    done: mix(0.85),
    blocked: brand.yellow,
    alert: brand.yellow,
  };
}

type Props = { layout: FloorLayout; theme: Theme; teamId: string };

export function TaskBoard({ layout, theme, teamId }: Props) {
  const place = useMemo(() => boardPlace(layout), [layout]);

  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = BOARD_WIDTH;
    canvas.height = BOARD_HEIGHT;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    return { canvas, texture, material };
  }, []);

  useEffect(
    () =>
      bindBoard({
        canvas: gfx.canvas as unknown as BoardCanvas,
        source: {
          get() {
            const state = teamsStore.get();
            const team = state.teams.find((t) => t.id === teamId);
            return team ? boardView(team, boardTasks(state, team)) : null;
          },
          subscribe: teamsStore.subscribe,
        },
        colours: boardColours(theme),
        onDraw: () => {
          gfx.texture.needsUpdate = true;
        },
      }),
    [gfx, theme, teamId],
  );

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  if (!place) return null;
  return (
    <group position={[place.x, floorY(layout.level, 0), place.z]} rotation-y={place.yaw}>
      {/* A thin dark backing, so the board reads as a mounted screen even if its housing fails to load. */}
      <mesh position={[0, place.y, FRAME_SCREEN_Z - 0.004]}>
        <planeGeometry args={[place.width + 0.04, place.height + 0.04]} />
        <meshBasicMaterial color="#0c0b10" toneMapped={false} />
      </mesh>
      <mesh position={[0, place.y, FRAME_SCREEN_Z]} material={gfx.material}>
        <planeGeometry args={[place.width, place.height]} />
      </mesh>
      <BoardFrame place={place} />
    </group>
  );
}
