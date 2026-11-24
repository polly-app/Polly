// The drawing corner's big screen (L26-DRAW, spec game-room-play, C1): the drawing big on white
// paper, the blanks, where the round is (the letters come at half and three-quarter time), and the
// leaderboard on the side; between rounds the word and the round's points, at the end the top
// three. Painted only when the view or the drawing changes, so time is shown by the round's stage,
// never as a ticking number. Content only, no prompts.

import type { StationView, Stroke } from "../../../shared/net";
import { clear, font, roundRect, SCREEN, text } from "../screenCanvas";
import type { Painter } from "../types";
import { type BoardRow, drawGame, drawerLine, leaderboard, namesOf, paintStrokes } from "./paint";

/** Where the drawing is in its round, from the letters given so far. */
export function stageLine(revealed: number, phase: string): { line: string; share: number } {
  if (phase === "choosing") return { line: "Picking a word, 15 s", share: 0 };
  if (phase !== "drawing") return { line: "", share: 1 };
  if (revealed <= 0) return { line: "A letter comes at half time", share: 0.25 };
  if (revealed === 1) return { line: "Another letter at three-quarter time", share: 0.6 };
  return { line: "Last quarter of the round", share: 0.85 };
}

function board(ctx: CanvasRenderingContext2D, rows: BoardRow[], x: number, y: number, w: number, rowH: number, max: number, showRound: Record<string, number> | null): void {
  rows.slice(0, max).forEach((r, i) => {
    const ry = y + i * rowH;
    if (i % 2 === 0) {
      ctx.fillStyle = SCREEN.panel;
      roundRect(ctx, x, ry, w, rowH - 6, 10);
      ctx.fill();
    }
    const mid = ry + (rowH - 6) / 2 + rowH * 0.13;
    text(ctx, String(r.rank), x + 18, mid, 40, { font: font(700, rowH * 0.38), colour: SCREEN.muted });
    const mark = r.drawer ? "  drawing" : r.got ? "  ✓" : "";
    text(ctx, r.name, x + 62, mid, w * 0.5, { font: font(600, rowH * 0.4), colour: SCREEN.ink });
    if (mark) {
      ctx.font = font(600, rowH * 0.4);
      const nw = Math.min(ctx.measureText(r.name).width, w * 0.5);
      text(ctx, mark.trim(), x + 62 + nw + 12, mid, w * 0.25, { font: font(600, rowH * 0.32), colour: r.got ? SCREEN.good : SCREEN.muted });
    }
    const pts = showRound ? `+${showRound[r.id] ?? 0}` : String(r.points);
    text(ctx, pts, x + w - 18, mid, 120, { font: font(700, rowH * 0.4), colour: showRound ? SCREEN.good : SCREEN.ink, align: "right" });
  });
}

export function paintDrawScreen(ctx: CanvasRenderingContext2D, w: number, h: number, view: StationView | null, strokes: readonly Stroke[]): void {
  clear(ctx, w, h);
  const game = drawGame(view);
  if (!view || view.phase === "idle" || (!game && view.phase !== "lobby")) {
    text(ctx, "Draw & guess", w / 2, h * 0.46, w * 0.8, { font: font(700, h * 0.13), colour: SCREEN.ink, align: "center" });
    text(ctx, "Stand in the corner to play", w / 2, h * 0.6, w * 0.8, { font: font(500, h * 0.055), colour: SCREEN.muted, align: "center" });
    return;
  }
  if (view.phase === "lobby" || !game) {
    const n = view.seats.length;
    text(ctx, "Draw & guess", w / 2, h * 0.42, w * 0.8, { font: font(700, h * 0.13), colour: SCREEN.ink, align: "center" });
    text(ctx, n === 1 ? "1 here, waiting for one more" : `${n} here, ready to start`, w / 2, h * 0.56, w * 0.8, { font: font(500, h * 0.055), colour: SCREEN.muted, align: "center" });
    text(ctx, view.seats.map((s) => s.name).join("  ·  "), w / 2, h * 0.67, w * 0.85, { font: font(600, h * 0.045), colour: SCREEN.ink, align: "center" });
    return;
  }

  const names = namesOf(view.seats);
  const rows = leaderboard(game, names);
  const pad = Math.round(h * 0.055);

  if (game.phase === "over") {
    text(ctx, "Game over", w / 2, h * 0.16, w * 0.8, { font: font(700, h * 0.09), colour: SCREEN.ink, align: "center" });
    const top = rows.slice(0, 3);
    const cw = Math.min(w * 0.26, 340);
    const x0 = w / 2 - (cw * top.length + 24 * (top.length - 1)) / 2;
    top.forEach((r, i) => {
      const x = x0 + i * (cw + 24);
      ctx.fillStyle = i === 0 ? SCREEN.accentSoft : SCREEN.panel;
      roundRect(ctx, x, h * 0.24, cw, h * 0.3, 18);
      ctx.fill();
      text(ctx, i === 0 ? "First" : i === 1 ? "Second" : "Third", x + cw / 2, h * 0.31, cw - 24, { font: font(600, h * 0.04), colour: SCREEN.muted, align: "center" });
      text(ctx, r.name, x + cw / 2, h * 0.41, cw - 24, { font: font(700, h * 0.06), colour: SCREEN.ink, align: "center" });
      text(ctx, `${r.points} points`, x + cw / 2, h * 0.49, cw - 24, { font: font(600, h * 0.042), colour: SCREEN.accent, align: "center" });
    });
    board(ctx, rows.slice(3), w * 0.22, h * 0.6, w * 0.56, h * 0.075, 5, null);
    return;
  }

  // The drawing on the left, the round and the board on the right.
  const size = h - 2 * pad;
  paintStrokes(ctx, pad, pad, size, strokes);
  const x = pad * 2 + size;
  const cw = w - x - pad;
  text(ctx, `Round ${game.round} of ${game.rounds}`, x, pad + h * 0.05, cw, { font: font(600, h * 0.042), colour: SCREEN.muted });
  text(ctx, drawerLine(game, names, ""), x, pad + h * 0.12, cw, { font: font(700, h * 0.058), colour: SCREEN.ink });

  if (game.phase === "reveal") {
    text(ctx, "The word was", x, pad + h * 0.22, cw, { font: font(500, h * 0.04), colour: SCREEN.muted });
    text(ctx, game.word ?? "", x, pad + h * 0.31, cw, { font: font(700, h * 0.08), colour: SCREEN.accent });
    board(ctx, rows, x, pad + h * 0.37, cw, h * 0.075, 6, game.roundPoints ?? {});
    return;
  }

  text(ctx, game.blanks || " ", x, pad + h * 0.25, cw, { font: font(700, h * 0.07), colour: SCREEN.ink });
  const st = stageLine((game.blanks.match(/[^_\s]/g) ?? []).length, game.phase);
  text(ctx, st.line, x, pad + h * 0.31, cw, { font: font(500, h * 0.036), colour: SCREEN.muted });
  ctx.fillStyle = SCREEN.panel;
  roundRect(ctx, x, pad + h * 0.335, cw, 8, 4);
  ctx.fill();
  ctx.fillStyle = SCREEN.accent;
  roundRect(ctx, x, pad + h * 0.335, Math.max(8, cw * st.share), 8, 4);
  ctx.fill();
  board(ctx, rows, x, pad + h * 0.39, cw, h * 0.075, 6, null);
}

/** The registry's painter: `extra` is the drawing so far. */
export const paintDraw: Painter = (ctx, w, h, view, extra) => paintDrawScreen(ctx, w, h, view, Array.isArray(extra) ? (extra as Stroke[]) : []);
