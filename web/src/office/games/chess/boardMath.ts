// Chess on the Game Room's tables (spec game-room-play, C1): the pure part. Squares to points on a
// table's board and back, the pieces a FEN places, the legal moves from the move list, the move
// list's rows, the end in words, and the built-in pick used when no backend answers for an agent.
//
// The board frame: the board's centre on the table top, `yaw` the direction from white's side to
// black's (0 faces +z, as for the furniture). Files run a to h along white's right, ranks 1 to 8
// along that direction. HQ-local metres.

import { Chess } from "chess.js";
import type { ChessView } from "../../../shared/net";

export type BoardFrame = { x: number; y: number; z: number; yaw: number; square: number };
export type Colour = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type Placed = { square: string; type: PieceType; colour: Colour };

export const FILES = "abcdefgh";

/** White's forward (toward black) and right hand, as unit (x, z). Facing +z, the right hand is -x. */
export function axes(yaw: number): { fwd: [number, number]; right: [number, number] } {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { fwd: [fx, fz], right: [-fz, fx] };
}

/** File and rank indexes (0..7) of a square name ("e4"). */
export function squareIndex(sq: string): [number, number] {
  return [FILES.indexOf(sq[0]), Number(sq[1]) - 1];
}

export const squareName = (file: number, rank: number): string => `${FILES[file]}${rank + 1}`;

/** The centre of a square, HQ-local (x, z). */
export function squarePoint(b: BoardFrame, sq: string): [number, number] {
  const [f, r] = squareIndex(sq);
  const { fwd, right } = axes(b.yaw);
  const u = (f - 3.5) * b.square;
  const v = (r - 3.5) * b.square;
  return [b.x + right[0] * u + fwd[0] * v, b.z + right[1] * u + fwd[1] * v];
}

/** The square under HQ-local (x, z) on the board, or null off it. */
export function pointSquare(b: BoardFrame, x: number, z: number): string | null {
  const { fwd, right } = axes(b.yaw);
  const dx = x - b.x;
  const dz = z - b.z;
  const f = Math.floor((dx * right[0] + dz * right[1]) / b.square + 4);
  const r = Math.floor((dx * fwd[0] + dz * fwd[1]) / b.square + 4);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return squareName(f, r);
}

/** The pieces a FEN's placement puts on the board. */
export function placements(fen: string): Placed[] {
  const out: Placed[] = [];
  const rows = fen.split(" ")[0].split("/");
  rows.forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    for (const c of row) {
      if (/\d/.test(c)) file += Number(c);
      else {
        out.push({ square: squareName(file, rank), type: c.toLowerCase() as PieceType, colour: c === c.toUpperCase() ? "w" : "b" });
        file += 1;
      }
    }
  });
  return out;
}

/** What each side has lost, from the full set and what stands now, ordered for the captured rows. */
export function captured(fen: string): Record<Colour, PieceType[]> {
  const full: Record<PieceType, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };
  const order: PieceType[] = ["q", "r", "b", "n", "p"];
  const out: Record<Colour, PieceType[]> = { w: [], b: [] };
  const on = placements(fen);
  for (const c of ["w", "b"] as Colour[]) {
    for (const t of order) {
      const n = on.filter((p) => p.colour === c && p.type === t).length;
      // A promoted pawn can leave more than the set had; nothing is lost then.
      for (let i = n; i < full[t]; i++) out[c].push(t);
    }
  }
  return out;
}

const cache = new Map<string, Chess>();
/** chess.js for a move list (replayed from the start, so repetition and the fifty-move count hold). */
export function gameOf(uci: readonly string[]): Chess {
  const key = uci.join(" ");
  let g = cache.get(key);
  if (!g) {
    g = new Chess();
    for (const m of uci) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    if (cache.size > 8) cache.clear();
    cache.set(key, g);
  }
  return g;
}

/** Legal moves now, in UCI and SAN, aligned. */
export function legalMoves(uci: readonly string[]): { uci: string[]; san: string[] } {
  const ms = gameOf(uci).moves({ verbose: true });
  return { uci: ms.map((m) => m.lan), san: ms.map((m) => m.san) };
}

/** Where the piece on `from` may go, with whether the move promotes. */
export function targetsFrom(uci: readonly string[], from: string): { to: string; promotes: boolean }[] {
  const ms = gameOf(uci).moves({ square: from as never, verbose: true });
  const seen = new Map<string, boolean>();
  for (const m of ms) seen.set(m.to, seen.get(m.to) || !!m.promotion);
  return [...seen].map(([to, promotes]) => ({ to, promotes }));
}

/** The move list in rows: number, white's move, black's move; fallback moves marked. */
export function moveRows(san: readonly string[], fallback: readonly number[]): { n: number; w: string; b: string | null; wRandom: boolean; bRandom: boolean }[] {
  const out: { n: number; w: string; b: string | null; wRandom: boolean; bRandom: boolean }[] = [];
  for (let i = 0; i < san.length; i += 2) {
    out.push({ n: i / 2 + 1, w: san[i], b: san[i + 1] ?? null, wRandom: fallback.includes(i), bRandom: i + 1 < san.length && fallback.includes(i + 1) });
  }
  return out;
}

/** The end in words: "Checkmate. Sam wins", "Stalemate. A draw". */
export function endWords(v: Pick<ChessView, "result">, names: [string, string]): string | null {
  const r = v.result;
  if (!r) return null;
  const winner = r.winner === "w" ? names[0] : r.winner === "b" ? names[1] : null;
  const wins = winner ? `${winner} ${winner === "You" ? "win" : "wins"}` : "A draw";
  const why: Record<typeof r.why, string> = {
    mate: "Checkmate",
    stalemate: "Stalemate",
    repetition: "Draw by repetition",
    fifty: "Draw by the fifty-move rule",
    material: "Not enough to mate",
    resign: winner ? `${winner === names[0] ? names[1] : names[0]} resigned` : "Resigned",
    time: winner ? "Out of time" : "Out of time, not enough to mate",
    agreed: "Draw agreed",
    left: winner ? `${winner === names[0] ? names[1] : names[0]} left` : "The game was left",
  };
  return `${why[r.why]}. ${wins}`;
}

/** Piece values for the built-in pick. */
const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/**
 * The built-in pick (no backend to ask an agent): mate if it can, else the best capture by what it
 * takes, else a random move. `rand` in [0, 1).
 */
export function demoPick(uci: readonly string[], rand: () => number = Math.random): string | null {
  const ms = gameOf(uci).moves({ verbose: true });
  if (!ms.length) return null;
  const mate = ms.find((m) => m.san.endsWith("#"));
  if (mate) return mate.lan;
  const takes = ms.filter((m) => m.captured).sort((a, b) => VALUE[b.captured as PieceType] - VALUE[a.captured as PieceType]);
  if (takes.length) return takes[0].lan;
  return ms[Math.min(ms.length - 1, Math.floor(rand() * ms.length))].lan;
}

/** "Your move", "Sam to move", "Rook is thinking". */
export function turnWords(v: Pick<ChessView, "turn">, names: [string, string], mySide: Colour | null, agentSide: Colour | null): string {
  if (mySide === v.turn) return "Your move";
  const name = v.turn === "w" ? names[0] : names[1];
  return agentSide === v.turn ? `${name} is thinking` : `${name} to move`;
}

/** m:ss of a clock. */
export function clockWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
