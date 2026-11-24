// "Use your phone" (spec game-room-play, part B): asks the room for a pad code and shows it as a QR
// (uqr, MIT) of `<server>/pad/<code>` with the link in words. The code works once, for 2 minutes.
// Then the pad's state in words: "Phone connected", or for a while after it drops, "Phone
// disconnected, using the mouse".

import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import type { StationView } from "../../shared/net";
import { serverUrl } from "../multiplayer/config";
import { me, sendGame, useGames } from "./gameStore";

/** The link a pad code opens on the phone. */
export const padLink = (code: string, server: string = serverUrl()): string => `${server}/pad/${code}`;

const DROP_LINE_MS = 6000;

export function PadCard({ view }: { view: StationView }) {
  const { pad } = useGames();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const connected = view.pads.includes(me());
  const was = useRef(connected);
  const [dropAt, setDropAt] = useState<number | null>(null);

  useEffect(() => {
    if (was.current && !connected) setDropAt(Date.now());
    if (connected) {
      setDropAt(null);
      setOpen(false);
    }
    was.current = connected;
  }, [connected]);

  // The QR's minute hand and the drop line's fade: a slow tick only while either shows.
  useEffect(() => {
    if (!open && dropAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, dropAt]);
  useEffect(() => {
    if (dropAt !== null && now - dropAt > DROP_LINE_MS) setDropAt(null);
  }, [now, dropAt]);

  const live = pad && pad.exp > now ? pad : null;
  const link = live ? padLink(live.code) : null;
  const svg = useMemo(() => (link ? renderSVG(link, { border: 1, pixelSize: 4, whiteColor: "#ffffff", blackColor: "#17151f" }) : null), [link]);

  const ask = () => {
    setOpen(true);
    setNow(Date.now());
    if (!live) sendGame({ t: "g-pad-code" });
  };

  if (connected) {
    return (
      <div className="gm-card gm-pad">
        <span className="gm-pad-line">Phone connected</span>
      </div>
    );
  }
  return (
    <div className="gm-card gm-pad">
      {dropAt !== null && <span className="gm-pad-line is-warn">Phone disconnected, using the mouse</span>}
      {!open ? (
        <button type="button" className="gm-btn" tabIndex={-1} onClick={ask}>
          Use your phone
        </button>
      ) : (
        <div className="gm-qr">
          {svg ? <div className="gm-qr-code" aria-label="QR code for the phone pad" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="gm-qr-code is-wait">Making a code</div>}
          <div className="gm-qr-text">
            <strong>Scan with your phone's camera</strong>
            <span>It works once, for 2 minutes{live ? `, ${Math.min(120, Math.max(0, Math.ceil((live.exp - now) / 1000)))} s left` : ""}.</span>
            {link && <span className="gm-qr-link">{link}</span>}
            <div className="gm-row">
              {!live && pad && (
                <button type="button" className="gm-btn" tabIndex={-1} onClick={() => sendGame({ t: "g-pad-code" })}>
                  New code
                </button>
              )}
              <button type="button" className="gm-btn" tabIndex={-1} onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
