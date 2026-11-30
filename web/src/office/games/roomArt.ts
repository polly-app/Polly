// The Game Room's fixed pictures that are not a game's state: the masking unit across the bowling
// lanes' ends (L26-MASK) and the four arcade cabinets' screens and marquees. Painted once.
// Content only, no prompts. The arcade games are the room's own: Comet Run, Neon Rally, Paddle
// Duel and Sky Bricks, each shown mid-game as a still.

import { BOWLING } from "../interior/furniture";
import { clear, font, text } from "./screenCanvas";

const INK = "#f5f3ff";
const CYAN = "#5fe3ff";
const PURPLE = "#8b7dff";
const PINK = "#ff5fa8";
const LIME = "#b6f36a";
const YELLOW = "#ffd25f";

/** A pin's outline, standing on (x, y) bottom-centre, `h` tall. */
function pin(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, colour: string): void {
  const w = h * 0.32;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-w * 0.28, 0);
  ctx.bezierCurveTo(-w * 0.75, -h * 0.25, -w * 0.62, -h * 0.5, -w * 0.2, -h * 0.66);
  ctx.bezierCurveTo(-w * 0.12, -h * 0.72, -w * 0.38, -h * 0.9, 0, -h);
  ctx.bezierCurveTo(w * 0.38, -h * 0.9, w * 0.12, -h * 0.72, w * 0.2, -h * 0.66);
  ctx.bezierCurveTo(w * 0.62, -h * 0.5, w * 0.75, -h * 0.25, w * 0.28, 0);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.restore();
}

/** The masking unit: a lane number over each lane, pins and light lines between, on deep violet. */
export function paintMask(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "#120f2b");
  g.addColorStop(0.5, "#24185a");
  g.addColorStop(1, "#120f2b");
  clear(ctx, w, h, "#120f2b");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Light lines sweeping across.
  ctx.lineWidth = h * 0.025;
  for (const [y, c] of [[0.2, CYAN], [0.82, PURPLE]] as const) {
    ctx.strokeStyle = c;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, h * y);
    ctx.bezierCurveTo(w * 0.3, h * (y - 0.12), w * 0.7, h * (y + 0.12), w, h * y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Each lane's number, centred over its lane (the picture spans the pair's width less 8 cm a side).
  const span = BOWLING.width - 0.16;
  BOWLING.lanes.forEach((dx, i) => {
    const x = w * (0.5 + dx / span);
    text(ctx, String(i + 1), x, h * 0.72, w * 0.2, { font: font(800, h * 0.62), colour: INK, align: "center" });
    for (const k of [-1, 1]) pin(ctx, x + k * h * 0.62, h * 0.86, h * 0.55, k < 0 ? CYAN : PINK);
  });
  text(ctx, "POLLY LANES", w / 2, h * 0.62, w * 0.3, { font: font(800, h * 0.22), colour: INK, align: "center" });
}

/** The arcade games, in cabinet order. */
export const ARCADE_GAMES = ["Comet Run", "Neon Rally", "Paddle Duel", "Sky Bricks"] as const;
const TINTS = [CYAN, PINK, LIME, YELLOW] as const;

/** A cabinet's marquee: the game's name lit on black, its colour underneath. */
export function paintMarquee(ctx: CanvasRenderingContext2D, w: number, h: number, i: number): void {
  clear(ctx, w, h, "#0d0b16");
  const c = TINTS[i % TINTS.length];
  ctx.fillStyle = c;
  ctx.fillRect(0, h * 0.86, w, h * 0.14);
  ctx.fillRect(0, 0, w, h * 0.06);
  ctx.shadowColor = c;
  ctx.shadowBlur = h * 0.18;
  const name = ARCADE_GAMES[i % ARCADE_GAMES.length].toUpperCase();
  // As big as fits: the longest names come down a little.
  let size = h * 0.46;
  ctx.font = font(900, size);
  while (size > h * 0.2 && ctx.measureText(name).width > w * 0.9) ctx.font = font(900, (size *= 0.94));
  text(ctx, name, w / 2, h * 0.62, w * 0.92, { font: font(900, size), colour: INK, align: "center" });
  ctx.shadowBlur = 0;
}

/** A small seeded random, so every cabinet paints the same picture each time. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A cabinet's screen: its game, mid-play, with the score along the top. */
export function paintArcade(ctx: CanvasRenderingContext2D, w: number, h: number, i: number): void {
  const r = rng(101 + i * 7);
  clear(ctx, w, h, "#05040b");
  const px = w / 64;
  const block = (x: number, y: number, bw: number, bh: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x * px), Math.round(y * px), Math.ceil(bw * px), Math.ceil(bh * px));
  };
  const rows = Math.floor(h / px);
  const game = i % 4;
  if (game === 0) {
    // Comet Run: a ship weaving through tumbling rocks among the stars.
    for (let k = 0; k < 70; k++) block(r() * 64, r() * rows, 0.5, 0.5, r() > 0.7 ? CYAN : "#8a86a8");
    for (let k = 0; k < 9; k++) {
      const [x, y, s] = [r() * 56 + 2, r() * (rows - 24) + 8, 3 + r() * 4];
      block(x, y, s, s, "#7c6f63");
      block(x + 1, y + 1, s - 2, s - 2, "#a8998a");
    }
    const sx = 30;
    const sy = rows - 12;
    block(sx, sy, 4, 6, INK);
    block(sx - 2, sy + 3, 8, 3, CYAN);
    block(sx + 1, sy + 6, 2, 2, YELLOW);
    for (let k = 0; k < 4; k++) block(sx + 1.5, sy - 4 - k * 5, 1, 2, PINK);
  } else if (game === 1) {
    // Neon Rally: a road running to the horizon, the stripes and a car.
    const horizon = rows * 0.35;
    for (let y = horizon; y < rows; y += 1) {
      const t = (y - horizon) / (rows - horizon);
      const half = 4 + t * 30;
      block(32 - half - 2, y, 2, 1, Math.floor(y / 3) % 2 ? PINK : INK);
      block(32 - half, y, half * 2, 1, "#1b1730");
      block(32 + half, y, 2, 1, Math.floor(y / 3) % 2 ? PINK : INK);
      if (Math.floor(y / (2 + t * 6)) % 2) block(31.5, y, 1, 1, YELLOW);
    }
    block(0, 0, 64, horizon, "#2a1a52");
    ctx.fillStyle = PINK;
    ctx.beginPath();
    ctx.arc(32 * px, horizon * px, 10 * px, Math.PI, 0);
    ctx.fill();
    block(26, rows - 11, 12, 5, CYAN);
    block(28, rows - 14, 8, 3, "#9af0ff");
    block(26, rows - 6, 3, 2, "#111");
    block(35, rows - 6, 3, 2, "#111");
  } else if (game === 2) {
    // Paddle Duel: two paddles, the ball, the dashed net.
    for (let y = 8; y < rows - 2; y += 4) block(31.5, y, 1, 2, "#5a5578");
    block(3, rows * 0.4, 2, 10, LIME);
    block(59, rows * 0.55, 2, 10, INK);
    block(40, rows * 0.5, 2, 2, INK);
  } else {
    // Sky Bricks: rows of bricks, a paddle, the ball on its way up.
    const colours = [PINK, YELLOW, LIME, CYAN, PURPLE];
    colours.forEach((c, row) => {
      for (let k = 0; k < 8; k++) if (r() > 0.18 || row > 2) block(2 + k * 7.6, 9 + row * 3.4, 7, 2.6, c);
    });
    block(26, rows - 6, 12, 2, INK);
    block(36, rows * 0.62, 2, 2, INK);
  }
  // The score line.
  text(ctx, `SCORE ${String(Math.floor(r() * 90000) + 10000)}`, w * 0.05, px * 5.5, w * 0.6, { font: font(800, px * 4), colour: INK });
  text(ctx, "HI 99950", w * 0.95, px * 5.5, w * 0.35, { font: font(800, px * 4), colour: TINTS[game], align: "right" });
}

/** The neon sign over the walk from the lift: GAME ROOM in lit tubes on dark acrylic, a pin and a controller either side. */
export function paintSign(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  clear(ctx, w, h, "#0c0a14");
  const glow = (c: string, blur: number) => {
    ctx.shadowColor = c;
    ctx.shadowBlur = blur;
  };
  // The lettering: a soft halo, then the tube itself, then its white-hot core.
  const size = h * 0.5;
  const draw = (c: string, lw: number, blur: number) => {
    glow(c, blur);
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.lineJoin = "round";
    ctx.font = font(800, size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeText("GAME ROOM", w / 2, h * 0.53);
  };
  draw(PURPLE, h * 0.05, h * 0.25);
  draw("#c9b8ff", h * 0.022, h * 0.08);
  draw("#ffffff", h * 0.007, 0);
  // A pin on the left, a game pad on the right, in cyan tube.
  glow(CYAN, h * 0.18);
  ctx.strokeStyle = CYAN;
  ctx.lineWidth = h * 0.03;
  const px = w * 0.07;
  ctx.beginPath();
  ctx.ellipse(px, h * 0.34, h * 0.07, h * 0.08, 0, 0, Math.PI * 2);
  ctx.moveTo(px - h * 0.05, h * 0.42);
  ctx.bezierCurveTo(px - h * 0.16, h * 0.6, px - h * 0.12, h * 0.8, px - h * 0.07, h * 0.82);
  ctx.lineTo(px + h * 0.07, h * 0.82);
  ctx.bezierCurveTo(px + h * 0.12, h * 0.8, px + h * 0.16, h * 0.6, px + h * 0.05, h * 0.42);
  ctx.stroke();
  const gx = w * 0.93;
  ctx.strokeStyle = PINK;
  glow(PINK, h * 0.18);
  ctx.beginPath();
  ctx.ellipse(gx, h * 0.55, h * 0.13, h * 0.09, 0, 0, Math.PI * 2);
  ctx.moveTo(gx - h * 0.09, h * 0.55);
  ctx.lineTo(gx - h * 0.04, h * 0.55);
  ctx.moveTo(gx - h * 0.065, h * 0.525);
  ctx.lineTo(gx - h * 0.065, h * 0.575);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

/** A lit neon word on a dark backer (the darts bay's DARTS): halo, tube and white-hot core. */
export function paintNeonWord(ctx: CanvasRenderingContext2D, w: number, h: number, word: string, tube: string = PURPLE): void {
  clear(ctx, w, h, "#0c0a14");
  const size = h * 0.62;
  const draw = (c: string, lw: number, blur: number) => {
    ctx.shadowColor = c;
    ctx.shadowBlur = blur;
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.lineJoin = "round";
    ctx.font = font(800, size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeText(word, w / 2, h * 0.54);
  };
  draw(tube, h * 0.06, h * 0.3);
  draw("#c9b8ff", h * 0.026, h * 0.1);
  draw("#ffffff", h * 0.008, 0);
  ctx.shadowBlur = 0;
}

/**
 * A framed poster of one of the arcade games (the retro corner's wall, the pinball backboxes): a
 * black frame, a white mat, the game's own picture and its name under it.
 */
export function paintPoster(ctx: CanvasRenderingContext2D, w: number, h: number, i: number): void {
  clear(ctx, w, h, "#121116");
  const frame = Math.round(Math.min(w, h) * 0.035);
  const mat = Math.round(Math.min(w, h) * 0.05);
  ctx.fillStyle = "#f3f1ec";
  ctx.fillRect(frame, frame, w - 2 * frame, h - 2 * frame);
  const x0 = frame + mat;
  const y0 = frame + mat;
  const iw = w - 2 * (frame + mat);
  const ih = h - 2 * (frame + mat);
  const titleH = Math.round(ih * 0.2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, iw, ih - titleH);
  ctx.clip();
  ctx.translate(x0, y0);
  paintArcade(ctx, iw, ih - titleH, i);
  ctx.restore();
  ctx.fillStyle = "#0c0a14";
  ctx.fillRect(x0, y0 + ih - titleH, iw, titleH);
  ctx.fillStyle = "#ffffff";
  ctx.font = font(800, titleH * 0.42);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ARCADE_GAMES[((i % ARCADE_GAMES.length) + ARCADE_GAMES.length) % ARCADE_GAMES.length].toUpperCase(), x0 + iw / 2, y0 + ih - titleH / 2);
}
