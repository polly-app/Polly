// "Use your phone" (spec game-room-play): asks for a pad code and shows it as a QR (uqr, MIT) of the
// pad link with the link in words. In a shared office the room makes the code (`/pad/<code>`);
// alone, the page's solo relay does (`/pad/solo/<code>`, padRelay.ts). A code works once, for 2
// minutes; while the card is open a new one is asked for when it runs out. Then the pad's state in
// words: "Phone connected", or for a while after it drops, "Phone disconnected, using the mouse".

import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { kindOf, type StationView } from "../../shared/net";
import { serverUrl } from "../multiplayer/config";
import { me, sendGame, shared, useGames } from "./gameStore";
import "./padCard.css";

/** The link a pad code opens on the phone: the office's, or a solo office's relay. */
export const padLink = (code: string, server: string = serverUrl(), solo = !shared()): string => `${server}/pad/${solo ? "solo/" : ""}${code}`;

const DROP_LINE_MS = 6000;

const WHAT: Record<string, string> = {
  bowling: "Swipe up on your phone to bowl, and curve the swipe to hook.",
  darts: "Point your phone at the board and flick it forward to throw.",
  draw: "Draw on your phone when it's your turn, and guess from it.",
};

export function PadCard({ view }: { view: StationView }) {
  const { pad } = useGames();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const connected = view.pads.includes(me());
  const was = useRef(connected);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const kind = kindOf(view.st);

  useEffect(() => {
    if (was.current && !connected) setDropAt(Date.now());
    if (connected) {
      setDropAt(null);
      setOpen(false);
    }
    was.current = connected;
  }, [connected]);

  // The QR's countdown and the drop line's fade: a slow tick only while either shows.
  useEffect(() => {
    if (!open && dropAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, dropAt]);
  useEffect(() => {
    if (dropAt !== null && now - dropAt > DROP_LINE_MS) setDropAt(null);
  }, [now, dropAt]);

  const live = pad && pad.exp > now ? pad : null;
  // An open card keeps a fresh code: a new one when the last runs out.
  const asked = useRef(0);
  useEffect(() => {
    if (!open || live || Date.now() - asked.current < 4000) return;
    asked.current = Date.now();
    sendGame({ t: "g-pad-code" });
  }, [open, live, now]);

  const link = live ? padLink(live.code) : null;
  const svg = useMemo(() => (link ? renderSVG(link, { border: 1, pixelSize: 4, whiteColor: "#ffffff", blackColor: "#17151f" }) : null), [link]);
  const left = live ? Math.min(120, Math.max(0, Math.ceil((live.exp - now) / 1000))) : 0;

  if (connected) {
    return (
      <div className="gm-card gm-pad">
        <span className="gm-pad-line">Phone connected</span>
        <span className="pc-quiet">{kind === "bowling" ? "Bowl from your phone." : kind === "darts" ? "Throw from your phone." : "Play from your phone."}</span>
      </div>
    );
  }
  return (
    <div className="gm-card gm-pad">
      {dropAt !== null && <span className="gm-pad-line is-warn">Phone disconnected, using the mouse</span>}
      {!open ? (
        <>
          <button type="button" className="gm-btn pc-open" tabIndex={-1} onClick={() => setOpen(true)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="4" y="1.5" width="8" height="13" rx="1.8" />
              <path d="M7 12.2h2" />
            </svg>
            Play with your phone
          </button>
          <span className="pc-quiet">{WHAT[kind] ?? ""}</span>
        </>
      ) : (
        <div className="gm-qr">
          {svg ? <div className="gm-qr-code" aria-label="QR code for the phone pad" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="gm-qr-code is-wait">Making a code</div>}
          <ol className="pc-steps">
            <li>Open the camera on your phone.</li>
            <li>Point it at the code and tap the link.</li>
            <li>{WHAT[kind] ?? "Play from your phone."}</li>
          </ol>
          <span className="pc-quiet">{live ? `The code works once, ${left} s left.` : "Making a new code."}</span>
          {link && <span className="gm-qr-link">{link}</span>}
          <div className="gm-row">
            <button type="button" className="gm-btn" tabIndex={-1} onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
