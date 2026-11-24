// The foyer's meeting sign: brass lettering on the hall's deep green wall, facing the lift. With no
// meeting, "Meeting floor" and "No meeting right now"; while one runs (spec meetings), its title,
// its host and who is inside. One canvas texture per theme, drawn again only when what it says
// changes (and once the bundled font is in); nothing runs per frame.

import { useEffect, useMemo } from "react";
import { CanvasTexture, Color, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { floorY } from "../interior/dimensions";
import { MEETING_SIGN } from "../interior/meetingFloor";
import { paletteFor } from "../interior/palette";
import type { Theme } from "../interior/themes";
import { EMPTY_TEXT, fitSize, type MeetingBoard } from "./screens/emptyPicture";
import { useMeetingBoard } from "./screens/useMeetingBoard";
import { signLine } from "./meetingRules";

const PX_PER_M = 520;
const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';

/** The sign's lettering, on a transparent canvas the size of the sign. */
export function drawSign(ctx: CanvasRenderingContext2D, w: number, h: number, theme: Theme, board: MeetingBoard | null = null): void {
  const p = paletteFor(theme);
  const brass = p.liftTrim.clone().lerp(new Color(1, 1, 1), theme === "halloween" ? 0.1 : 0.12);
  const css = (c: Color) => `#${c.getHexString()}`;
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = css(brass);
  if (board) {
    ctx.font = `600 ${Math.round(h * 0.1)}px ${TEXT}`;
    ctx.globalAlpha = 0.82;
    ctx.fillText("MEETING IN PROGRESS", w / 2, h * 0.17, w * 0.98);
    ctx.globalAlpha = 1;
    const title = board.title.toUpperCase();
    const px = fitSize(title, (t, size) => ((ctx.font = `700 ${size}px ${TEXT}`), ctx.measureText(t).width), w * 0.96, Math.round(h * 0.3), Math.round(h * 0.16));
    ctx.font = `700 ${px}px ${TEXT}`;
    ctx.fillText(title, w / 2, h * 0.5, w * 0.98);
    ctx.fillRect(w / 2 - h * 0.18, h * 0.62, h * 0.36, Math.max(2, h * 0.012));
    ctx.globalAlpha = 0.82;
    ctx.font = `500 ${Math.round(h * 0.13)}px ${TEXT}`;
    ctx.fillText(signLine(board), w / 2, h * 0.85, w * 0.98);
    ctx.globalAlpha = 1;
    return;
  }
  ctx.font = `700 ${Math.round(h * 0.4)}px ${TEXT}`;
  ctx.fillText(EMPTY_TEXT.title.toUpperCase(), w / 2, h * 0.5, w * 0.98);
  // A short brass rule, then the line under it.
  ctx.fillRect(w / 2 - h * 0.18, h * 0.62, h * 0.36, Math.max(2, h * 0.012));
  ctx.globalAlpha = 0.82;
  ctx.font = `500 ${Math.round(h * 0.15)}px ${TEXT}`;
  ctx.fillText(EMPTY_TEXT.line, w / 2, h * 0.86, w * 0.98);
  ctx.globalAlpha = 1;
}

type Sign = { canvas: HTMLCanvasElement; texture: CanvasTexture; material: MeshBasicMaterial; draw: () => void; drawn: string };
const signs = new Map<Theme, Sign>();
let board: MeetingBoard | null = null;

function signFor(theme: Theme): Sign {
  let s = signs.get(theme);
  if (!s) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(MEETING_SIGN.w * PX_PER_M);
    canvas.height = Math.round(MEETING_SIGN.h * PX_PER_M);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const made: Sign = { canvas, texture, material: new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }), draw: () => {}, drawn: "" };
    const draw = () => {
      const ctx = made.canvas.getContext("2d");
      if (!ctx) return;
      drawSign(ctx, made.canvas.width, made.canvas.height, theme, board);
      made.drawn = JSON.stringify(board);
      made.texture.needsUpdate = true;
    };
    made.draw = draw;
    s = made;
    signs.set(theme, s);
    draw();
    void document.fonts?.load(`700 40px ${TEXT}`).then(draw, () => {});
  }
  return s;
}

export function MeetingSign({ level, theme }: { level: number; theme: Theme }) {
  const geometry = useMemo(() => new PlaneGeometry(MEETING_SIGN.w, MEETING_SIGN.h), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const now = useMeetingBoard();
  useEffect(() => {
    board = now;
    const s = signFor(theme);
    if (s.drawn !== JSON.stringify(now)) s.draw();
  }, [now, theme]);
  return (
    <mesh
      geometry={geometry}
      material={signFor(theme).material}
      position={[MEETING_SIGN.x, floorY(level, 0) + MEETING_SIGN.y, MEETING_SIGN.z]}
      rotation-y={MEETING_SIGN.yaw}
      renderOrder={2}
    />
  );
}
