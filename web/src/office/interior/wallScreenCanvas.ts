// Drawing and subscribing for the Wall_Screen, apart from React and Three.js so Node can test it
// with fakes. `drawScreen` is a pure function of a 2D context and a `ScreenView`; `bindScreen`
// draws once, redraws on each roster change (never per frame) and returns the unsubscribe.

import type { OfficeDepartment, RosterSource } from "./roster";
import { screenRows, type ScreenView } from "./screenRows";

export const SCREEN_WIDTH = 2048;
export const SCREEN_HEIGHT = 1024;

const HEADER = 96;
const ROW = 72;
const ROWS_PER_COLUMN = 12;
const PAD = 48;
const COLUMN = SCREEN_WIDTH / 2;

/** CSS colour strings, from `Color.getStyle()` of the palette roles. */
export type ScreenColours = { background: string; text: string; busy: string; idle: string };

/** The few 2D context members the screen uses. A real `CanvasRenderingContext2D` satisfies it. */
export type Ctx2D = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  fill(): void;
};

/** The canvas members the screen uses. */
export type ScreenCanvas = { width: number; height: number; getContext(kind: "2d"): Ctx2D | null };

const DEPARTMENT_LABEL: Record<OfficeDepartment, string> = {
  support: "Support",
  inbox: "Inbox",
  marketing: "Marketing",
  research: "Research",
  design: "Design",
};

/** Draws the whole screen: header, up to two columns of rows, then the "+N more" line or "No agents". */
export function drawScreen(ctx: Ctx2D, view: ScreenView, colours: ScreenColours): void {
  ctx.fillStyle = colours.background;
  ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  ctx.fillStyle = colours.text;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "bold 52px sans-serif";
  ctx.fillText("Agents", PAD, HEADER / 2);

  if (view.empty) {
    ctx.textAlign = "center";
    ctx.font = "bold 72px sans-serif";
    ctx.fillText("No agents", SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);
    return;
  }

  view.rows.forEach((row, i) => {
    const col = Math.floor(i / ROWS_PER_COLUMN);
    const x = col * COLUMN;
    const y = HEADER + (i % ROWS_PER_COLUMN) * ROW + ROW / 2;
    ctx.fillStyle = row.status === "busy" ? colours.busy : colours.idle;
    ctx.beginPath();
    ctx.arc(x + PAD + 12, y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colours.text;
    ctx.textAlign = "left";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(row.name, x + PAD + 52, y);
    ctx.font = "30px sans-serif";
    ctx.fillText(DEPARTMENT_LABEL[row.department], x + PAD + 360, y);
    ctx.textAlign = "right";
    ctx.fillStyle = row.status === "busy" ? colours.busy : colours.idle;
    ctx.fillText(row.statusText, x + COLUMN - PAD, y);
  });

  if (view.more > 0) {
    ctx.fillStyle = colours.text;
    ctx.textAlign = "left";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(`+${view.more} more`, PAD, HEADER + ROWS_PER_COLUMN * ROW + (SCREEN_HEIGHT - HEADER - ROWS_PER_COLUMN * ROW) / 2);
  }
}

export type ScreenBinding = {
  canvas: ScreenCanvas;
  source: RosterSource;
  colours: ScreenColours;
  /** Called after every draw that reached the canvas, so the caller can flag its texture. */
  onDraw?: () => void;
};

/**
 * Draws the roster once and again on every roster change. A null 2D context leaves the canvas
 * blank and throws nothing. Returns the function that unsubscribes.
 */
export function bindScreen({ canvas, source, colours, onDraw }: ScreenBinding): () => void {
  const redraw = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawScreen(ctx, screenRows(source.get()), colours);
    onDraw?.();
  };
  redraw();
  return source.subscribe(redraw);
}
