// The chess HUD (spec game-room-play, C1), for the two players while the game runs and after it:
// who plays which side with their clocks, whose move it is in words, the move list in two columns
// (an agent's random fallback moves marked), Offer draw / Accept / Decline, Resign with its own
// confirm, the promotion picker, and the end in words. Check, mate and draws are said briefly as
// callouts. Watchers see the board and nothing here.

import { useEffect, useRef, useState } from "react";
import "./chess.css";
import type { ChessView } from "../../../shared/net";
import { onGameEvent, showCallout } from "../gameStore";
import type { HudProps } from "../types";
import { clockWords, type Colour, endWords, moveRows, turnWords } from "./boardMath";
import { chessLocal, type ChessStation, useChessLocal } from "./chessStore";

const PROMOTE: { p: "q" | "r" | "b" | "n"; label: string }[] = [
  { p: "q", label: "Queen" },
  { p: "r", label: "Rook" },
  { p: "b", label: "Bishop" },
  { p: "n", label: "Knight" },
];

/** The short word an event is said with, or null. Exported for the tests. */
export function calloutFor(ev: { k: string; san?: string; result?: { winner: string | null; why: string } }): string | null {
  if (ev.k === "move" && ev.san?.endsWith("+")) return "Check";
  if (ev.k === "over" && ev.result) {
    const why = ev.result.why;
    if (why === "mate") return "Checkmate";
    if (why === "stalemate") return "Stalemate";
    if (why === "resign") return "Resigned";
    if (why === "time") return "Out of time";
    if (why === "left") return null;
    return "Draw";
  }
  if (ev.k === "draw-offer") return "Draw offered";
  if (ev.k === "draw-decline") return "Draw declined";
  return null;
}

/** Each side's clock now, counting the side to move down (unless it is away). */
function useClocks(g: ChessView, running: boolean): Record<Colour, number> | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running || !g.clock) return;
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [running, g.clock]);
  if (!g.clock) return null;
  const out = { w: g.clock.w, b: g.clock.b };
  if (running && g.away?.side !== g.turn) out[g.turn] -= Math.max(0, Date.now() - g.clock.turnStart);
  return out;
}

export function ChessHud({ st, view, me, send }: HudProps) {
  const g = view.game as ChessView | null;
  const local = useChessLocal(st as ChessStation);
  const [resigning, setResigning] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const running = view.phase === "playing" && !!g && !g.result;
  const clocks = useClocks(g ?? ({} as ChessView), running && !!g?.clock);

  useEffect(() => onGameEvent(st, (ev) => {
    const w = calloutFor(ev as Parameters<typeof calloutFor>[0]);
    if (w) showCallout(w);
  }), [st]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [g?.moves]);
  useEffect(() => {
    if (!running) setResigning(false);
  }, [running]);

  if (!g) return null;
  const seat = view.seats.findIndex((s) => s.kind === "person" && s.id === me);
  const mySide: Colour | null = seat === 0 ? "w" : seat === 1 ? "b" : null;
  const agentAt = view.seats.findIndex((s) => s.kind === "agent");
  const agentSide: Colour | null = agentAt === 0 ? "w" : agentAt === 1 ? "b" : null;
  const nameAt = (i: number) => (i === seat ? "You" : (view.seats[i]?.name ?? "Someone"));
  const names: [string, string] = [nameAt(0), nameAt(1)];
  const end = endWords(g, names);
  const demo = local.agentGame?.demo === true;
  const offerFromThem = g.drawOffer !== null && g.drawOffer !== mySide;
  const rows = moveRows(g.san, g.fallback);

  const pick = (p: "q" | "r" | "b" | "n") => {
    const pr = local.promote;
    if (!pr) return;
    send({ k: "move", uci: `${pr.from}${pr.to}${p}` });
    chessLocal.set(st as ChessStation, { promote: null });
  };

  return (
    <div className="gm-card ch-panel" aria-label="Chess">
      <span className="gm-kicker">Chess</span>
      <div className="ch-sides">
        {(["w", "b"] as const).map((c, i) => (
          <div key={c} className="ch-side" data-turn={running && g.turn === c ? true : undefined}>
            <span className="ch-side-colour">{c === "w" ? "White" : "Black"}</span>
            <span className="ch-side-name">{names[i]}</span>
            {clocks && <span className="ch-clock">{clockWords(clocks[c])}</span>}
          </div>
        ))}
      </div>
      {end ? (
        <p className="ch-end">{end}</p>
      ) : (
        <p className="ch-turn">
          {g.away && g.away.side === g.turn ? `${names[g.turn === "w" ? 0 : 1]}: ${g.away.text}` : turnWords(g, names, mySide, agentSide)}
          {g.check && !g.result && <span className="ch-check">Check</span>}
        </p>
      )}
      {demo && <p className="gm-quiet ch-demo">No backend here: the agent plays a built-in pick.</p>}
      <ol className="ch-moves" ref={list}>
        {rows.length === 0 && <li className="ch-moves-empty">No moves yet</li>}
        {rows.map((r) => (
          <li key={r.n}>
            <span className="ch-n">{r.n}.</span>
            <span className="ch-m">
              {r.w}
              {r.wRandom && <small> random move</small>}
            </span>
            <span className="ch-m">
              {r.b ?? ""}
              {r.bRandom && <small> random move</small>}
            </span>
          </li>
        ))}
      </ol>
      {local.promote && running && (
        <div className="ch-promote" role="group" aria-label="Promote to">
          <span>Promote to</span>
          <div className="ch-promote-row">
            {PROMOTE.map((x) => (
              <button key={x.p} type="button" className="gm-btn" tabIndex={-1} onClick={() => pick(x.p)}>
                {x.label}
              </button>
            ))}
          </div>
          <button type="button" className="gm-btn ch-promote-cancel" tabIndex={-1} onClick={() => chessLocal.set(st as ChessStation, { promote: null })}>
            Cancel
          </button>
        </div>
      )}
      {running && mySide && !resigning && (
        <div className="gm-row">
          {offerFromThem ? (
            <>
              <button type="button" className="gm-btn" tabIndex={-1} onClick={() => send({ k: "draw-decline" })}>
                Decline draw
              </button>
              <button type="button" className="gm-btn is-primary" tabIndex={-1} onClick={() => send({ k: "draw-accept" })}>
                Accept draw
              </button>
            </>
          ) : (
            <>
              <button type="button" className="gm-btn" tabIndex={-1} disabled={g.drawOffer !== null || agentSide !== null} title={agentSide !== null ? "Agents play on to the end" : undefined} onClick={() => send({ k: "draw-offer" })}>
                {g.drawOffer === mySide ? "Draw offered" : "Offer draw"}
              </button>
              <button type="button" className="gm-btn is-danger" tabIndex={-1} onClick={() => setResigning(true)}>
                Resign
              </button>
            </>
          )}
        </div>
      )}
      {resigning && running && (
        <div className="ch-confirm">
          <span>Resign this game?</span>
          <div className="gm-row">
            <button type="button" className="gm-btn" tabIndex={-1} onClick={() => setResigning(false)}>
              Keep playing
            </button>
            <button
              type="button"
              className="gm-btn is-danger"
              tabIndex={-1}
              onClick={() => {
                setResigning(false);
                send({ k: "resign" });
              }}
            >
              Resign
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
