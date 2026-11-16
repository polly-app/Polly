// What the monitors on the desks show: three screens drawn once on canvases, a code editor, a
// dashboard and an agent chat, so a floor full of desks reads as people at work. Unlit, so the
// screens glow in any light. One material per (variant, theme), kept for the session.

import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../shared/brand";
import { mulberry32 } from "../world/noise";
import type { Theme } from "./themes";

export const SCREEN_VARIANTS = 3;
const W = 1024;
const H = 400; // about the shape of a 21:9 ultrawide
/** Width over height of the screen canvases. */
export const SCREEN_ASPECT = W / H;

type Colors = { bg: string; panel: string; text: string; dim: string; accents: string[] };

const COLORS: Record<Theme, Colors> = {
  default: { bg: "#14131b", panel: "#1d1c27", text: "#e8e6f0", dim: "#6d6a80", accents: [brand.purple, brand.blue, brand.pink, brand.yellow, "#3ecf8e"] },
  halloween: { bg: "#120a14", panel: "#1c1020", text: "#f3e6d8", dim: "#7a5f6e", accents: ["#ff8a1f", "#b14cff", brand.yellow, "#ff5a5a", "#7ad14a"] },
};

function editor(ctx: CanvasRenderingContext2D, c: Colors, rand: () => number) {
  ctx.fillStyle = c.panel;
  ctx.fillRect(0, 0, 190, H);
  ctx.fillStyle = c.dim;
  for (let i = 0; i < 16; i++) ctx.fillRect(22 + (i % 3 === 0 ? 0 : 16), 30 + i * 21, 60 + rand() * 80, 8);
  let y = 26;
  for (let line = 0; line < 17; line++) {
    ctx.fillStyle = c.dim;
    ctx.fillRect(208, y, 16, 8);
    let x = 240 + Math.floor(rand() * 4) * 22;
    const tokens = 1 + Math.floor(rand() * 5);
    for (let t = 0; t < tokens && x < W - 40; t++) {
      const w = 30 + rand() * 120;
      ctx.fillStyle = rand() < 0.45 ? c.text : c.accents[Math.floor(rand() * c.accents.length)];
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x, y, w, 9);
      x += w + 12;
    }
    ctx.globalAlpha = 1;
    y += 22;
  }
}

function dashboard(ctx: CanvasRenderingContext2D, c: Colors, rand: () => number) {
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = c.panel;
    ctx.fillRect(24 + i * 330, 24, 310, 90);
    ctx.fillStyle = c.accents[i];
    ctx.fillRect(44 + i * 330, 70, 120 + rand() * 80, 22);
    ctx.fillStyle = c.dim;
    ctx.fillRect(44 + i * 330, 44, 90, 10);
  }
  ctx.fillStyle = c.panel;
  ctx.fillRect(24, 134, 640, 242);
  ctx.strokeStyle = c.accents[1];
  ctx.lineWidth = 4;
  ctx.beginPath();
  let v = 0.5;
  for (let x = 0; x <= 600; x += 20) {
    v = Math.min(Math.max(v + (rand() - 0.42) * 0.18, 0.1), 0.95);
    const px = 44 + x;
    const py = 356 - v * 190;
    if (x === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.fillStyle = c.panel;
  ctx.fillRect(684, 134, 316, 242);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = c.accents[(i + 2) % c.accents.length];
    ctx.fillRect(704, 156 + i * 36, 14, 14);
    ctx.fillStyle = c.text;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(730, 158 + i * 36, 80 + rand() * 150, 10);
    ctx.globalAlpha = 1;
  }
}

function chat(ctx: CanvasRenderingContext2D, c: Colors, rand: () => number) {
  ctx.fillStyle = c.panel;
  ctx.fillRect(0, 0, 230, H);
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = c.accents[i % c.accents.length];
    ctx.beginPath();
    ctx.arc(36, 40 + i * 48, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.dim;
    ctx.fillRect(62, 34 + i * 48, 90 + rand() * 60, 9);
  }
  let y = 30;
  for (let i = 0; i < 6; i++) {
    const mine = i % 2 === 1;
    const w = 220 + rand() * 360;
    const h = 34 + Math.floor(rand() * 2) * 22;
    ctx.fillStyle = mine ? c.accents[0] : c.panel;
    ctx.globalAlpha = mine ? 0.9 : 1;
    const x = mine ? W - 30 - w : 260;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = mine ? "#ffffff" : c.text;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(x + 16, y + 14, w * 0.7, 8);
    if (h > 40) ctx.fillRect(x + 16, y + 34, w * 0.45, 8);
    ctx.globalAlpha = 1;
    y += h + 18;
  }
}

const DRAW = [editor, dashboard, chat] as const;
const materials = new Map<string, MeshBasicMaterial>();

/** The screen material of a variant (0 to SCREEN_VARIANTS - 1) in a theme. */
export function screenMaterial(variant: number, theme: Theme): MeshBasicMaterial {
  const key = `${variant}:${theme}`;
  let m = materials.get(key);
  if (m) return m;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const c = COLORS[theme];
  if (ctx) {
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);
    DRAW[variant % DRAW.length](ctx, c, mulberry32(97 + variant * 13));
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  m = new MeshBasicMaterial({ map, toneMapped: false });
  m.color.setScalar(0.92);
  materials.set(key, m);
  return m;
}
