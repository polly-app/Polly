// The phone paddle page: opened from the QR code's pairing link (`/paddle/<code>` redirects here
// with `?c=<code>`). Redeems the code for a phone token, asks for the motion sensors on a tap,
// calibrates ("hold it like a paddle, tap"), then sends the phone's turn to the match at up to
// 30 Hz. Shows whether it is connected and the score. Runs in a phone browser only.

import { PartySocket } from "partysocket";
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GAME_CLOSE, GAME_PING_MS, parseGameServerMessage } from "../shared/net";
import type { Quat } from "../shared/net/games/vec";
import { listen, needsPermission, type Reading, relative, requestSensors, shouldSend } from "./orientation";
import "../shared/base.css";
import "../office/ui/puffy.css";
import "./paddle.css";

type Ticket = { name: string; token: string; seat: number };
type Step = "redeeming" | "expired" | "tap" | "denied" | "calibrate" | "live" | "ended";

const code = new URLSearchParams(location.search).get("c") ?? "";

function App() {
  const [step, setStep] = useState<Step>("redeeming");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [connected, setConnected] = useState(false);
  const [score, setScore] = useState<[number, number]>([0, 0]);
  const [names, setNames] = useState<[string, string]>(["", ""]);
  const [result, setResult] = useState<string | null>(null);
  const socket = useRef<PartySocket | null>(null);
  const latest = useRef<Reading | null>(null);
  const calib = useRef<Quat | null>(null);
  const last = useRef<{ r: Reading; at: number } | null>(null);
  const seq = useRef(0);
  const rtt = useRef(0);

  // 1. Redeem the pairing code (once).
  useEffect(() => {
    if (!code) return setStep("expired");
    fetch("/api/paddle/redeem", { method: "POST", body: JSON.stringify({ code }) })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setTicket((await r.json()) as Ticket);
        setStep("tap");
      })
      .catch(() => setStep("expired"));
  }, []);

  // 3. Connect once calibrated; keep the screen awake while playing.
  useEffect(() => {
    if (!ticket || (step !== "live" && step !== "calibrate")) return;
    if (socket.current) return;
    const s = new PartySocket({ host: location.origin, party: "game", room: ticket.name, query: { t: ticket.token }, maxRetries: 20 });
    socket.current = s;
    s.addEventListener("open", () => setConnected(true));
    s.addEventListener("close", (e: CloseEvent) => {
      setConnected(false);
      if (e.code === GAME_CLOSE.ended || e.code === GAME_CLOSE.badToken || e.code === GAME_CLOSE.replaced) {
        s.close();
        setStep("ended");
      }
    });
    s.addEventListener("message", (e: MessageEvent) => {
      const m = parseGameServerMessage(e.data);
      if (!m) return;
      if (m.t === "welcome") {
        setScore(m.score);
        setNames(m.names);
      } else if (m.t === "ev" && m.score) setScore(m.score);
      else if (m.t === "over") {
        setScore(m.score);
        setResult(m.winner === null ? "Match abandoned" : m.winner === ticket.seat ? "You win!" : "You lose");
      } else if (m.t === "restart") {
        setScore(m.score);
        setResult(null);
      } else if (m.t === "pong") rtt.current = performance.now() - m.c;
    });
    const ping = setInterval(() => {
      if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ t: "ping", c: performance.now(), rtt: rtt.current }));
    }, GAME_PING_MS);
    return () => clearInterval(ping);
  }, [ticket, step]);

  useEffect(() => {
    if (step !== "live") return;
    type WakeLock = { release(): Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLock> } };
    let lock: WakeLock | null = null;
    const take = () => void nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    take();
    const vis = () => document.visibilityState === "visible" && take();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      void lock?.release().catch(() => {});
    };
  }, [step]);

  // 2. Sensors, from the tap.
  const start = useCallback(async () => {
    const got = await requestSensors();
    if (got !== "granted") return setStep("denied");
    listen((r) => {
      latest.current = r;
      const c = calib.current;
      const s = socket.current;
      if (!c || !s || s.readyState !== WebSocket.OPEN) return;
      const rel: Reading = { q: relative(r.q, c), rate: r.rate };
      const now = performance.now();
      if (!shouldSend(last.current, rel, now)) return;
      last.current = { r: rel, at: now };
      s.send(JSON.stringify({ t: "pin", seq: ++seq.current, q: rel.q, rate: rel.rate }));
    });
    setStep("calibrate");
  }, []);

  const calibrate = () => {
    if (!latest.current) return;
    calib.current = latest.current.q;
    last.current = null;
    setStep("live");
  };

  return (
    <main className="pf pad">
      <h1 className="pad-title">Paddle</h1>
      {step === "redeeming" && <p className="pad-copy">Connecting…</p>}
      {step === "expired" && <p className="pad-copy">This pairing link has expired or was already used. Ask for a new QR code on the Mac.</p>}
      {step === "tap" && (
        <>
          <p className="pad-copy">Your phone becomes {ticket ? `Player ${ticket.seat + 1}'s` : "the"} paddle.{needsPermission() ? " Your phone will ask to use motion." : ""}</p>
          <button className="pf-btn pad-big" onClick={() => void start()}>
            Tap to connect
          </button>
        </>
      )}
      {step === "denied" && <p className="pad-copy">Motion access was turned down (or this page is not on HTTPS). Reload the page to try again.</p>}
      {step === "calibrate" && (
        <>
          <p className="pad-copy">Hold it like a paddle, screen toward you, then tap.</p>
          <button className="pf-btn pad-big" onClick={calibrate}>
            Ready
          </button>
        </>
      )}
      {step === "live" && (
        <>
          <div className="pad-status" data-on={connected || undefined}>
            <span className="pad-dot" /> {connected ? "Connected" : "Reconnecting…"}
          </div>
          <div className="pad-score">
            <span>{names[0] || "Player 1"}</span>
            <strong>
              {score[0]} – {score[1]}
            </strong>
            <span>{names[1] || "Player 2"}</span>
          </div>
          {result && <p className="pad-result">{result}</p>}
          <button className="pf-btn pad-big" onClick={calibrate}>
            Recalibrate
          </button>
        </>
      )}
      {step === "ended" && <p className="pad-copy">The match is over. You can close this page.</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
