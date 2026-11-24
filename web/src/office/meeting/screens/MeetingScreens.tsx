// The Meeting floor's four screens (`layout.meetingScreens`). Their bezels hang on the walls as
// the shell's `display` features; this draws the pictures in front of them.
//
// - The picture (emptyPicture.ts): the floor's own, or the running meeting's title, host and who
//   is here (spec meetings), drawn again only when that changes. One canvas texture and material
//   per theme for every screen showing it, kept for the session, and those screens' quads merged
//   into one geometry: one draw call however many show it.
// - A share (spec meeting-screens): the holder's desktop as a video texture, letterboxed on the
//   screen's black, per screen (two draw calls each), from the same track the full view uses.
//
// Nothing runs per frame here; the video texture uploads only when a new frame arrives.

import type { ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, MeshBasicMaterial, SRGBColorSpace } from "three";
import { floorY } from "../../interior/dimensions";
import type { Theme } from "../../interior/themes";
import type { FloorLayout, MeetingScreen } from "../../interior/types";
import { drawEmptyPicture, type MeetingBoard, PICTURE_H, PICTURE_W, pictureColours } from "./emptyPicture";
import { useMeetingBoard } from "./useMeetingBoard";
import { presence } from "../../multiplayer/session";
import { useVideoTexture } from "../../voice/videoTexture";
import { media, useVoiceRoom } from "../../voice/voiceRoomStore";
import { useAgentRoom } from "../agentStore";
import { meetingStore, useMeeting } from "../meetingStore";
import { BoardFace } from "./BoardFace";
import { openFullView } from "../screenActions";
import { hintAllowed } from "../screenRules";

type Picture = { canvas: HTMLCanvasElement; texture: CanvasTexture; material: MeshBasicMaterial; drawn: string };
const pictures = new Map<Theme, Picture>();
/** What the pictures say now (null: no meeting). */
let board: MeetingBoard | null = null;

/** Draws (or draws again, once the bundled font is in) a theme's picture. */
function paint(theme: Theme, pic: Picture): void {
  const ctx = pic.canvas.getContext("2d");
  if (!ctx) return;
  drawEmptyPicture(ctx, pictureColours(theme), board);
  pic.drawn = JSON.stringify(board);
  pic.texture.needsUpdate = true;
}

/** The empty picture of a theme: one canvas texture and material for all four screens. */
export function emptyPicture(theme: Theme): Picture {
  let pic = pictures.get(theme);
  if (!pic) {
    const canvas = document.createElement("canvas");
    canvas.width = PICTURE_W;
    canvas.height = PICTURE_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    pic = { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }), drawn: "" };
    pictures.set(theme, pic);
    paint(theme, pic);
    const made = pic;
    void document.fonts?.ready.then(() => paint(theme, made));
  }
  return pic;
}

/**
 * The four pictures as one geometry: a quad per screen at its centre, facing its yaw, sized to
 * its picture, each with the whole texture. Building-local, y up from the floor.
 */
export function screenQuads(screens: readonly MeetingScreen[]): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  screens.forEach((s, i) => {
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    // The picture's right-hand direction as seen by someone facing it.
    const rx = fz;
    const rz = -fx;
    const hw = s.width / 2;
    const hh = s.height / 2;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const a = (u - 0.5) * 2 * hw;
      const b = (v - 0.5) * 2 * hh;
      pos.push(s.x + rx * a, s.y + b, s.z + rz * a);
      uv.push(u, v);
      nor.push(fx, 0, fz);
    }
    const k = i * 4;
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** The letterbox round a share: the video wall's own black, so bars read as part of the thin edge. */
const letterbox = new MeshBasicMaterial({ color: new Color("#0b0b0e"), toneMapped: false });

/** A box's size to fit `aspect` inside `w` x `h`. */
export function fitInside(aspect: number, w: number, h: number): { w: number; h: number } {
  return aspect >= w / h ? { w, h: w / aspect } : { w: h * aspect, h };
}

/**
 * A person's desktop on one screen: the screen's black ground and the video letterboxed on it,
 * 2 mm in front. Mipmapped (`sharp`) so small text stays clean from across the hall. Reports when
 * its first frame is in, so the meeting picture stays up until then. A click opens the full view.
 */
function ShareFace({ screen, track, y, onReady }: { screen: MeetingScreen; track: MediaStreamTrack; y: number; onReady: (n: number, ready: boolean) => void }) {
  const live = useVideoTexture(track, { sharp: true });
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => material.dispose(), [material]);
  material.map = live?.texture ?? null;
  material.needsUpdate = true;
  const ready = !!live?.ready;
  useEffect(() => {
    onReady(screen.n, ready);
    return () => onReady(screen.n, false);
  }, [ready, screen.n, onReady]);
  const fit = fitInside(live?.aspect ?? 16 / 9, screen.width, screen.height);
  const open = (e: ThreeEvent<MouseEvent>) => {
    if (document.pointerLockElement) return;
    e.stopPropagation();
    if (hintAllowed(meetingStore.get().view, presence.get().selfId)) openFullView(screen.n);
  };
  const hover = (on: boolean) => () => {
    if (!document.pointerLockElement) document.body.style.cursor = on ? "pointer" : "";
  };
  return (
    <group position={[screen.x, y + screen.y, screen.z]} rotation-y={screen.yaw} visible={ready}>
      <mesh material={letterbox} onClick={open} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        <planeGeometry args={[screen.width, screen.height]} />
      </mesh>
      <mesh material={material} position-z={0.002}>
        <planeGeometry args={[fit.w, fit.h]} />
      </mesh>
    </group>
  );
}

/**
 * The four screens. Each shows what the meeting puts on it (spec meeting-screens): a share as a
 * video texture once its track is here (mine, or a holder's I subscribe to while present in the
 * hall), else the meeting's picture (or the floor's, with no meeting). The screens showing the
 * picture stay one merged mesh and one draw call; a share adds two (its ground and its video).
 * A board (spec meeting-agent) draws its own picture once the room has sent it (BoardFace.tsx),
 * with its live page over it up close.
 */
export function MeetingScreens({ layout, theme }: { layout: FloorLayout; theme: Theme }) {
  const screens = layout.meetingScreens;
  const m = useMeeting();
  const v = useVoiceRoom();
  void v.mediaVersion;
  const [ready, setReady] = useState<ReadonlySet<number>>(() => new Set());
  const onReady = useCallback((n: number, on: boolean) => {
    setReady((was) => {
      if (was.has(n) === on) return was;
      const next = new Set(was);
      if (on) next.add(n);
      else next.delete(n);
      return next;
    });
  }, []);
  const shares = (screens ?? []).flatMap((s) => {
    const c = m.view?.screens[s.n - 1];
    const track = c?.kind === "share" ? (media.shares.get(c.holder) ?? null) : null;
    return track ? [{ screen: s, track }] : [];
  });
  const room = useAgentRoom();
  const boards = (screens ?? []).flatMap((s) => {
    const c = m.view?.screens[s.n - 1];
    const board = c?.kind === "board" ? room.boards.get(c.boardId) : undefined;
    return board ? [{ screen: s, board }] : [];
  });
  // The screens with the picture: every one but those whose share has its first frame, and boards.
  const pictured = (screens ?? []).filter((s) => (!ready.has(s.n) || !shares.some((x) => x.screen.n === s.n)) && !boards.some((b) => b.screen.n === s.n));
  const key = pictured.map((s) => s.n).join();
  const geometry = useMemo(() => (pictured.length ? screenQuads(pictured) : null), [key, screens]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  // The running meeting: drawn again only when its title, host or who is here changes.
  const now = useMeetingBoard();
  useEffect(() => {
    board = now;
    const pic = emptyPicture(theme);
    if (pic.drawn !== JSON.stringify(now)) paint(theme, pic);
  }, [now, theme]);
  if (!screens?.length) return null;
  const y = floorY(layout.level, 0);
  return (
    <>
      {geometry && <mesh geometry={geometry} material={emptyPicture(theme).material} position-y={y} />}
      {shares.map(({ screen, track }) => (
        <ShareFace key={`${screen.n}:${track.id}`} screen={screen} track={track} y={y} onReady={onReady} />
      ))}
      {boards.map(({ screen, board }) => (
        <BoardFace key={`${screen.n}:${board.boardId}`} screen={screen} board={board} y={y} agent={m.view?.agent ?? null} />
      ))}
    </>
  );
}
