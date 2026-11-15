// The Wall_Screen of the CEO office: a 3.0 x 1.5 m plane in front of the screen wall that lists
// the Interior_Agent roster. A 2048 x 1024 canvas texture is drawn once on mount and again on each
// roster change, never per frame, and the subscription ends on unmount. No backend call.
//
// Coordinates are HQ-local with y up from the HQ base (the parent group sits there), as in the
// other floor components.

import { useEffect, useMemo } from "react";
import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { floorY } from "./dimensions";
import { paletteFor } from "./palette";
import { rosterStore } from "./roster";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";
import { bindScreen, SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenCanvas } from "./wallScreenCanvas";

/** Size of the display plane and the height of its centre above the floor, in metres. */
const PLANE = { w: 3.0, h: 1.5, centerY: 1.8 } as const;
/** The screen wall is 0.12 m thick: the plane floats 0.02 m in front of its face. */
const FACE_Z = 0.06 + 0.02;

type Props = { layout: FloorLayout; theme: Theme };

export function WallScreen({ layout, theme }: Props) {
  const placement = useMemo(() => layout.furniture.find((p) => p.type === "wallScreen"), [layout]);

  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SCREEN_WIDTH;
    canvas.height = SCREEN_HEIGHT;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    return { canvas, texture, material };
  }, []);

  useEffect(() => {
    const p = paletteFor(theme);
    const unbind = bindScreen({
      canvas: gfx.canvas as unknown as ScreenCanvas,
      source: rosterStore,
      colours: {
        background: p.screenBackground.getStyle(),
        text: p.screenText.getStyle(),
        busy: p.statusBusy.getStyle(),
        idle: p.statusIdle.getStyle(),
      },
      onDraw: () => {
        gfx.texture.needsUpdate = true;
      },
    });
    return () => {
      unbind();
    };
  }, [gfx, theme]);

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  if (!placement) return null;
  return (
    <group position={[placement.x, floorY(layout.level, 0), placement.z]} rotation-y={(placement.rot * Math.PI) / 2}>
      <mesh position={[0, PLANE.centerY, FACE_Z]} material={gfx.material}>
        <planeGeometry args={[PLANE.w, PLANE.h]} />
      </mesh>
    </group>
  );
}
