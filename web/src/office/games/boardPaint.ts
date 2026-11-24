// The game board by the lift (`L26-G1`, spec game-room-play requirement 1.7): what is on now and
// today's bests. Content only.

import type { GameBoard } from "../../shared/net";
import { clear, font, SCREEN, text } from "./screenCanvas";

const BEST_ROWS: { key: keyof GameBoard["bests"]; label: string; unit: (n: number) => string }[] = [
  { key: "chessWins", label: "Chess, most wins", unit: (n) => (n === 1 ? "1 win" : `${n} wins`) },
  { key: "bowlingHigh", label: "Bowling, high game", unit: (n) => String(n) },
  { key: "dartsCheckout", label: "Darts, best checkout", unit: (n) => String(n) },
  { key: "drawTop", label: "Draw & guess, top score", unit: (n) => `${n} points` },
];

/** The game board by the lift: what is on now and today's bests. Content only. */
export function paintBoard(ctx: CanvasRenderingContext2D, w: number, h: number, b: GameBoard | null): void {
  clear(ctx, w, h);
  const pad = w * 0.05;
  text(ctx, "Game Room", pad, h * 0.16, w * 0.55, { font: font(700, h * 0.1), colour: SCREEN.ink });
  const when = b ? new Date(`${b.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) : "";
  text(ctx, when, w - pad, h * 0.16, w * 0.38, { font: font(500, h * 0.05), colour: SCREEN.muted, align: "right" });
  ctx.fillStyle = SCREEN.line;
  ctx.fillRect(pad, h * 0.22, w - 2 * pad, 2);

  const colW = (w - 3 * pad) / 2;
  const top = h * 0.32;
  text(ctx, "Playing now", pad, top, colW, { font: font(600, h * 0.05), colour: SCREEN.accent });
  const now = b?.now ?? [];
  if (!now.length) text(ctx, "Nothing on right now", pad, top + h * 0.12, colW, { font: font(500, h * 0.062), colour: SCREEN.muted });
  now.slice(0, 5).forEach((n, i) => text(ctx, n.line, pad, top + h * 0.12 + i * h * 0.11, colW, { font: font(600, h * 0.062), colour: SCREEN.ink }));

  const x2 = pad * 2 + colW;
  text(ctx, "Today's bests", x2, top, colW, { font: font(600, h * 0.05), colour: SCREEN.accent });
  BEST_ROWS.forEach((r, i) => {
    const y = top + h * 0.1 + i * h * 0.148;
    const best = b?.bests[r.key] ?? null;
    text(ctx, r.label, x2, y, colW, { font: font(500, h * 0.044), colour: SCREEN.muted });
    text(ctx, best ? `${best.name}  ·  ${r.unit(best.n)}` : "No one yet", x2, y + h * 0.062, colW, { font: font(600, h * 0.056), colour: best ? SCREEN.ink : SCREEN.faint });
  });
}

