// The Game Room's HUD (spec game-room-play, part B): the one prompt at a station ("E  Join chess"),
// the lobby card (who is in, Start, Leave), the leave confirm, the phone pad card,
// short callouts, a station's notice ("Sam left"), and the active game's own HUD. White cards, the
// system font, the purple accent, state in words; nothing on the world screens.

import { useEffect, useState } from "react";
import "./games.css";
import { kindOf, type Station, STATION_NAMES, type StationView } from "../../shared/net";
import { usePresence } from "../multiplayer/session";
import { closeGame, gameStore, leaveStation, me, mySeat, sendGame, shared, useGames, useMyStation, exitDrawCorner } from "./gameStore";
import { PadCard } from "./padCard";
import { GAMES } from "./registry";
import { onGameFloorNow } from "./stations";
import { promptFor } from "./prompt";

const CALLOUT_MS = 2200;

function SeatList({ view, id }: { view: StationView; id: string }) {
  const chess = kindOf(view.st) === "chess";
  const rows = view.seats.map((s, i) => ({ label: chess ? (i === 0 ? "White" : "Black") : null, name: s.kind === "person" && s.id === id ? "You" : s.name, agent: s.kind === "agent" }));
  if (chess && rows.length < 2) rows.push({ label: rows.length === 0 ? "White" : "Black", name: "Waiting for a player", agent: false });
  return (
    <ul className="gm-seats">
      {rows.map((r, i) => (
        <li key={i} data-empty={r.name === "Waiting for a player" || undefined}>
          {r.label && <span className="gm-seat-side">{r.label}</span>}
          <span className="gm-seat-name">{r.name}</span>
          {r.agent && <span className="gm-seat-kind">agent</span>}
        </li>
      ))}
    </ul>
  );
}

function LobbyCard({ view, id }: { view: StationView; id: string }) {
  const kind = kindOf(view.st);
  const entry = GAMES[kind];
  const [clock, setClock] = useState(false);
  const [frames, setFrames] = useState<5 | 10>(10);
  const n = view.seats.length;
  // Chess needs two (a person, or one of my agents); draw & guess, darts and bowling start with
  // whoever is in, alone too.
  const ready = kind === "chess" ? n === 2 : n >= 1;
  const isDraw = kind === "draw";
  const send = (a: Parameters<typeof sendGame>[0]) => void sendGame(a);
  const start = () => send({ t: "g-start", st: view.st, opts: kind === "chess" ? { clock } : kind === "bowling" ? { frames } : {} });
  const waiting = kind === "chess" ? "Waiting for a second player, or pick an agent" : "Waiting for one more in the corner";
  return (
    <div className="gm-card" role="dialog" aria-label={`${STATION_NAMES[view.st]} lobby`}>
      <span className="gm-kicker">{isDraw ? `Draw & guess · ${n} here` : `${STATION_NAMES[view.st]} · Lobby`}</span>
      {isDraw ? <p className="gm-line">Everyone in the corner plays.</p> : <SeatList view={view} id={id} />}
      {entry.Lobby && <entry.Lobby st={view.st} view={view} me={id} send={(a) => send({ t: "g-act", st: view.st, a })} />}
      {kind === "chess" && (
        <label className="gm-check">
          <input type="checkbox" tabIndex={-1} checked={clock} onChange={(e) => setClock(e.target.checked)} />
          10 minutes each
        </label>
      )}
      {kind === "bowling" && (
        <div className="gm-seg" role="group" aria-label="Frames">
          {([5, 10] as const).map((f) => (
            <button key={f} type="button" tabIndex={-1} aria-pressed={frames === f} onClick={() => setFrames(f)}>
              {f} frames
            </button>
          ))}
        </div>
      )}
      {!ready && <p className="gm-quiet">{waiting}</p>}
      {ready && !isDraw && kind !== "chess" && n === 1 && <p className="gm-quiet">Play on your own, or wait for others to join.</p>}
      <div className="gm-row">
        <button type="button" className="gm-btn" tabIndex={-1} onClick={() => (isDraw ? exitDrawCorner() : leaveStation(view.st))}>
          {isDraw ? "Exit" : "Leave"}
        </button>
        <button type="button" className="gm-btn is-primary" tabIndex={-1} disabled={!ready} onClick={start}>
          Start
        </button>
      </div>
    </div>
  );
}

function OverBar({ view }: { view: StationView }) {
  const isDraw = kindOf(view.st) === "draw";
  return (
    <div className="gm-card gm-over">
      <div className="gm-row">
        <button
          type="button"
          className="gm-btn"
          tabIndex={-1}
          onClick={() => {
            closeGame(view.st);
            // Draw & guess is played by standing in its corner: done is a step out of it.
            if (isDraw) exitDrawCorner();
          }}
        >
          {isDraw ? "Exit" : "Done"}
        </button>
        <button type="button" className="gm-btn is-primary" tabIndex={-1} onClick={() => sendGame(isDraw ? { t: "g-start", st: "draw" } : { t: "g-join", st: view.st })}>
          {isDraw ? "Play again" : "New game"}
        </button>
      </div>
    </div>
  );
}

function Confirm({ st }: { st: Station }) {
  const kind = kindOf(st);
  const line = kind === "chess" ? "The game ends and the other side wins." : "The others play on without you.";
  return (
    <div className="gm-scrim">
      <div className="gm-card gm-confirm" role="alertdialog" aria-label="Leave the game?">
        <strong>Leave the game?</strong>
        <p className="gm-line">{line}</p>
        <div className="gm-row">
          <button type="button" className="gm-btn" tabIndex={-1} onClick={() => gameStore.set({ confirmLeave: false })}>
            Stay
          </button>
          <button type="button" className="gm-btn is-danger" tabIndex={-1} onClick={() => leaveStation(st)}>
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}

function CalloutLine() {
  const { callout } = useGames();
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!callout) return;
    setShown(callout.id);
    const t = setTimeout(() => setShown((x) => (x === callout.id ? null : x)), CALLOUT_MS);
    return () => clearTimeout(t);
  }, [callout]);
  if (!callout || shown !== callout.id) return null;
  return (
    <div className="gm-callout" key={callout.id} aria-live="polite">
      {callout.text}
    </div>
  );
}

/** Whether I am at the Game Room floor now, refreshed with the store (the director writes `near`). */
function useOnFloor(): boolean {
  const s = useGames();
  const [on, setOn] = useState(onGameFloorNow());
  useEffect(() => {
    const t = setInterval(() => setOn(onGameFloorNow()), 500);
    return () => clearInterval(t);
  }, []);
  return on || s.near !== null || s.inCorner;
}

export function GameHud() {
  const s = useGames();
  usePresence();
  const onFloor = useOnFloor();
  const id = me();
  const mine = useMyStation();
  if (!onFloor && !mine) return null;

  const view = mine ? (s.views[mine] ?? null) : null;
  // Draw & guess: in the corner I see its card or game even before I am seated.
  const drawView = s.views.draw ?? null;
  const drawHere = !mine && s.inCorner && drawView && drawView.phase !== "idle" ? drawView : null;
  const active = view ?? drawHere;
  const kind = active ? kindOf(active.st) : null;
  const entry = kind ? GAMES[kind] : null;
  const isShared = shared();

  const near = s.near;
  const prompt = !mine && near ? promptFor(near, s.views[near] ?? null, isShared, id) : null;
  const drawPrompt = !mine && s.inCorner && (!drawView || drawView.phase === "idle") ? "Draw & guess: wait here a moment to join" : null;
  // The phone pad: darts, bowling and draw & guess in any office (alone through the solo relay).
  const padGame = active && (kind === "darts" || kind === "bowling" || kind === "draw") && active.phase !== "over" && mySeat(active, id) >= 0;

  return (
    <div className="pf gm-root">
      {active && entry && (active.phase === "playing" || active.phase === "over") && <entry.Hud st={active.st} view={active} me={id} send={(a) => void sendGame({ t: "g-act", st: active.st, a })} />}
      <div className="gm-side">
        {active?.phase === "lobby" && <LobbyCard view={active} id={id} />}
        {padGame && <PadCard view={active!} />}
        {active?.notice && <div className="gm-card gm-notice">{active.notice}</div>}
        {view?.phase === "over" && <OverBar view={view} />}
      </div>
      {prompt && (
        <div className="gm-prompt" aria-live="polite">
          {prompt.key && <kbd className="gm-kbd">E</kbd>}
          {prompt.text}
        </div>
      )}
      {!prompt && drawPrompt && <div className="gm-prompt">{drawPrompt}</div>}
      {s.confirmLeave && mine && <Confirm st={mine} />}
      <CalloutLine />
    </div>
  );
}
