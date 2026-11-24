// The picture a space screen shows from afar, on a 1024 x 576 canvas: who keeps the space (a face,
// or a lettered tile), when it changed, its title and summary, up to four highlights as tiles, and
// its version at the foot, in the space page's light colours (SPACE_COLOURS). A screen with no
// space draws the empty state (emptyPicture.ts, the floor's dark screen colours) scaled into the
// same canvas. Pure apart from the canvas it is given; `cardKey` changes only when the
// drawing would, so a screen redraws on change and never per frame.

import { brand } from "../../../shared/brand";
import type { Highlight } from "../types";
import { drawEmpty, EMPTY_W, type EmptyColours } from "./emptyPicture";

export const CARD_W = 1024;
export const CARD_H = 576;

/** A space's picture is light in either theme, as the page it stands for (the space kit's page,
 *  card, ink and muted), so walking up swaps it for the live page without a flash. */
export const SPACE_COLOURS: EmptyColours = {
  background: "#f7f7f9",
  panel: "#ffffff",
  line: "rgba(23, 21, 31, 0.09)",
  text: "#17151f",
  muted: "#6c6979",
  accent: brand.purple,
};

/** The tiles' soft shadow, as the kit's cards. */
function shadow(ctx: CanvasRenderingContext2D, on: boolean) {
  ctx.shadowColor = on ? "rgba(23, 21, 31, 0.10)" : "transparent";
  ctx.shadowBlur = on ? 18 : 0;
  ctx.shadowOffsetY = on ? 4 : 0;
}

export type CardView = {
  title: string;
  /** "Chief of Staff's space". */
  owner: string;
  /** "Team", "Studio" or "". */
  word: string;
  /** Initials for a tile when there is no face. */
  letters: string;
  summary: string;
  highlights: Highlight[];
  /** "Updated 2h ago". */
  updated: string;
  version: number;
  /** The foot line; a space's says its version (meeting boards say what they are). */
  foot?: string;
};

export const cardKey = (v: CardView | null, colours: EmptyColours, face: boolean): string => JSON.stringify([v, colours.background, face]);

const FONT = '"Urbanist", -apple-system, system-ui, sans-serif';
const PAD = 56;

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Up to `lines` lines of `text` within `max`, the last cut with an ellipsis. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let line = "";
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= max) {
      line = next;
      continue;
    }
    if (out.length === lines - 1) {
      out.push(fit(ctx, `${line} ${words.slice(i).join(" ")}`, max));
      return out;
    }
    out.push(line);
    line = words[i];
  }
  if (line) out.push(fit(ctx, line, max));
  return out.slice(0, lines);
}

function mark(ctx: CanvasRenderingContext2D, v: CardView, c: EmptyColours, face: CanvasImageSource | undefined, x: number, y: number, s: number) {
  ctx.save();
  if (face) {
    ctx.beginPath();
    ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
    ctx.fillStyle = c.panel;
    ctx.fill();
    ctx.clip();
    const img = face as HTMLImageElement;
    const iw = img.naturalWidth || s;
    const ih = img.naturalHeight || s;
    const k = Math.max(s / iw, s / ih);
    ctx.drawImage(face, x + (s - iw * k) / 2, y + (s - ih * k) * 0.2, iw * k, ih * k);
  } else {
    ctx.beginPath();
    ctx.roundRect(x, y, s, s, 16);
    ctx.fillStyle = c.accent;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = c.text;
    ctx.font = `700 ${Math.round(s * 0.36)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(v.letters || "S", x + s / 2, y + s / 2 + 1);
  }
  ctx.restore();
}

export function drawCard(ctx: CanvasRenderingContext2D, v: CardView | null, c: EmptyColours, face?: CanvasImageSource): void {
  ctx.save();
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  if (!v) {
    const k = CARD_W / EMPTY_W;
    ctx.scale(k, k);
    drawEmpty(ctx, c);
    ctx.restore();
    return;
  }
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.textBaseline = "alphabetic";
  const inner = CARD_W - PAD * 2;

  // Who keeps it, and when it changed.
  const s = 64;
  mark(ctx, v, c, face, PAD, 44, s);
  ctx.font = `600 26px ${FONT}`;
  ctx.fillStyle = c.muted;
  ctx.textAlign = "right";
  const updatedW = ctx.measureText(v.updated).width;
  ctx.fillText(v.updated, CARD_W - PAD, 86);
  ctx.textAlign = "left";
  const ownerX = PAD + s + 18;
  const owner = fit(ctx, v.owner, CARD_W - PAD - updatedW - 40 - ownerX - (v.word ? 110 : 0));
  ctx.fillStyle = c.text;
  ctx.globalAlpha = 0.86;
  ctx.fillText(owner, ownerX, 86);
  ctx.globalAlpha = 1;
  if (v.word) {
    const x = ownerX + ctx.measureText(owner).width + 14;
    ctx.font = `600 19px ${FONT}`;
    const w = ctx.measureText(v.word).width + 22;
    ctx.fillStyle = c.line;
    ctx.beginPath();
    ctx.roundRect(x, 62, w, 32, 16);
    ctx.fill();
    ctx.fillStyle = c.muted;
    ctx.fillText(v.word, x + 11, 85);
  }

  // The title and the summary.
  ctx.fillStyle = c.text;
  ctx.font = `700 52px ${FONT}`;
  ctx.fillText(fit(ctx, v.title, inner), PAD, 182);
  ctx.fillStyle = c.muted;
  ctx.font = `500 25px ${FONT}`;
  wrap(ctx, v.summary, inner, 2).forEach((line, i) => ctx.fillText(line, PAD, 226 + i * 34));

  // The highlights as tiles.
  const n = Math.min(4, v.highlights.length);
  const top = 312;
  const h = 170;
  if (n > 0) {
    const gap = 20;
    const w = (inner - gap * (n - 1)) / n;
    v.highlights.slice(0, n).forEach((hl, i) => {
      const x = PAD + i * (w + gap);
      ctx.fillStyle = c.panel;
      shadow(ctx, true);
      ctx.beginPath();
      ctx.roundRect(x, top, w, h, 22);
      ctx.fill();
      shadow(ctx, false);
      ctx.fillStyle = c.text;
      ctx.font = `700 ${n > 3 ? 48 : 56}px ${FONT}`;
      ctx.fillText(fit(ctx, hl.value, w - 48), x + 24, top + 92);
      ctx.fillStyle = c.muted;
      ctx.font = `600 22px ${FONT}`;
      ctx.fillText(fit(ctx, hl.label, w - 48), x + 24, top + 136);
    });
  } else {
    ctx.fillStyle = c.panel;
    shadow(ctx, true);
    ctx.beginPath();
    ctx.roundRect(PAD, top, inner, h, 22);
    ctx.fill();
    shadow(ctx, false);
    ctx.fillStyle = c.muted;
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText("Walk up to read it", PAD + 28, top + h / 2 + 8);
  }

  // The foot: what this is, and its version.
  ctx.fillStyle = c.accent;
  ctx.beginPath();
  ctx.roundRect(PAD, 524, 18, 22, 4);
  ctx.fill();
  ctx.fillStyle = c.muted;
  ctx.font = `600 21px ${FONT}`;
  ctx.fillText(v.foot ?? `Space · version ${v.version}`, PAD + 30, 542);
  ctx.restore();
}
