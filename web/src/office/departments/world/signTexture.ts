// The words on a building's sign and on a plot's sign, drawn once on a canvas (never per frame),
// in the brand type, as an unlit texture. Redrawn only when the words, the theme or the fonts
// change.

import { CanvasTexture, SRGBColorSpace } from "three";
import { brand } from "../../../shared/brand";
import type { Theme } from "../../interior/themes";

const DISPLAY = '"Anton", Impact, sans-serif';
const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';
const HALLOWEEN = "#ff8a1f";

export type SignWords = { title: string; line?: string; accent: string };

/** A canvas `w` by `h` pixels with the sign drawn on it. */
export function drawSign(canvas: HTMLCanvasElement, words: SignWords, theme: Theme): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const accent = theme === "halloween" ? HALLOWEEN : words.accent;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = theme === "halloween" ? "#1c1640" : brand.ink;
  ctx.fillRect(0, 0, w, h);
  // A strip of the accent along the bottom, like the plaza monument's lit band.
  ctx.fillStyle = accent;
  ctx.fillRect(0, h - h * 0.09, w, h * 0.09);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // The title may have several lines ("Design\nStudio"); they share the space above the line.
  const lines = words.title.toUpperCase().split("\n");
  const area = words.line ? h * 0.72 : h * 0.9;
  const size = Math.min(area / (lines.length * 1.02), w * 0.3);
  ctx.font = `400 ${size}px ${DISPLAY}`;
  ctx.fillStyle = "#ffffff";
  const first = (words.line ? h * 0.38 : h * 0.47) - ((lines.length - 1) * size * 1.02) / 2;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, first + i * size * 1.02, w * 0.9));
  if (words.line) {
    ctx.font = `800 ${Math.min(h * 0.075, w * 0.075)}px ${TEXT}`;
    ctx.fillStyle = accent;
    ctx.fillText(words.line, w / 2, h * 0.83, w * 0.9);
  }
}

/** A tall banner: the accent, the name reading upwards in white, a thin white border. */
export function drawBanner(canvas: HTMLCanvasElement, name: string, accentHex: string, theme: Theme): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const accent = theme === "halloween" ? HALLOWEEN : accentHex;
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = w * 0.035;
  ctx.strokeRect(w * 0.07, w * 0.07, w - w * 0.14, h - w * 0.14);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `400 ${w * 0.56}px ${DISPLAY}`;
  ctx.fillText(name.toUpperCase(), 0, w * 0.03, h * 0.82);
  ctx.restore();
}

export function makeSignTexture(w: number, h: number): { canvas: HTMLCanvasElement; texture: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, texture };
}

/** True once the bundled brand fonts are loaded (the sign is drawn again then). */
export function brandFontsReady(): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!fonts) return Promise.resolve();
  return Promise.all([fonts.load(`400 64px ${DISPLAY}`), fonts.load(`800 24px ${TEXT}`)]).then(
    () => undefined,
    () => undefined,
  );
}
