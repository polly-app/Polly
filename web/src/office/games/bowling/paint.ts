// The bowling score screen over the foul line (`L26-BOWL`, spec game-room-play C2): the standard
// sheet for 2 to 6 bowlers, one row each (name, a box per frame with its marks and the running
// total, then the score), the bowler up and the frame in play tinted. With no game: the lane's
// name and what it plays. Content only.

import type { BowlingView, StationView } from "../../../shared/net";
import { sheet } from "../../../shared/net/games/bowling/score";
import { clear, font, paintIdle, roundRect, SCREEN, text } from "../screenCanvas";
import type { Painter } from "../types";

export const paintBowling: Painter = (ctx, w, h, view) => {
  const g = view?.game as BowlingView | null | undefined;
  if (!view || !g || (view.phase !== "playing" && view.phase !== "over")) {
    const waiting = view?.phase === "lobby" ? `${view.seats.length} in the lobby` : "Ten pins, five or ten frames";
    return paintIdle(ctx, w, h, "Bowling", waiting);
  }
  paintSheet(ctx, w, h, view, g);
};

function paintSheet(ctx: CanvasRenderingContext2D, w: number, h: number, view: StationView, g: BowlingView): void {
  clear(ctx, w, h);
  const pad = w * 0.03;
  const over = view.phase === "over" || g.done;
  const n = Math.max(1, g.rolls.length);
  const scores = g.rolls.map((r) => sheet(r, g.frames));
  const best = Math.max(...scores.map((s) => s.total));

  // Header: the frame in play, or the result.
  const headY = h * 0.11;
  const title = over ? "Final" : `Frame ${g.frame + 1} of ${g.frames}`;
  text(ctx, title, pad, headY, w * 0.5, { font: font(700, h * 0.065), colour: SCREEN.ink });
  const up = view.seats[g.turn]?.name ?? "";
  const right = over ? (scores.length ? `${view.seats[scores.findIndex((s) => s.total === best)]?.name ?? ""} wins with ${best}` : "") : `${up}, ball ${g.ball}`;
  text(ctx, right, w - pad, headY, w * 0.45, { font: font(600, h * 0.05), colour: over ? SCREEN.accent : SCREEN.muted, align: "right" });

  // The grid.
  const top = h * 0.17;
  const nameW = w * 0.17;
  const totalW = w * 0.09;
  const gridX = pad + nameW;
  const gridW = w - 2 * pad - nameW - totalW;
  const lastShare = 1.45;
  const cell = gridW / (g.frames - 1 + lastShare);
  const cellX = (f: number) => gridX + f * cell;
  const cellW = (f: number) => (f === g.frames - 1 ? cell * lastShare : cell);
  const labelH = h * 0.065;
  const rowH = Math.min(h * 0.2, (h - top - labelH - pad) / n);

  // Frame numbers, the one in play tinted.
  for (let f = 0; f < g.frames; f++) {
    const cur = !over && f === g.frame;
    text(ctx, String(f + 1), cellX(f) + cellW(f) / 2, top + labelH * 0.7, cellW(f), { font: font(cur ? 700 : 500, labelH * 0.62), colour: cur ? SCREEN.accent : SCREEN.faint, align: "center" });
  }
  text(ctx, "Total", w - pad - totalW / 2, top + labelH * 0.7, totalW, { font: font(500, labelH * 0.62), colour: SCREEN.faint, align: "center" });

  scores.forEach((s, i) => {
    const y = top + labelH + i * rowH;
    const upNow = !over && i === g.turn;
    const won = over && s.total === best;
    roundRect(ctx, pad, y + 3, w - 2 * pad, rowH - 6, 10);
    ctx.fillStyle = upNow || won ? SCREEN.accentSoft : SCREEN.panel;
    ctx.fill();
    text(ctx, view.seats[i]?.name ?? `Player ${i + 1}`, pad + w * 0.012, y + rowH * 0.6, nameW - w * 0.02, { font: font(upNow ? 700 : 600, Math.min(rowH * 0.32, h * 0.055)), colour: SCREEN.ink });
    for (let f = 0; f < g.frames; f++) {
      const x = cellX(f);
      const cw = cellW(f);
      ctx.fillStyle = SCREEN.line;
      ctx.fillRect(x, y + 6, 2, rowH - 12);
      if (!over && f === g.frame) {
        ctx.fillStyle = "rgba(139,125,255,0.12)";
        ctx.fillRect(x + 2, y + 3, cw - 2, rowH - 6);
      }
      const marks = s.marks[f] ?? [];
      const markPx = Math.min(rowH * 0.3, cell * 0.34);
      const boxes = f === g.frames - 1 ? 3 : 2;
      const box = cw / boxes;
      // A strike sits in the last box of a frame, as on paper; other marks fill from the left.
      const placed: (string | null)[] = Array(boxes).fill(null);
      if (f < g.frames - 1 && marks[0] === "X") placed[boxes - 1] = "X";
      else marks.forEach((m, k) => (placed[k] = m));
      placed.forEach((m, k) => {
        if (!m) return;
        const strong = m === "X" || m === "/";
        text(ctx, m, x + box * (k + 0.5), y + rowH * 0.36, box, { font: font(strong ? 700 : 600, markPx), colour: strong ? SCREEN.accent : SCREEN.ink, align: "center" });
      });
      const t = s.totals[f];
      if (t !== null && t !== undefined) text(ctx, String(t), x + cw / 2, y + rowH * 0.82, cw, { font: font(600, Math.min(rowH * 0.3, cell * 0.3)), colour: SCREEN.muted, align: "center" });
    }
    text(ctx, String(s.total), w - pad - totalW / 2, y + rowH * 0.64, totalW, { font: font(700, Math.min(rowH * 0.4, h * 0.07)), colour: SCREEN.ink, align: "center" });
  });
}
