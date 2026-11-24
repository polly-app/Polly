// Chess against an agent (spec game-room-play, C1): on the page that owns the agent's seat only,
// the one place the table and the owner's backend meet, the way the meeting agent works.
//
//   Play an agent           POST /games/chess { agentId } -> gameId, then `g-agent` to the table
//   the agent's turn        POST /games/chess/{id}/turn (FEN, SAN so far, legal moves aligned)
//                           -> `g-act asAgent { move, fallback, remark }`
//   { away, text }          -> `g-act asAgent { away }`, asked again every 10 s
//   the game over or left   DELETE /games/chess/{id}
//
// With no backend to ask (the demo's data, or one without games) the agent plays a built-in pick
// (mate, else the best capture, else a random move) and says so once. One request per table at a
// time; an answer that comes back after the position moved on is dropped.

import type { ChessView, StationView } from "../../../shared/net";
import { gameStore, me, sendGame } from "../gameStore";
import { demoPick, legalMoves } from "./boardMath";
import { type ChessStation, chessLocal } from "./chessStore";

export const AWAY_RETRY_MS = 10_000;
/** How long a picked agent may take to show at the table before its game is ended. */
const SEAT_WAIT_MS = 5000;
const DEMO_THINK_MS = [700, 1600] as const;
const STATIONS: ChessStation[] = ["chess1", "chess2"];

/** The tablet's source (the owner's backend), loaded on first use: only an owner's page needs it. */
const hub = async () => (await import("../../hub/hubStore")).hubStore;

export type AgentChoice = { id: string; name: string; look: string };

/** The answer of the turn route. */
type TurnAnswer = { move?: string; remark?: string | null; fallback?: boolean; away?: boolean; text?: string };

const inFlight = new Set<ChessStation>();
/** The position (move count) each table last answered, so a view update never asks twice. */
const answered = new Map<ChessStation, string>();
const retryAt = new Map<ChessStation, number>();
const saidDemo = new Set<string>();

/** The agent seat of mine at a table, with its side, or null. */
export function myAgentSeat(v: StationView | null | undefined, id: string = me()): { seat: number; side: "w" | "b"; agentId: string; name: string } | null {
  if (!v) return null;
  const i = v.seats.findIndex((s) => s.kind === "agent" && s.owner === id);
  if (i < 0) return null;
  const s = v.seats[i] as Extract<StationView["seats"][number], { kind: "agent" }>;
  return { seat: i, side: i === 0 ? "w" : "b", agentId: s.agentId, name: s.name };
}

export type AgentRow = { id: string; name: string; idle: boolean; appearance: string };

/** My agents that can play: from the backend's games routes, or the office's agents with the built-in pick. */
export async function listAgents(): Promise<{ agents: AgentRow[]; demo: boolean }> {
  const h = await hub();
  const appearanceOf = (id: string) => h.get().data.agents.find((a) => a.id === id)?.appearance ?? "";
  try {
    const got = await h.request<unknown>("GET", "/games/agents");
    if (!Array.isArray(got)) throw new Error("no list");
    const agents = got
      .filter((a): a is { id: string; name: string; idle: boolean } => !!a && typeof a === "object" && typeof (a as { id?: unknown }).id === "string")
      .map((a) => ({ id: a.id, name: String(a.name ?? "Agent"), idle: a.idle !== false, appearance: appearanceOf(a.id) }));
    return { agents, demo: false };
  } catch {
    const agents = h
      .get()
      .data.agents.filter((a) => a.role !== "chief")
      .map((a) => ({ id: a.id, name: a.name, idle: a.state === "idle" || a.state === "offline", appearance: a.appearance }));
    return { agents, demo: true };
  }
}

/** Seats my agent opposite me. Resolves to null, or the words to show ("Busy"). */
export async function playAgent(st: ChessStation, agent: AgentChoice, demo: boolean): Promise<string | null> {
  let gameId: string | null = null;
  if (!demo) {
    try {
      const r = await (await hub()).request<{ gameId: string }>("POST", "/games/chess", { agentId: agent.id });
      gameId = r.gameId;
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      if (/busy/i.test(why)) return "Busy";
      // A backend without games, or one that cannot start the session: the built-in pick.
      if (!/404|not found|no such/i.test(why) && why) return why.length > 90 ? "The agent could not start a game." : why;
      demo = true;
    }
  }
  chessLocal.set(st, { agentGame: { agentId: agent.id, gameId, demo, at: Date.now() } });
  sendGame({ t: "g-agent", st, agentId: agent.id, name: agent.name, look: agent.look });
  return null;
}

function end(st: ChessStation): void {
  const g = chessLocal.get(st).agentGame;
  if (!g) return;
  chessLocal.set(st, { agentGame: null });
  answered.delete(st);
  retryAt.delete(st);
  if (g.gameId) void hub().then((h) => h.request("DELETE", `/games/chess/${g.gameId}`)).catch(() => {});
}

function send(st: ChessStation, a: { k: "move"; uci: string; fallback?: boolean; remark?: string } | { k: "away"; text: string | null }): void {
  sendGame({ t: "g-act", st, asAgent: true, a });
}

const still = (st: ChessStation, key: string): boolean => {
  const v = gameStore.get().views[st];
  const g = v?.game as ChessView | null | undefined;
  return !!v && v.phase === "playing" && !!g && `${g.moves}` === key;
};

async function turn(st: ChessStation, v: StationView, side: "w" | "b"): Promise<void> {
  const g = v.game as ChessView;
  const key = `${g.moves}`;
  const local = chessLocal.get(st).agentGame;
  inFlight.add(st);
  try {
    // No game of my own yet (the page reloaded with my agent still seated): open one.
    let game = local;
    const seat = myAgentSeat(v);
    if (!game && seat) {
      let gameId: string | null = null;
      try {
        gameId = (await (await hub()).request<{ gameId: string }>("POST", "/games/chess", { agentId: seat.agentId })).gameId;
      } catch {
        gameId = null;
      }
      game = { agentId: seat.agentId, gameId, demo: gameId === null, at: Date.now() };
      chessLocal.set(st, { agentGame: game });
    }
    if (!game) return;
    const legal = legalMoves(g.uci);
    if (!legal.uci.length) return;
    if (game.demo || !game.gameId) {
      const [lo, hi] = DEMO_THINK_MS;
      await new Promise((r) => setTimeout(r, lo + Math.random() * (hi - lo)));
      if (!still(st, key)) return;
      const uci = demoPick(g.uci) ?? legal.uci[0];
      const first = !saidDemo.has(`${st}:${game.agentId}`);
      saidDemo.add(`${st}:${game.agentId}`);
      answered.set(st, key);
      send(st, { k: "move", uci, ...(first ? { remark: "No backend here, so I'm playing the built-in pick." } : {}) });
      return;
    }
    let answer: TurnAnswer;
    try {
      answer = await (await hub()).request<TurnAnswer>("POST", `/games/chess/${game.gameId}/turn`, { fen: g.fen, san: g.san, legalUci: legal.uci, legalSan: legal.san, side });
    } catch {
      // The backend went away mid-game: a random legal move, marked in the move list.
      if (!still(st, key)) return;
      answered.set(st, key);
      send(st, { k: "move", uci: demoPick(g.uci) ?? legal.uci[0], fallback: true });
      return;
    }
    if (!still(st, key)) return;
    if (answer.away) {
      send(st, { k: "away", text: answer.text || "I've got a task, back in a bit" });
      retryAt.set(st, Date.now() + AWAY_RETRY_MS);
      setTimeout(() => check(), AWAY_RETRY_MS + 50);
      return;
    }
    const uci = answer.move && legal.uci.includes(answer.move) ? answer.move : demoPick(g.uci) ?? legal.uci[0];
    answered.set(st, key);
    retryAt.delete(st);
    send(st, { k: "move", uci, fallback: answer.fallback === true || uci !== answer.move, ...(answer.remark ? { remark: answer.remark } : {}) });
  } finally {
    inFlight.delete(st);
    // The position may have moved on while this was out (a reload, a quick reply).
    queueMicrotask(check);
  }
}

/** Looks at both tables and does what is due. Exported for the tests. */
export function check(): void {
  const s = gameStore.get();
  const id = me();
  for (const st of STATIONS) {
    const v = s.views[st];
    const seat = myAgentSeat(v, id);
    const local = chessLocal.get(st).agentGame;
    // The agent's game ended, or it left the table: end the backend's session.
    // (Just picked, the table may not show the agent yet: give the room a moment.)
    const gone = !v || !seat || seat.agentId !== local?.agentId || v.phase === "idle" || v.phase === "over";
    if (local && gone && !(!seat && v?.phase === "lobby" && Date.now() - local.at < SEAT_WAIT_MS)) end(st);
    if (!v || !seat || v.phase !== "playing" || inFlight.has(st)) continue;
    const g = v.game as ChessView | null;
    if (!g || g.result || g.turn !== seat.side) continue;
    if (answered.get(st) === `${g.moves}`) continue;
    const at = retryAt.get(st);
    if (at && Date.now() < at) continue;
    void turn(st, v, seat.side);
  }
}

let started = false;
/** Follows the tables for as long as the page lives. Safe to call more than once. */
export function startChessBridge(): void {
  if (started) return;
  started = true;
  gameStore.subscribe(check);
}

/** For tests: forget everything. */
export function resetBridge(): void {
  inFlight.clear();
  answered.clear();
  retryAt.clear();
  saidDemo.clear();
}
