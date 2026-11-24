// Draw & guess, the pure parts the panel and the corner's screen share (spec game-room-play, C1):
// painting strokes from the shared `Stroke` format into a square, cutting a live stroke into the
// pieces the room takes, the leaderboard's order, and the round's time in words. No DOM here.

import type { Seat, StationView, Stroke } from "../../../shared/net";
import type { View as DrawView } from "../../../shared/net/games/draw/rules";
import { CHOOSE_MS, DRAW_MS } from "../../../shared/net/games/draw/rules";
import { DRAW_COLOURS, DRAW_PAPER, DRAW_WIDTHS, ERASER_WIDTH } from "../../../shared/net/games/draw/palette";

/** The drawing's own space: 0..1000 both ways. */
export const DRAW_SPACE = 1000;

/** One stroke into the square at (x, y) of `size` pixels. */
export function paintStroke(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, s: Stroke): void {
  const k = size / DRAW_SPACE;
  const colour = s.c < 0 ? DRAW_PAPER : (DRAW_COLOURS[s.c] ?? DRAW_COLOURS[0]);
  const width = (s.c < 0 ? ERASER_WIDTH : DRAW_WIDTHS[s.w]) * k;
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (s.p.length < 2) return;
  if (s.p.length === 2) {
    ctx.beginPath();
    ctx.arc(x + s.p[0] * k, y + s.p[1] * k, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + s.p[0] * k, y + s.p[1] * k);
  for (let i = 2; i + 1 < s.p.length; i += 2) ctx.lineTo(x + s.p[i] * k, y + s.p[i + 1] * k);
  ctx.stroke();
}

/** White paper and every stroke on it, clipped to the square. */
export function paintStrokes(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, strokes: readonly Stroke[]): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.fillStyle = DRAW_PAPER;
  ctx.fillRect(x, y, size, size);
  for (const s of strokes) paintStroke(ctx, x, y, size, s);
  ctx.restore();
}

/** Numbers (x and y) per piece sent: about 6 characters each keeps a message near 1 KB. */
export const PIECE_MAX = 160;

/** A stroke being drawn: its points, how many are sent, and whether a first piece went out. */
export type LiveStroke = { c: number; w: 0 | 1; p: number[]; sent: number; started: boolean };

/**
 * The pieces of a live stroke not sent yet. A piece after the first starts at the last point
 * already sent (so the line joins up) and carries `j: 1`, so undo takes the whole stroke back.
 * Updates `sent` and `started`.
 */
export function cutPieces(l: LiveStroke): Stroke[] {
  if (l.p.length <= l.sent) return [];
  const out: Stroke[] = [];
  const pts = l.p.slice(l.started ? Math.max(0, l.sent - 2) : 0);
  for (let i = 0; i < pts.length; i += PIECE_MAX - 2) {
    const p = pts.slice(i, i + PIECE_MAX);
    if (i > 0 && p.length <= 2) break;
    out.push(l.started || i > 0 ? { c: l.c, w: l.w, p, j: 1 } : { c: l.c, w: l.w, p });
  }
  l.started = true;
  l.sent = l.p.length;
  return out;
}

export type BoardRow = { id: string; name: string; points: number; rank: number; got: boolean; drawer: boolean };

/** People's names from the station's seats. */
export function namesOf(seats: readonly Seat[]): Map<string, string> {
  return new Map(seats.filter((s): s is Extract<Seat, { kind: "person" }> => s.kind === "person").map((s) => [s.id, s.name]));
}

/** The leaderboard: most points first, ties by name and sharing a rank (1, 1, 3). */
export function leaderboard(game: Pick<DrawView, "players" | "scores" | "got" | "drawer">, names: Map<string, string>): BoardRow[] {
  const got = new Set(game.got);
  const rows = game.players.map((id) => ({ id, name: names.get(id) ?? "Someone", points: game.scores[id] ?? 0, rank: 0, got: got.has(id), drawer: id === game.drawer }));
  rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].points === r.points ? rows[i - 1].rank : i + 1));
  return rows;
}

/** The draw game in a station's view, or null. */
export const drawGame = (v: StationView | null): DrawView | null => (v?.game && "blanks" in (v.game as object) ? (v.game as DrawView) : null);

/** Seconds left and the share of the phase gone (0..1), from the room's deadline. */
export function timeLeft(game: Pick<DrawView, "phase" | "deadline">, now: number): { secs: number; gone: number } {
  const total = game.phase === "choosing" ? CHOOSE_MS : game.phase === "drawing" ? DRAW_MS : 0;
  const left = Math.max(0, game.deadline - now);
  return { secs: Math.ceil(left / 1000), gone: total ? Math.min(1, Math.max(0, 1 - left / total)) : 1 };
}

/** "Sam is drawing", "You are drawing", "Sam is picking a word". */
export function drawerLine(game: Pick<DrawView, "phase" | "drawer">, names: Map<string, string>, me: string): string {
  const who = game.drawer === me ? "You" : (names.get(game.drawer) ?? "Someone");
  const verb = game.drawer === me ? "are" : "is";
  if (game.phase === "choosing") return `${who} ${verb} picking a word`;
  if (game.phase === "drawing") return `${who} ${verb} drawing`;
  return "";
}
