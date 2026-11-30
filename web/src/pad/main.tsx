// The phone pad (spec game-room-play): opened from the office page's QR. `/pad/<code>` (a shared
// office) or `/pad/solo/<code>` (a solo office, through its relay) sends the phone here. One page,
// three games picked by the one its owner is in: bowling (drag and swipe), darts (point and flick),
// draw & guess (the canvas while drawing, the guess box otherwise). The page fills the screen
// while playing and never scrolls or zooms. Served by the server's site for phone browsers; never loaded
// in the Mac app.

import { createRoot } from "react-dom/client";
import { Bowling } from "./Bowling";
import { Darts } from "./Darts";
import { Draw } from "./Draw";
import { readLink, useWakeLock, usePadSocket, type Bye } from "./socket";
import "../shared/base.css";
import "./pad.css";

const link = readLink(location.search);

const BYE: Record<Bye, string> = {
  "bad-link": "This link doesn't look right. Scan the code on your Mac again.",
  expired: "This code has expired. On your Mac, choose Play with your phone for a new one.",
  used: "This code was already used. On your Mac, choose Play with your phone for a new one.",
  "owner-left": "You left the office on your Mac, so the pad has stopped. You can close this page.",
};

const TITLE: Record<string, string> = { bowling: "Bowling", darts: "Darts 301", draw: "Draw & guess", idle: "Game Room" };

function App() {
  const { connected, name, view, bye, send, events, skew } = usePadSocket(link);
  useWakeLock(!!view && view.mode !== "idle");

  if (bye) {
    return (
      <main className="pad">
        <Header title="Polly pad" status={null} />
        <section className="pad-card">
          <h2 className="pad-h2">Pad closed</h2>
          <p className="pad-copy">{BYE[bye]}</p>
        </section>
      </main>
    );
  }

  // State in words, only when something is not right.
  const status = !name ? "Connecting" : !connected ? "Reconnecting" : view && !view.ownerHere ? "Waiting for your Mac" : null;
  const mode = view?.mode ?? "idle";
  const myTurn = !!view?.myTurn && connected && !!view.ownerHere;
  const playing = mode !== "idle" && !!view;
  return (
    <main className="pad" data-mode={mode} data-playing={playing || undefined}>
      <Header title={TITLE[mode]} who={name} status={status} />
      {view && mode === "bowling" && <Bowling view={view} myTurn={myTurn} send={send} events={events} />}
      {view && mode === "darts" && <Darts view={view} myTurn={myTurn} send={send} events={events} />}
      {view && mode === "draw" && <Draw view={view} myTurn={myTurn} send={send} events={events} skew={skew} />}
      {mode === "idle" && (
        <section className="pad-card pad-idle pad-enter">
          {name ? (
            <>
              <h2 className="pad-h2">{view?.line && view.line !== "Join a game in the Game Room" ? view.line : "Join a game on your Mac"}</h2>
              <p className="pad-copy">
                {view?.sub ?? "Walk up to the bowling lane or the darts on your Mac and join. This page turns into the game's controls as soon as you're in."}
              </p>
              <ul className="pad-games">
                <li>
                  <strong>Bowling</strong>
                  <span>Swipe up to bowl, curve the swipe to hook.</span>
                </li>
                <li>
                  <strong>Darts</strong>
                  <span>Point your phone at the board, flick it forward to throw.</span>
                </li>
                <li>
                  <strong>Draw & guess</strong>
                  <span>Draw on your phone, or watch the drawing and type your guesses.</span>
                </li>
              </ul>
            </>
          ) : (
            <>
              <h2 className="pad-h2">Pairing with your Mac</h2>
              <p className="pad-copy">One moment.</p>
            </>
          )}
        </section>
      )}
    </main>
  );
}

function Header({ title, who, status }: { title: string; who?: string | null; status: string | null }) {
  return (
    <header className="pad-head">
      <div className="pad-head-text">
        <div className="pad-eyebrow">{who ? `${who} · Polly pad` : "Polly pad"}</div>
        <h1 className="pad-title">{title}</h1>
      </div>
      {status && <span className="pad-state">{status}</span>}
    </header>
  );
}

// Pinch and double-tap zoom stay off while playing (iOS ignores user-scalable=no).
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("dblclick", (e) => e.preventDefault());

// No StrictMode: its double effect run would open two sockets, and a pad code works once.
createRoot(document.getElementById("root")!).render(<App />);
