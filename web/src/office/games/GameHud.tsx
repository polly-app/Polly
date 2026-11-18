// The game floor's DOM: the E prompt at a free end, the waiting card, and during a match the
// score, who serves and the ping, the phone paddle card (QR), the "leave?" confirm on Esc, and
// the end screen with rematch or leave. Sticker + Puffy look, both themes.

import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { useTheme } from "../interior/themeStore";
import { askPairing, askRematch, closeMatch, leaveMatch, type MatchView, useMatch } from "./matchClient";
import { leaveEnd, myEnd, useTable } from "./tableStore";
import "./games.css";

export function GameHud() {
  const table = useTable();
  const match = useMatch();
  const theme = useTheme();
  const end = myEnd(table);
  const [confirm, setConfirm] = useState(false);
  const playing = match.role === "player" && match.status === "live";

  // Esc asks before leaving; a second Esc (or Stay) cancels.
  useEffect(() => {
    if (end === null) return;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Escape" || e.repeat) return;
      if (!table.mine) return void leaveEnd(); // still waiting: just step away
      setConfirm((c) => !c);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [end, table.mine]);
  useEffect(() => {
    if (end === null) setConfirm(false);
  }, [end]);

  const leave = () => {
    setConfirm(false);
    if (match.over || match.status === "closed") closeMatch();
    else leaveMatch();
    leaveEnd();
  };

  return (
    <div className="pf gm-root" data-theme={theme}>
      {table.near !== null && end === null && !table.match && (
        <div className="gm-hint" aria-live="polite">
          <kbd className="gm-kbd">E</kbd> Play table tennis
        </div>
      )}
      {end !== null && !table.mine && (
        <div className="gm-card gm-wait" aria-live="polite">
          <strong>Waiting for a partner</strong>
          <span>Someone needs to take the other end of the table.</span>
          <span className="gm-muted">
            <kbd className="gm-kbd">Esc</kbd> Step away
          </span>
        </div>
      )}
      {match.status === "live" && <Scoreboard m={match} />}
      {playing && !match.over && <PhoneCard m={match} />}
      {playing && match.away[1 - (match.seat ?? 0)] && !match.over && (
        <div className="gm-card gm-notice" aria-live="polite">
          <strong>Your opponent left</strong>
          <span>They have 10 seconds to come back.</span>
        </div>
      )}
      {match.over && match.status !== "off" && <EndCard m={match} onLeave={leave} />}
      {confirm && !match.over && (
        <div className="gm-card gm-confirm" role="dialog" aria-label="Leave the match?">
          <strong>Leave the match?</strong>
          <span>Your opponent wins by forfeit.</span>
          <div className="gm-row">
            <button className="pf-btn gm-btn" onClick={() => setConfirm(false)}>
              Stay
            </button>
            <button className="pf-btn gm-btn gm-go" onClick={leave}>
              Leave
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Scoreboard({ m }: { m: MatchView }) {
  return (
    <div className="gm-card gm-score" aria-label="Score">
      {([0, 1] as const).map((seat) => (
        <div key={seat} className="gm-side" data-me={m.seat === seat || undefined}>
          <span className="gm-serve" data-on={m.server === seat || undefined} title={m.server === seat ? "Serving" : undefined} />
          <span className="gm-name">{m.names[seat] || (seat === 0 ? "Player 1" : "Player 2")}</span>
          <span className="gm-points">{m.score[seat]}</span>
        </div>
      ))}
      <div className="gm-meta">
        {m.role === "spectator" ? "Watching" : m.ping !== null ? `${m.ping} ms` : "…"}
        {Date.now() - m.refusedAt < 1200 && m.refusedAt > 0 ? " · missed" : ""}
      </div>
    </div>
  );
}

function PhoneCard({ m }: { m: MatchView }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const seat = m.seat ?? 0;
  const connected = m.phones[seat];
  useEffect(() => {
    if (!open || !m.pair) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [open, m.pair]);
  useEffect(() => {
    if (connected) setOpen(false);
  }, [connected]);
  const svg = useMemo(() => (m.pair ? renderSVG(m.pair.url, { border: 1 }) : ""), [m.pair]);
  const left = m.pair ? Math.max(0, Math.round((m.pair.expires - now) / 1000)) : 0;
  if (connected) return <div className="gm-chip">Phone paddle connected</div>;
  if (!open)
    return (
      <button
        className="pf-btn gm-btn gm-phone-btn"
        onClick={() => {
          setOpen(true);
          askPairing();
        }}
      >
        Use your phone as the paddle
      </button>
    );
  return (
    <div className="gm-card gm-qr">
      <strong>Scan with your phone</strong>
      {m.pair && left > 0 ? (
        <>
          <div className="gm-qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
          <span className="gm-muted">Works once, for {left} s. The phone needs the deployed server (HTTPS).</span>
        </>
      ) : m.pair ? (
        <button className="pf-btn gm-btn" onClick={askPairing}>
          Make a new code
        </button>
      ) : (
        <span className="gm-muted">Making a code…</span>
      )}
      <button className="pf-btn gm-btn" onClick={() => setOpen(false)}>
        Close
      </button>
    </div>
  );
}

function EndCard({ m, onLeave }: { m: MatchView; onLeave: () => void }) {
  const over = m.over!;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const winner = over.winner === null ? null : m.names[over.winner] || `Player ${over.winner + 1}`;
  const iWon = m.role === "player" && over.winner === m.seat;
  const title = over.reason === "abandoned" ? "Match abandoned" : m.role === "player" ? (iWon ? "You win!" : "You lose") : `${winner} wins`;
  const sub = over.reason === "forfeit" ? (iWon ? "Your opponent left." : "Won by forfeit.") : `${over.score[0]} – ${over.score[1]}`;
  const opponentHere = m.seat !== null && !m.away[1 - m.seat];
  const rematch = m.rematch && over.reason === "won" && m.role === "player" && opponentHere ? m.rematch : null;
  const left = rematch ? Math.max(0, Math.round((rematch.until - now) / 1000)) : 0;
  return (
    <div className="gm-card gm-end" role="dialog" aria-label={title}>
      <strong className="gm-end-title">{title}</strong>
      <span>{sub}</span>
      {m.role === "player" && (
        <div className="gm-row">
          {rematch && left > 0 && (
            <button className="pf-btn gm-btn gm-go" onClick={askRematch} disabled={m.seat !== null && rematch.votes[m.seat]}>
              {m.seat !== null && rematch.votes[m.seat] ? "Waiting…" : rematch.votes[1 - (m.seat ?? 0)] ? "Rematch (they're in)" : "Rematch"}
            </button>
          )}
          <button className="pf-btn gm-btn" onClick={onLeave}>
            Leave
          </button>
        </div>
      )}
    </div>
  );
}
