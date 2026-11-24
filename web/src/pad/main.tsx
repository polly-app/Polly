// The phone pad (spec game-room-server): opened from the office page's QR (`/pad/<code>` sends the
// phone here with `?p=<officeCode>.<secret>`). One page, three modes picked by the game its owner
// is in: darts (tilt and flick), bowling (drag and swipe), draw (a canvas, only while drawing).
// Served by the Worker for phone browsers; never loaded in the Mac app.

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
  expired:
    "This code has expired. Ask for a new one on your Mac (Use your phone).",
  used: "This code was already used. Ask for a new one on your Mac.",
  "owner-left":
    "You left the office on your Mac, so the pad has stopped. You can close this page.",
};

function App() {
  const { connected, name, view, bye, send } = usePadSocket(link);
  useWakeLock(!!view && view.mode !== "idle");

  if (bye) {
    return (
      <main className="pad">
        <Header name={name} status={null} />
        <section className="pad-card">
          <h2 className="pad-h2">Pad closed</h2>
          <p className="pad-copy">{BYE[bye]}</p>
        </section>
      </main>
    );
  }

  const status = !name
    ? "Connecting"
    : connected
      ? view && !view.ownerHere
        ? "Waiting for your Mac"
        : "Connected"
      : "Reconnecting";
  const mode = view?.mode ?? "idle";
  const myTurn = !!view?.myTurn && connected;
  return (
    <main className="pad" data-mode={mode}>
      <Header name={name} status={status} />
      {(mode !== "idle" || !name) && (
        <section className="pad-card pad-score" aria-live="polite">
          <div className="pad-line">
            {view?.line ?? "Pairing with your Mac…"}
          </div>
          {view?.sub && <div className="pad-subline">{view.sub}</div>}
          {myTurn && <span className="pad-turn">Your turn</span>}
        </section>
      )}
      {mode === "darts" && <Darts myTurn={myTurn} send={send} />}
      {mode === "bowling" && <Bowling myTurn={myTurn} send={send} />}
      {mode === "draw" && <Draw myTurn={myTurn} send={send} />}
      {mode === "idle" && name && (
        <section className="pad-card">
          <h2 className="pad-h2">Join a game in the Game Room</h2>
          <p className="pad-copy">
            Walk up to the darts, the bowling lane or the drawing corner on your
            Mac. This page switches to the game when you join.
          </p>
        </section>
      )}
    </main>
  );
}

function Header({
  name,
  status,
}: {
  name: string | null;
  status: string | null;
}) {
  return (
    <header className="pad-head">
      <div>
        <div className="pad-eyebrow">Polly pad</div>
        <h1 className="pad-title">{name ? `${name}'s phone` : "Your phone"}</h1>
      </div>
      {status && (
        <span
          className="pad-state"
          data-tone={status === "Connected" ? "ok" : "wait"}
        >
          {status}
        </span>
      )}
    </header>
  );
}

// No StrictMode: its double effect run would open two sockets, and a pad code works once.
createRoot(document.getElementById("root")!).render(<App />);
