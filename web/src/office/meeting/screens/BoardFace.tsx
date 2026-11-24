// A board on one of the hall's screens (spec meeting-agent): its picture from afar (the space
// card's layout on a 1024 x 576 canvas, one material per board, drawn again only when the board
// or its agent's face changes) and, once the screen is large in view, the live page over it in
// the spaces frame as it is: sandboxed, no network, nothing saved. A click opens the full view.

import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import type { BoardPayload } from "../../../shared/net";
import { portraitUrl } from "../../characters/catalog";
import type { MeetingScreen } from "../../interior/types";
import { presence } from "../../multiplayer/session";
import { SpaceFrame } from "../../spaces/SpaceFrame";
import { CARD_H, CARD_W, cardKey, drawCard, SPACE_COLOURS } from "../../spaces/screens/spaceCard";
import { ScreenHtml } from "../../worldScreen/ScreenHtml";
import { boardCard } from "../boardRules";
import { meetingStore } from "../meetingStore";
import { openFullView } from "../screenActions";
import { hintAllowed } from "../screenRules";

/** The live page's own size: 16:9, as the screens and the boards' layout. */
export const BOARD_PX = { w: 1280, h: 720 } as const;

type Props = { screen: MeetingScreen; board: BoardPayload; y: number; agent: { name: string; look: string } | null };

export function BoardFace({ screen, board, y, agent }: Props) {
  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }), drawn: "" };
  }, []);
  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );
  const face = useImage(agent ? portraitUrl(agent.look) : null);
  const view = useMemo(() => boardCard(board, agent?.name ?? null, screen.n), [board, agent?.name, screen.n]);
  useEffect(() => {
    const draw = () => {
      const ctx = gfx.canvas.getContext("2d");
      if (!ctx) return;
      const key = cardKey(view, SPACE_COLOURS, !!face);
      if (key === gfx.drawn) return;
      gfx.drawn = key;
      drawCard(ctx, view, SPACE_COLOURS, face ?? undefined);
      gfx.texture.needsUpdate = true;
    };
    draw();
    let live = true;
    void document.fonts?.ready.then(() => {
      if (!live) return;
      gfx.drawn = "";
      draw();
    });
    return () => {
      live = false;
    };
  }, [gfx, view, face]);

  const doc = useMemo(() => ({ version: 1, html: board.html, state: {} }), [board.html]);
  const open = (e: ThreeEvent<MouseEvent>) => {
    if (document.pointerLockElement) return;
    e.stopPropagation();
    if (hintAllowed(meetingStore.get().view, presence.get().selfId)) openFullView(screen.n);
  };
  const hover = (on: boolean) => () => {
    if (!document.pointerLockElement) document.body.style.cursor = on ? "pointer" : "";
  };
  return (
    <group position={[screen.x, y + screen.y, screen.z]} rotation-y={screen.yaw}>
      <mesh material={gfx.material} onClick={open} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        <planeGeometry args={[screen.width, screen.height]} />
      </mesh>
      <ScreenHtml width={screen.width} height={screen.height} px={BOARD_PX} maxZoom={2}>
        <SpaceFrame className="ms-board-live" spaceId={board.boardId} doc={doc} title={board.title} surface="screen" saves={false} />
      </ScreenHtml>
    </group>
  );
}

/** An image loaded and decoded, or null until it is (or when it fails). */
function useImage(url: string | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    setImg(null);
    if (!url) return;
    let live = true;
    const el = new Image();
    el.src = url;
    el.decode().then(
      () => live && setImg(el),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [url]);
  return img;
}
