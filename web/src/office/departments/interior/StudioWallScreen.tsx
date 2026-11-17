// A department's big wall screen: its canvas at a glance (the newest results, what waits for the
// user, what is being made). A canvas texture redrawn only when that changes, never per frame;
// the store subscription ends on unmount. Walking up to it offers F to open the canvas full
// screen (checked 5 times a second on a timer, not per frame).
//
// Placed by the interior (`position`, `rotationY` in the parent's frame); `world` is the screen's
// centre in world metres, for the walk-up check.

import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../../shared/brand";
import { playerPose } from "../../explore/Explorer";
import type { Theme } from "../../interior/themes";
import { departmentStore } from "../departmentStore";
import { deptUi } from "../deptUi";
import { fileUrl } from "../departmentStore";
import { drawScreen, SCREEN_H, SCREEN_W, type ScreenColours, screenKey, screenSummary } from "./studioScreen";

/** The plane: 4.8 by 2.7 m. */
export const STUDIO_SCREEN = { w: 4.8, h: 2.7 } as const;
/** How close the player must stand (in front of it) for F to work. */
const REACH = 4.5;

const COLOURS: Record<Theme, ScreenColours> = {
  // A warm charcoal screen (no navy): the pictures carry the colour.
  default: { background: "#1f1b1b", panel: "#2f2928", text: brand.white, muted: "#b8aca7", accent: brand.purple, good: "#2fbf71", warn: brand.yellow },
  halloween: { background: "#120f26", panel: "#241d4a", text: "#f6f2ff", muted: "#a49cc8", accent: "#ff8a1f", good: "#2fbf71", warn: "#ff8a1f" },
};

type Props = {
  deptId: string;
  position: [number, number, number];
  rotationY: number;
  /** Centre of the screen in world metres, for the walk-up prompt. */
  world: { x: number; y: number; z: number };
  theme: Theme;
  /** The plane's size in metres (default `STUDIO_SCREEN`): a low ceiling takes a smaller screen. */
  size?: { w: number; h: number };
};

export function StudioWallScreen({ deptId, position, rotationY, world, theme, size = STUDIO_SCREEN }: Props) {
  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, []);
  const pictures = useRef(new Map<string, HTMLImageElement>());

  // Draw now and whenever what the screen shows changes (store events), never per frame.
  useEffect(() => {
    const ctx = gfx.canvas.getContext("2d");
    if (!ctx) return;
    let last = "";
    let live = true;
    const draw = () => {
      const summary = screenSummary(departmentStore.get().data, deptId);
      drawScreen(ctx, summary, COLOURS[theme], pictures.current);
      gfx.texture.needsUpdate = true;
      return summary;
    };
    const update = () => {
      const summary = screenSummary(departmentStore.get().data, deptId);
      const key = screenKey(summary);
      if (key === last) return;
      last = key;
      draw();
      // Load the pictures it shows; draw again as each arrives.
      for (const item of summary?.items ?? []) {
        if (!item.file || pictures.current.has(item.id + item.file)) continue;
        const url = fileUrl(item);
        url?.then((u) => {
          if (!live) return;
          const img = new Image();
          img.onload = () => {
            if (!live) return;
            pictures.current.set(item.id, img);
            draw();
          };
          img.src = u;
        }, () => undefined);
        pictures.current.set(item.id + item.file, new Image());
      }
    };
    update();
    void document.fonts?.ready.then(() => live && draw());
    const off = departmentStore.subscribe(update);
    return () => {
      live = false;
      off();
    };
  }, [gfx, deptId, theme]);

  // The walk-up prompt.
  useEffect(() => {
    const timer = setInterval(() => {
      const near = Math.hypot(playerPose.x - world.x, playerPose.z - world.z) < REACH && Math.abs(playerPose.y - world.y) < 3.5;
      if (near) deptUi.setNearScreen(deptId);
      else if (deptUi.get().nearScreen === deptId) deptUi.setNearScreen(null);
    }, 200);
    return () => {
      clearInterval(timer);
      if (deptUi.get().nearScreen === deptId) deptUi.setNearScreen(null);
    };
  }, [deptId, world.x, world.y, world.z]);

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  return (
    <group position={position} rotation-y={rotationY}>
      <mesh material={gfx.material}>
        <planeGeometry args={[size.w, size.h]} />
      </mesh>
    </group>
  );
}
