// What the Game Room's screens share (spec game-room-play, part B): the canvas size for a screen,
// the colours and type, and small text helpers. A screen is a dark panel with light type, like the
// floor's other screens; the drawing corner's paper is white inside it. Content only, no prompts.

/** Canvas pixels per metre of screen, and the narrowest and widest canvas. */
export const SCREEN_PX = { perMetre: 1150, min: 1024, max: 2560 } as const;

/** The canvas size for a screen of w by h metres: sharp at reading distance, the big ones widest. */
export function canvasSize(w: number, h: number): { w: number; h: number } {
  const cw = Math.round(Math.min(SCREEN_PX.max, Math.max(SCREEN_PX.min, w * SCREEN_PX.perMetre)));
  return { w: cw, h: Math.round((cw * h) / w) };
}

export const SCREEN = {
  bg: "#15132a",
  panel: "#211e3d",
  line: "rgba(255,255,255,0.10)",
  ink: "#f5f3ff",
  muted: "#a7a2c6",
  faint: "#6f6a93",
  accent: "#8b7dff",
  accentSoft: "rgba(139,125,255,0.22)",
  good: "#4ade80",
  warn: "#fbbf24",
  bad: "#f87171",
  paper: "#ffffff",
} as const;

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", system-ui, sans-serif';

/** A canvas font string in the system face. */
export const font = (weight: number, px: number): string => `${weight} ${Math.round(px)}px ${FONT}`;

/** Fills the background. */
export function clear(ctx: CanvasRenderingContext2D, w: number, h: number, colour: string = SCREEN.bg): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** `text` cut with an ellipsis to fit `max` pixels in the current font. */
export function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= max) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}…`;
}

/** Draws text cut to fit. */
export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, max: number, style: { font: string; colour: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline }): void {
  ctx.font = style.font;
  ctx.fillStyle = style.colour;
  ctx.textAlign = style.align ?? "left";
  ctx.textBaseline = style.baseline ?? "alphabetic";
  ctx.fillText(fit(ctx, s, max), x, y);
}

/** A rounded rectangle path. */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** A quiet title-only picture ("Darts", "Bowling") for a station with nothing on. */
export function paintIdle(ctx: CanvasRenderingContext2D, w: number, h: number, title: string, line: string): void {
  clear(ctx, w, h);
  text(ctx, title, w / 2, h * 0.46, w * 0.8, { font: font(700, h * 0.14), colour: SCREEN.ink, align: "center" });
  text(ctx, line, w / 2, h * 0.62, w * 0.8, { font: font(500, h * 0.06), colour: SCREEN.muted, align: "center" });
}
