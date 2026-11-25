// What a space screen shows while it shows no space, in the brand's sticker look: a sky with
// drifting pixel clouds, an Anton headline that says the screen is ready for a space, how one comes
// to be (ask in chat, they build it, it shows here), and four white sticker cards of what a space
// can be, each with a request someone would type: a dashboard, a tracker, deadlines, a watch (the
// uses people make of such pages). No walk-up hints: those are the HUD's.
//
// Drawn on a 1600 x 900 canvas at a time `t` in seconds. The screen's picture from afar is drawn
// once at t = 0; up close the same drawing runs live (the clouds drift, the cards float a little),
// so the swap moves nothing. Pure apart from the canvas it is given.

import { brand } from "../../../shared/brand";

export const W = 1600;

export const H = 900;

const INK = "#0d0d14";

const NAVY = brand.ink;

const ANTON = 'Anton, Impact, "Arial Narrow", sans-serif';

const URBAN = 'Urbanist, -apple-system, system-ui, sans-serif';

/** Loads the bundled fonts the drawings use; resolves either way. */
export function emptyFonts(): Promise<void> {
  const fonts = typeof document === "undefined" ? null : document.fonts;
  if (!fonts?.load) return Promise.resolve();
  return Promise.all([fonts.load(`400 64px Anton`), fonts.load(`700 32px Urbanist`), fonts.load(`800 32px Urbanist`)]).then(
    () => undefined,
    () => undefined,
  );
}

/** Draws the empty screen. */
export function drawEmptyScreen(ctx: CanvasRenderingContext2D, t = 0): void {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, brand.blue);
  sky.addColorStop(0.55, "#a9d0ff");
  sky.addColorStop(1, "#f4f9ff");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Pixel clouds drifting across the top.
  dither(ctx, 0, 0, W, 420, 10, [null, "rgba(255,255,255,0.45)", "rgba(255,255,255,0.8)", "#ffffff"], (u, v) => {
    const drift = t * 0.018;
    const c = 0.55 * Math.sin((u + drift) * 7.1) + 0.35 * Math.sin((u * 1.7 - drift * 1.3) * 11 + v * 3) + 0.25 * Math.sin((u + drift * 0.6) * 23 + v * 9);
    return clamp01((c * 0.32 + 0.5) * (1 - v * 1.05) + 0.08 - v * 0.25);
  });

  mark(ctx, 80, 78, brand.purple, "#ffffff");
  ctx.fillStyle = NAVY;
  ctx.font = `800 26px ${URBAN}`;
  spaced(ctx, "SPACES", 144, 112, 4);

  ctx.fillStyle = INK;
  ctx.font = `400 132px ${ANTON}`;
  ["THIS SCREEN", "IS READY FOR", "A SPACE"].forEach((line, i) => ctx.fillText(line, 76, 300 + i * 132));

  ctx.fillStyle = NAVY;
  ctx.font = `600 32px ${URBAN}`;
  wrap(ctx, "Ask any agent or team for a live page: a dashboard, a tracker, a plan. It lands here and they keep it up to date.", 80, 612, 660, 44);

  // How it goes, in three steps.
  let x = 80;
  ["Ask in chat", "They build it", "It shows here"].forEach((step, i) => {
    x = pill(ctx, x, 744, `${i + 1}  ${step}`, i === 2 ? INK : "#ffffff", i === 2 ? "#ffffff" : INK) + 18;
    if (i < 2) {
      ctx.fillStyle = NAVY;
      ctx.font = `800 34px ${URBAN}`;
      ctx.fillText("→", x - 2, 786);
      x += 42;
    }
  });

  // Four sticker cards of what a space can be, upright in a two-by-two grid, floating a little.
  const cards: [number, number, (b: Box) => void, (typeof USES)[number]][] = [
    [868, 116, (b) => bars(ctx, b, brand.blue, [0.38, 0.52, 0.46, 0.7, 0.62, 0.88]), USES[0]],
    [1212, 116, (b) => checklist(ctx, b, 4, 2, "#9cc93a"), USES[1]],
    [868, 472, (b) => countdown(ctx, b, "12", "days to launch", "#efb92a"), USES[2]],
    [1212, 472, (b) => spark(ctx, b, "#7d6ff5"), USES[3]],
  ];
  cards.forEach(([cx, cy, draw, use], i) => {
    const bob = t === 0 ? 0 : Math.sin(t * 0.9 + i * 1.7) * 4;
    card(ctx, cx, cy + bob, 300, 312, use.kind, use.tone, use.ask, draw);
  });
  ctx.restore();
}

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: string, tone: string, ask: string, draw: (b: Box) => void) {
  ctx.save();
  ctx.translate(x, y);
  puffy(ctx, 0, 0, w, h, 30);
  tag(ctx, 22, 22, kind, tone);
  draw({ x: 24, y: 76, w: w - 48, h: 128 });
  ctx.fillStyle = INK;
  ctx.font = `700 23px ${URBAN}`;
  wrap(ctx, `“${ask}”`, 24, 246, w - 48, 30);
  ctx.restore();
}

/** What spaces are for: each a kind, a colour, and a request someone would type. */
const USES = [
  { kind: "Dashboard", tone: brand.blue, ask: "Chart signups, trials and conversions" },
  { kind: "Tracker", tone: "#9cc93a", ask: "Track launch tasks, owners and status" },
  { kind: "Deadlines", tone: "#efb92a", ask: "Flag anything due in the next 14 days" },
  { kind: "Watch", tone: "#7d6ff5", ask: "Show what changed on rivals' pricing" },
] as const;

// --- Little pictures ---------------------------------------------------------------------------

type Box = { x: number; y: number; w: number; h: number };

function bars(ctx: CanvasRenderingContext2D, b: Box, tone: string, values: number[]) {
  const gap = 12;
  const bw = (b.w - gap * (values.length - 1)) / values.length;
  values.forEach((v, i) => {
    ctx.fillStyle = i === values.length - 1 ? tone : mix(tone, 0.45);
    ctx.beginPath();
    ctx.roundRect(b.x + i * (bw + gap), b.y + b.h * (1 - v), bw, b.h * v, 8);
    ctx.fill();
  });
}

function checklist(ctx: CanvasRenderingContext2D, b: Box, rows: number, done: number, tone: string) {
  const rh = b.h / rows;
  for (let i = 0; i < rows; i++) {
    const y = b.y + i * rh + rh / 2;
    ctx.fillStyle = i < done ? tone : "#eef0f6";
    ctx.beginPath();
    ctx.arc(b.x + 13, y, 13, 0, Math.PI * 2);
    ctx.fill();
    if (i < done) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(b.x + 7, y);
      ctx.lineTo(b.x + 12, y + 5);
      ctx.lineTo(b.x + 20, y - 5);
      ctx.stroke();
    }
    ctx.fillStyle = i < done ? "#d6d9e4" : "#c4c8d6";
    ctx.beginPath();
    ctx.roundRect(b.x + 40, y - 7, b.w * (i % 2 ? 0.5 : 0.7), 14, 7);
    ctx.fill();
  }
}

function countdown(ctx: CanvasRenderingContext2D, b: Box, n: string, label: string, tone: string) {
  ctx.fillStyle = INK;
  ctx.font = `400 92px ${ANTON}`;
  ctx.fillText(n, b.x, b.y + 88);
  const nw = ctx.measureText(n).width;
  ctx.fillStyle = "#5d6676";
  ctx.font = `700 22px ${URBAN}`;
  ctx.fillText(label, b.x + nw + 14, b.y + 84);
  ctx.fillStyle = "#eef0f6";
  ctx.beginPath();
  ctx.roundRect(b.x, b.y + 108, b.w, 16, 8);
  ctx.fill();
  ctx.fillStyle = tone;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y + 108, b.w * 0.64, 16, 8);
  ctx.fill();
}

function spark(ctx: CanvasRenderingContext2D, b: Box, tone: string) {
  const pts = [0.62, 0.58, 0.66, 0.5, 0.54, 0.3, 0.36, 0.22, 0.26, 0.12];
  ctx.strokeStyle = tone;
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = b.x + (i / (pts.length - 1)) * b.w;
    const y = b.y + p * b.h;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.stroke();
  const lx = b.x + b.w;
  const ly = b.y + pts[pts.length - 1] * b.h;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(lx, ly, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = tone;
  ctx.lineWidth = 5;
  ctx.stroke();
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/**
 * An ordered-dither field: each `cell` square takes one of `tones` (darkest first; null draws
 * nothing) by the field's value at its centre, `f(u, v)` in 0..1 over the box, high = first tone
 * when `darkHigh`, else high = last tone. Cells of a tone are filled in one path.
 */
export function dither(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cell: number, tones: (string | null)[], f: (u: number, v: number) => number, darkHigh = false): void {
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const n = tones.length - 1;
  const paths = tones.map(() => new Path2D());
  const used = tones.map(() => false);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const value = clamp01(f((i + 0.5) / cols, (j + 0.5) / rows));
      const scaled = (darkHigh ? 1 - value : value) * n;
      const base = Math.floor(scaled);
      const k = Math.min(n, scaled - base > BAYER[(j & 3) * 4 + (i & 3)] ? base + 1 : base);
      if (tones[k] === null) continue;
      paths[k].rect(x + i * cell, y + j * cell, cell, cell);
      used[k] = true;
    }
  }
  tones.forEach((tone, k) => {
    if (!tone || !used[k]) return;
    ctx.fillStyle = tone;
    ctx.fill(paths[k]);
  });
}

/** A white card with a soft drop shadow, a light top edge and a faint shade at the bottom. */
function puffy(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.save();
  ctx.shadowColor = "rgba(10,42,102,0.26)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  const shade = ctx.createLinearGradient(0, y, 0, y + h);
  shade.addColorStop(0.6, "rgba(10,42,102,0)");
  shade.addColorStop(1, "rgba(10,42,102,0.06)");
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function tag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, tone: string) {
  ctx.font = `800 18px ${URBAN}`;
  const label = text.toUpperCase();
  const w = measureSpaced(ctx, label, 2) + 28;
  ctx.fillStyle = mix(tone, 0.22);
  ctx.beginPath();
  ctx.roundRect(x, y, w, 36, 18);
  ctx.fill();
  ctx.fillStyle = darken(tone);
  spaced(ctx, label, x + 14, y + 25, 2);
}

/** A rounded pill with its text; returns its right edge. */
function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, fill: string, ink: string): number {
  ctx.font = `800 26px ${URBAN}`;
  const w = ctx.measureText(text).width + 48;
  ctx.save();
  ctx.shadowColor = "rgba(10,42,102,0.2)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 60, 30);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = ink;
  ctx.fillText(text, x + 24, y + 40);
  return x + w;
}

/** Polly's page mark: a rounded square with three lines. */
function mark(ctx: CanvasRenderingContext2D, x: number, y: number, fill: string, lines: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, 46, 54, 10);
  ctx.fill();
  ctx.fillStyle = lines;
  for (const [dy, w] of [[16, 26], [26, 26], [36, 16]] as const) {
    ctx.beginPath();
    ctx.roundRect(x + 10, y + dy, w, 5, 2.5);
    ctx.fill();
  }
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number) {
  let at = x;
  for (const ch of text) {
    ctx.fillText(ch, at, y);
    at += ctx.measureText(ch).width + gap;
  }
}

function measureSpaced(ctx: CanvasRenderingContext2D, text: string, gap: number): number {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + gap;
  return w - gap;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > max) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  wrapLines(ctx, text, max).forEach((l, i) => ctx.fillText(l, x, y + i * lh));
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** The colour faded toward white: `amount` of the colour. */
function mix(hex: string, amount: number): string {
  const [r, g, b] = rgb(hex);
  const m = (c: number) => Math.round(255 - (255 - c) * amount);
  return `rgb(${m(r)} ${m(g)} ${m(b)})`;
}

function darken(hex: string): string {
  const [r, g, b] = rgb(hex);
  return `rgb(${Math.round(r * 0.62)} ${Math.round(g * 0.62)} ${Math.round(b * 0.62)})`;
}
