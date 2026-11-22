// What a Pages screen shows until the Pages feature fills it: a header ("Pages", "Kept up to date by
// your agents"), three faint page outlines (a chart, bars, a list) and "No pages yet" with one
// line under it. Drawn once per theme on a 1600 x 900 canvas and shared by every Pages screen on
// every floor and tower (one texture, never redrawn); near enough to read, the same layout shows
// as live HTML (PagesScreenHtml.tsx), from the same numbers below.

import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../../shared/brand";
import type { Theme } from "../../interior/themes";

export const PAGES_W = 1600;
export const PAGES_H = 900;

export type PagesColours = { background: string; panel: string; line: string; text: string; muted: string; accent: string };

/** The studio screens' colours (StudioWallScreen.tsx), so the walls of a floor match. */
export const PAGES_COLOURS: Record<Theme, PagesColours> = {
  default: { background: "#151518", panel: "#202026", line: "#3a3a44", text: brand.white, muted: "#9a9aa8", accent: brand.purple },
  halloween: { background: "#120f26", panel: "#1d1840", line: "#3a3266", text: "#f6f2ff", muted: "#a49cc8", accent: "#ff8a1f" },
};

export const PAGES_TEXT = {
  title: "Pages",
  note: "Kept up to date by your agents",
  empty: "No pages yet",
  line: "Pages your agents build and keep up to date will show here.",
} as const;

/** The layout on the 1600 x 900 grid: margins, header, the three cards, the empty state. */
export const PAGES_LAYOUT = {
  pad: 72,
  headY: 72,
  titleSize: 60,
  noteSize: 30,
  mark: { w: 40, h: 50, r: 8 },
  cards: { y: 196, h: 380, gap: 40, r: 24, inset: 36 },
  emptyY: 664,
  emptySize: 54,
  lineY: 744,
  lineSize: 32,
} as const;

/** The three outlines, in a card's inner box (0..1): a line chart, bars, list rows. */
export const LINE_POINTS: readonly [number, number][] = [
  [0, 0.72], [0.14, 0.6], [0.28, 0.66], [0.42, 0.42], [0.56, 0.5], [0.7, 0.3], [0.84, 0.36], [1, 0.16],
];
export const BAR_HEIGHTS: readonly number[] = [0.42, 0.64, 0.5, 0.82, 0.58, 0.72];
export const LIST_ROWS = 4;

export const cardWidth = (): number => {
  const { pad } = PAGES_LAYOUT;
  const { gap } = PAGES_LAYOUT.cards;
  return (PAGES_W - pad * 2 - gap * 2) / 3;
};

const FONT = '"Urbanist", -apple-system, system-ui, sans-serif';

/** Draws the empty state on a 1600 x 900 canvas. Pure apart from the canvas it is given. */
export function drawPages(ctx: CanvasRenderingContext2D, c: PagesColours): void {
  const L = PAGES_LAYOUT;
  ctx.clearRect(0, 0, PAGES_W, PAGES_H);
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, PAGES_W, PAGES_H);

  // Header: a small page mark in the accent, the title, the note on the right.
  const { mark } = L;
  ctx.fillStyle = c.accent;
  ctx.beginPath();
  ctx.roundRect(L.pad, L.headY + 4, mark.w, mark.h, mark.r);
  ctx.fill();
  ctx.fillStyle = c.background;
  for (const [y, w] of [[18, 22], [28, 22], [38, 14]] as const) ctx.fillRect(L.pad + 9, L.headY + 4 + y, w, 4);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = c.text;
  ctx.font = `700 ${L.titleSize}px ${FONT}`;
  ctx.fillText(PAGES_TEXT.title, L.pad + mark.w + 22, L.headY + 50);
  ctx.fillStyle = c.muted;
  ctx.font = `600 ${L.noteSize}px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(PAGES_TEXT.note, PAGES_W - L.pad, L.headY + 44);
  ctx.textAlign = "left";

  // The three outlines.
  const cw = cardWidth();
  const { cards } = L;
  for (let i = 0; i < 3; i++) {
    const x = L.pad + i * (cw + cards.gap);
    ctx.fillStyle = c.panel;
    ctx.beginPath();
    ctx.roundRect(x, cards.y, cw, cards.h, cards.r);
    ctx.fill();
    const ix = x + cards.inset;
    const iw = cw - cards.inset * 2;
    // A title bar and a shorter line under it.
    ctx.fillStyle = c.line;
    ctx.beginPath();
    ctx.roundRect(ix, cards.y + cards.inset, iw * 0.46, 18, 9);
    ctx.roundRect(ix, cards.y + cards.inset + 34, iw * 0.28, 12, 6);
    ctx.fill();
    const top = cards.y + 128;
    const bh = cards.h - 128 - cards.inset;
    if (i === 0) {
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      LINE_POINTS.forEach(([px, py], k) => (k === 0 ? ctx.moveTo(ix + px * iw, top + py * bh) : ctx.lineTo(ix + px * iw, top + py * bh)));
      ctx.stroke();
    } else if (i === 1) {
      const n = BAR_HEIGHTS.length;
      const g = 18;
      const w = (iw - g * (n - 1)) / n;
      ctx.fillStyle = c.line;
      ctx.beginPath();
      BAR_HEIGHTS.forEach((v, k) => ctx.roundRect(ix + k * (w + g), top + bh * (1 - v), w, bh * v, 6));
      ctx.fill();
    } else {
      const rh = bh / LIST_ROWS;
      ctx.fillStyle = c.line;
      ctx.beginPath();
      for (let k = 0; k < LIST_ROWS; k++) {
        const y = top + k * rh + rh / 2;
        ctx.roundRect(ix, y - 14, 28, 28, 8);
        ctx.roundRect(ix + 48, y - 7, iw * (k % 2 ? 0.52 : 0.68), 14, 7);
      }
      ctx.fill();
    }
  }

  // The empty state.
  ctx.fillStyle = c.text;
  ctx.font = `700 ${L.emptySize}px ${FONT}`;
  ctx.fillText(PAGES_TEXT.empty, L.pad, L.emptyY + L.emptySize * 0.8);
  ctx.fillStyle = c.muted;
  ctx.font = `500 ${L.lineSize}px ${FONT}`;
  ctx.fillText(PAGES_TEXT.line, L.pad, L.lineY + L.lineSize * 0.8);
}

const materials = new Map<Theme, { material: MeshBasicMaterial; redraw(): void }>();

/**
 * The faces' material in a theme: unlit and not tone mapped, as every screen; one per theme, kept
 * for the session (the texture is drawn once, again only when the bundled font arrives).
 */
export function pagesMaterial(theme: Theme): MeshBasicMaterial {
  const hit = materials.get(theme);
  if (hit) return hit.material;
  const canvas = document.createElement("canvas");
  canvas.width = PAGES_W;
  canvas.height = PAGES_H;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
  const redraw = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawPages(ctx, PAGES_COLOURS[theme]);
    texture.needsUpdate = true;
  };
  redraw();
  void document.fonts?.ready.then(redraw);
  materials.set(theme, { material, redraw });
  return material;
}
