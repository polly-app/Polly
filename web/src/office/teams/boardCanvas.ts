// Drawing the wall task board, apart from React and Three.js so Node can test it with a fake
// context. `drawBoard` is a pure function of a 2D context and a `BoardView`; `bindBoard` draws
// once and again only when the view's key changes (never per frame), and returns the unsubscribe.

import { boardKey, type BoardView } from "./boardRows";
import type { TeamStatus } from "./types";

export const BOARD_WIDTH = 1792;
export const BOARD_HEIGHT = 1008;

const PAD = 44;
const HEADER = 200;
const GAP = 24;
const COLUMN_HEAD = 60;
const CARD_GAP = 14;
const CARD_PAD = 18;
const TITLE_LINE = 38;
const OWNER_LINE = 32;
/** A card's title wraps to at most this many lines. */
const TITLE_LINES = 2;

/** CSS colour strings (from the palette roles and the brand tokens). */
export type BoardColours = {
  background: string;
  panel: string;
  card: string;
  text: string;
  dim: string;
  /** The stripe of a card by column: to do, doing, done; and blocked. */
  todo: string;
  doing: string;
  done: string;
  blocked: string;
  /** The status pill. */
  alert: string;
};

/** The few 2D context members the board uses. A real `CanvasRenderingContext2D` satisfies it. */
export type BoardCtx = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
};

export type BoardCanvas = { width: number; height: number; getContext(kind: "2d"): BoardCtx | null };

const STATUS_TEXT: Record<TeamStatus, string> = { working: "Working", needs_you: "Needs you", stuck: "Stuck", delivered: "Delivered", kept: "Delivered" };

/** Breaks `text` into at most `maxLines` lines no wider than `width`; the last gets "…" when cut. */
export function wrapText(ctx: Pick<BoardCtx, "measureText">, text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (!line || ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    out.push(line);
    line = words[i];
    if (out.length === maxLines - 1) {
      line = words.slice(i).join(" ");
      break;
    }
  }
  if (line) out.push(line);
  const last = out.length - 1;
  if (last >= 0 && ctx.measureText(out[last]).width > width) {
    let cut = out[last];
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
    out[last] = `${cut.trimEnd()}…`;
  }
  return out;
}

/** Draws the whole board: the header (team, goal, progress, status) and the three columns. */
export function drawBoard(ctx: BoardCtx, view: BoardView, c: BoardColours): void {
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  ctx.fillStyle = c.text;
  ctx.font = "bold 64px sans-serif";
  ctx.fillText(wrapText(ctx, view.name, BOARD_WIDTH - PAD * 2 - 420, 1)[0] ?? "", PAD, 62);
  ctx.fillStyle = c.dim;
  ctx.font = "34px sans-serif";
  wrapText(ctx, view.goal, BOARD_WIDTH - PAD * 2, 2).forEach((line, i) => ctx.fillText(line, PAD, 124 + i * 40));

  ctx.textAlign = "right";
  const alert = view.status === "needs_you" || view.status === "stuck";
  ctx.fillStyle = alert ? c.alert : c.text;
  ctx.font = "bold 40px sans-serif";
  ctx.fillText(STATUS_TEXT[view.status], BOARD_WIDTH - PAD, 50);
  ctx.fillStyle = c.dim;
  ctx.font = "32px sans-serif";
  if (view.progress) ctx.fillText(view.progress, BOARD_WIDTH - PAD, 96);

  const columnW = (BOARD_WIDTH - PAD * 2 - GAP * 2) / 3;
  const bottom = BOARD_HEIGHT - PAD;
  view.columns.forEach((column, k) => {
    const x = PAD + k * (columnW + GAP);
    ctx.fillStyle = c.panel;
    ctx.fillRect(x, HEADER, columnW, bottom - HEADER);
    ctx.textAlign = "left";
    ctx.fillStyle = c.text;
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(column.label, x + CARD_PAD, HEADER + COLUMN_HEAD / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = c.dim;
    ctx.fillText(String(column.cards.length), x + columnW - CARD_PAD, HEADER + COLUMN_HEAD / 2);
    ctx.textAlign = "left";

    let y = HEADER + COLUMN_HEAD;
    for (let i = 0; i < column.cards.length; i++) {
      const card = column.cards[i];
      ctx.font = "bold 30px sans-serif";
      const title = wrapText(ctx, card.title, columnW - CARD_PAD * 3, TITLE_LINES);
      const h = CARD_PAD * 2 + title.length * TITLE_LINE + OWNER_LINE;
      // The last card that fits leaves room for the "+N more" line when cards remain.
      const rest = column.cards.length - i;
      if (y + h > bottom - CARD_GAP - (rest > 1 ? OWNER_LINE : 0)) {
        ctx.fillStyle = c.dim;
        ctx.font = "bold 28px sans-serif";
        ctx.fillText(`+${rest} more`, x + CARD_PAD, bottom - CARD_GAP - OWNER_LINE / 2);
        break;
      }
      ctx.fillStyle = c.card;
      ctx.fillRect(x + CARD_GAP, y, columnW - CARD_GAP * 2, h);
      ctx.fillStyle = card.status === "blocked" ? c.blocked : c[column.key];
      ctx.fillRect(x + CARD_GAP, y, 8, h);
      ctx.fillStyle = c.text;
      ctx.font = "bold 30px sans-serif";
      title.forEach((line, n) => ctx.fillText(line, x + CARD_GAP + CARD_PAD, y + CARD_PAD + TITLE_LINE / 2 + n * TITLE_LINE));
      ctx.fillStyle = card.status === "blocked" ? c.blocked : c.dim;
      ctx.font = "26px sans-serif";
      ctx.fillText(card.status === "blocked" ? `${card.owner} · blocked` : card.owner, x + CARD_GAP + CARD_PAD, y + CARD_PAD + title.length * TITLE_LINE + OWNER_LINE / 2);
      y += h + CARD_GAP;
    }
    if (column.cards.length === 0) {
      ctx.fillStyle = c.dim;
      ctx.font = "28px sans-serif";
      ctx.fillText("Nothing", x + CARD_PAD, HEADER + COLUMN_HEAD + 30);
    }
  });
}

export type BoardSource = {
  /** The board to show now, or null when the team is gone. */
  get(): BoardView | null;
  subscribe(listener: () => void): () => void;
};

export type BoardBinding = {
  canvas: BoardCanvas;
  source: BoardSource;
  colours: BoardColours;
  /** Called after every draw that reached the canvas, so the caller can flag its texture. */
  onDraw?: () => void;
};

/**
 * Draws the board once and again whenever its view changes (compared by `boardKey`, so a change
 * elsewhere in the store draws nothing). A null 2D context leaves the canvas blank and throws
 * nothing. Returns the function that unsubscribes.
 */
export function bindBoard({ canvas, source, colours, onDraw }: BoardBinding): () => void {
  let drawn: string | null = null;
  const redraw = () => {
    const view = source.get();
    if (!view) return;
    const key = boardKey(view);
    if (key === drawn) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawn = key;
    drawBoard(ctx, view, colours);
    onDraw?.();
  };
  redraw();
  return source.subscribe(redraw);
}
