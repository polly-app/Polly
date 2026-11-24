// The darts score screen beside the board (`L26-DARTS`, spec game-room-play, C2): each player's
// remaining score with the thrower picked out, this turn's three darts (or the last turn's while a
// new one has none yet), "Bust", the winner, and who throws next. Content only.

import type { DartsView, StationView } from "../../../shared/net";
import { clear, font, roundRect, SCREEN, text } from "../screenCanvas";
import type { Painter } from "../types";

export const paintDarts: Painter = (ctx, w, h, view) => paintDartsScore(ctx, w, h, view);

export function paintDartsScore(ctx: CanvasRenderingContext2D, w: number, h: number, view: StationView | null): void {
  clear(ctx, w, h);
  const pad = w * 0.045;
  const g = view?.game as DartsView | null | undefined;
  const names = (view?.seats ?? []).map((s) => s.name);
  if (!view || !g || view.phase === "idle" || view.phase === "lobby") {
    text(ctx, "Darts 301", w / 2, h * 0.47, w * 0.85, { font: font(700, h * 0.15), colour: SCREEN.ink, align: "center" });
    const line = view?.phase === "lobby" ? `${names.length} ready: ${names.join(", ")}` : "From 301 down to exactly 0";
    text(ctx, line, w / 2, h * 0.63, w * 0.85, { font: font(500, h * 0.06), colour: SCREEN.muted, align: "center" });
    return;
  }

  const over = view.phase === "over" || g.winner !== null;
  const head = over ? (g.winner !== null ? `${names[g.winner] ?? "Someone"} wins` : "Game over") : `${names[g.turn] ?? "Someone"} to throw`;
  text(ctx, "Darts 301", pad, h * 0.13, w * 0.4, { font: font(700, h * 0.075), colour: SCREEN.ink });
  text(ctx, head, w - pad, h * 0.13, w * 0.52, { font: font(600, h * 0.065), colour: over ? SCREEN.good : SCREEN.accent, align: "right" });
  ctx.fillStyle = SCREEN.line;
  ctx.fillRect(pad, h * 0.18, w - 2 * pad, 2);

  // Players and what each has left.
  const listW = w * 0.5;
  const rowH = Math.min(h * 0.16, (h * 0.74) / Math.max(1, g.players));
  for (let i = 0; i < g.players; i++) {
    const y = h * 0.22 + i * rowH;
    const now = !over && i === g.turn;
    const won = over && i === g.winner;
    if (now || won) {
      ctx.fillStyle = won ? "rgba(74,222,128,0.16)" : SCREEN.accentSoft;
      roundRect(ctx, pad - 10, y, listW, rowH * 0.88, 14);
      ctx.fill();
    }
    text(ctx, names[i] ?? `Player ${i + 1}`, pad + 8, y + rowH * 0.58, listW * 0.62, { font: font(now || won ? 700 : 500, rowH * 0.36), colour: SCREEN.ink });
    text(ctx, String(g.scores[i] ?? ""), pad + listW - 22, y + rowH * 0.62, listW * 0.36, { font: font(700, rowH * 0.48), colour: SCREEN.ink, align: "right" });
  }

  // This turn's darts, or the last turn's.
  const x0 = pad + listW + pad;
  const colW = w - x0 - pad;
  const showPrev = g.darts.length === 0 && g.prev !== null;
  const darts = showPrev ? g.prev!.darts : g.darts;
  const who = showPrev ? names[g.prev!.seat] : names[g.turn];
  const bust = showPrev ? g.prev!.bust : g.bust && g.darts.length > 0;
  text(ctx, showPrev ? `Last turn, ${who ?? ""}` : "This turn", x0, h * 0.29, colW, { font: font(600, h * 0.05), colour: SCREEN.muted });
  const boxW = (colW - 2 * 12) / 3;
  const boxH = h * 0.24;
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const x = x0 + i * (boxW + 12);
    const y = h * 0.34;
    const dart = darts[i];
    ctx.fillStyle = SCREEN.panel;
    roundRect(ctx, x, y, boxW, boxH, 12);
    ctx.fill();
    if (dart) sum += dart.points;
    text(ctx, dart ? (dart.label === "MISS" ? "Miss" : dart.label) : "–", x + boxW / 2, y + boxH * 0.5, boxW - 12, { font: font(700, boxH * 0.34), colour: dart ? SCREEN.ink : SCREEN.faint, align: "center" });
    if (dart) text(ctx, String(dart.points), x + boxW / 2, y + boxH * 0.84, boxW - 12, { font: font(500, boxH * 0.18), colour: SCREEN.muted, align: "center" });
  }
  const tail = bust ? "Bust" : darts.length ? `${sum} scored` : "";
  if (tail) text(ctx, tail, x0, h * 0.71, colW, { font: font(700, h * 0.075), colour: bust ? SCREEN.warn : SCREEN.ink });
  if (over && g.best !== null && g.winner !== null) text(ctx, `Checkout ${g.best}`, x0, h * 0.85, colW, { font: font(500, h * 0.055), colour: SCREEN.muted });
  else if (!over && g.players > 1) text(ctx, `Then ${names[(g.turn + 1) % g.players] ?? ""}`, x0, h * 0.85, colW, { font: font(500, h * 0.055), colour: SCREEN.muted });
}
