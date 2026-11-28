// Darts on the phone: hold the phone like a dart, its back toward the board. "Tap to start" asks for
// motion (iOS needs the tap) and takes where the phone points as the bull; then pointing moves the
// aim cross (sent live, so the Mac's board shows it) and a quick forward flick throws. The aim is
// the one held just before the flick, so the flick itself does not pull it. Darts land where the
// room says, on this board and the Mac's. Without motion (denied, or a desktop browser) the board
// takes a press where you aim, a pull down and a push up.

import { useCallback, useEffect, useRef, useState } from "react";
import { AIM_EVERY_MS, type PadClientMessage, type PadView } from "../shared/net";
import { BOARD, CLEAN_POWER, SEGMENTS } from "../shared/net/games/darts/board";
import { type MotionSample, readFlick, readPullPush } from "../shared/net/games/darts/flick";
import { aimFrom, askMotion, Linear, pointing, type Pointing } from "./motion";
import { buzz, type PadEvents } from "./socket";

type Props = { view: PadView; myTurn: boolean; send: (m: PadClientMessage) => void; events: PadEvents };
type Step = "start" | "asking" | "live" | "touch";

const COOL_MS = 900;
const WINDOW_MS = 400;
/** The aim used for a flick: this long before its peak. */
const AIM_BEFORE_MS = 180;
/** Motion that never came: the board takes touch instead. */
const NO_MOTION_MS = 1500;

function powerWords(p: number): string {
  if (p < CLEAN_POWER - 0.18) return "Soft, it dropped";
  if (p > CLEAN_POWER + 0.22) return "Hard, it flew high";
  return "A clean throw";
}

export function Darts({ view, myTurn, send, events }: Props) {
  const d = view.d?.k === "darts" ? view.d : null;
  const [step, setStep] = useState<Step>("start");
  const [note, setNote] = useState<string | null>(null);
  const [aim, setAim] = useState<[number, number]>([0, 0]);
  const [last, setLast] = useState<string | null>(null);
  const [landed, setLanded] = useState<{ at: [number, number]; label: string; id: number } | null>(null);
  const centre = useRef<Pointing | null>(null);
  const point = useRef<Pointing | null>(null);
  const history = useRef<{ t: number; a: [number, number] }[]>([]);
  const samples = useRef<MotionSample[]>([]);
  const linear = useRef(new Linear());
  const lastSent = useRef(0);
  const cool = useRef(0);
  const aimRef = useRef<[number, number]>([0, 0]);
  const turnRef = useRef(myTurn);
  turnRef.current = myTurn;

  const throwDart = useCallback(
    (a: [number, number], power: number, wobble: number) => {
      send({ t: "g-act", st: "darts", a: { k: "throw", aim: a, power, wobble } });
      setLast(powerWords(power));
      buzz(15);
    },
    [send],
  );

  // Where darts land: a short mark on the board and the score in words.
  useEffect(
    () =>
      events.on(({ st, ev }) => {
        if (st !== "darts" || ev.k !== "dart") return;
        const e = ev as { at: [number, number]; label: string; seat: number; bust: boolean; win: boolean };
        const label = e.win ? "Checkout!" : e.bust ? "Bust" : e.label === "MISS" ? "Miss" : e.label === "BULL" ? "Bullseye" : e.label;
        setLanded({ at: e.at, label, id: performance.now() });
        buzz(e.win ? [30, 60, 30] : 25);
      }),
    [events],
  );
  useEffect(() => {
    if (!landed) return;
    const t = setTimeout(() => setLanded((x) => (x?.id === landed.id ? null : x)), 1800);
    return () => clearTimeout(t);
  }, [landed]);

  // Pointing and the flick.
  useEffect(() => {
    if (step !== "live") return;
    let got = false;
    const orient = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      got = true;
      const p = pointing(e.alpha, e.beta, e.gamma);
      point.current = p;
      centre.current ??= p;
      const a = aimFrom(p, centre.current);
      aimRef.current = a;
      setAim(a);
      const now = performance.now();
      const h = history.current;
      h.push({ t: now, a });
      while (h.length && now - h[0].t > 600) h.shift();
      if (turnRef.current && now - lastSent.current >= AIM_EVERY_MS) {
        lastSent.current = now;
        send({ t: "g-aim", st: "darts", v: a });
      }
    };
    const motion = (e: DeviceMotionEvent) => {
      const acc = linear.current.read(e);
      if (!acc) return;
      const now = performance.now();
      const buf = samples.current;
      const p = point.current;
      buf.push({ t: now, ax: acc[0], ay: acc[1], az: acc[2], beta: p?.pitch ?? 0, gamma: p?.yaw ?? 0 });
      while (buf.length && now - buf[0].t > WINDOW_MS) buf.shift();
      if (!turnRef.current || now < cool.current) return;
      // Read the flick once its peak has passed, so the whole push counts toward its power.
      const fwd = (m: MotionSample) => Math.max(-m.az, m.ay);
      let peak = 0;
      for (const m of buf) peak = Math.max(peak, fwd(m));
      if (fwd(buf[buf.length - 1]) > peak * 0.6) return;
      const t = readFlick(buf);
      if (!t) return;
      cool.current = now + COOL_MS;
      samples.current = [];
      // The aim held just before the flick began.
      const before = history.current.filter((x) => x.t <= now - AIM_BEFORE_MS).pop();
      throwDart(before?.a ?? aimRef.current, t.power, t.wobble);
    };
    window.addEventListener("deviceorientation", orient);
    window.addEventListener("devicemotion", motion);
    const none = setTimeout(() => {
      if (got) return;
      setStep("touch");
      setNote("This phone isn't sending motion, so use touch.");
    }, NO_MOTION_MS);
    return () => {
      clearTimeout(none);
      window.removeEventListener("deviceorientation", orient);
      window.removeEventListener("devicemotion", motion);
    };
  }, [step, send, throwDart]);

  const start = async () => {
    setNote(null);
    setStep("asking");
    if (!(await askMotion())) {
      setStep("touch");
      setNote(window.isSecureContext ? "Motion wasn't allowed, so use touch. To use motion, reload and allow it." : "Motion needs a secure page, so use touch here.");
      return;
    }
    centre.current = null;
    setStep("live");
  };

  const recentre = () => {
    if (point.current) centre.current = point.current;
  };

  // Touch: press where you aim, pull down, push up.
  const pts = useRef<{ t: number; x: number; y: number }[]>([]);
  const held = useRef<[number, number] | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const toAim = (x: number, y: number): [number, number] => {
    const r = board.current!.getBoundingClientRect();
    const s = (BOARD.doubleOut * 1.25) / (r.width / 2);
    return [Math.round((x - r.left - r.width / 2) * s * 1000) / 1000, Math.round(-(y - r.top - r.height / 2) * s * 1000) / 1000];
  };
  const onDown = (e: React.PointerEvent) => {
    if (step !== "touch" || !myTurn) return;
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // Not a pointer the browser tracks: fine without capture.
    }
    pts.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
    const a = toAim(e.clientX, e.clientY);
    held.current = a;
    aimRef.current = a;
    setAim(a);
    send({ t: "g-aim", st: "darts", v: a });
  };
  const onMove = (e: React.PointerEvent) => {
    if (pts.current.length) pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    if (!pts.current.length) return;
    pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const t = readPullPush(pts.current);
    pts.current = [];
    const a = held.current;
    held.current = null;
    if (t && a && myTurn) throwDart(a, t.power, t.wobble);
    else if (myTurn) setLast("Press, pull down, then push up quickly");
  };

  const thrower = d?.players[d.turn]?.name ?? "Someone";
  const status = !d
    ? "Darts 301"
    : d.winner !== null
      ? d.winner === d.me
        ? "You win"
        : `${d.players[d.winner]?.name ?? "Someone"} wins`
      : myTurn
        ? `Your throw, dart ${d.prev ? 1 : d.darts.length + 1} of 3`
        : !view.ownerHere
          ? "Waiting for your Mac"
          : view.sub?.startsWith("Waiting")
            ? view.sub
            : `${thrower} is throwing`;
  const showAim = myTurn && (step === "live" || step === "touch");

  return (
    <section className="pad-play pad-darts">
      <div className="pad-card pad-scorecard">
        <div className="pad-line">{status}</div>
        {d && (
          <>
            <ul className="pad-dscores">
              {d.players.map((p, i) => (
                <li key={i} data-now={(d.winner === null && i === d.turn) || undefined}>
                  <span>{i === d.me ? "You" : p.name}</span>
                  <strong>{p.left}</strong>
                </li>
              ))}
            </ul>
            <div className="pad-turn-darts">
              <span className="pad-turn-label">{d.prev ? (d.prevSeat === d.me ? "Your last turn" : `${d.players[d.prevSeat]?.name ?? "Last"}'s turn`) : "This turn"}</span>
              {[0, 1, 2].map((i) => (
                <span key={i} className="pad-dart-chip" data-empty={!d.darts[i] || undefined}>
                  {d.darts[i] ? (d.darts[i].label === "MISS" ? "Miss" : d.darts[i].label) : "–"}
                </span>
              ))}
              {d.bust && <span className="pad-bust">Bust</span>}
            </div>
          </>
        )}
      </div>

      {step === "start" || step === "asking" ? (
        <div className="pad-card pad-intro">
          <HowTo />
          <button className="pad-btn" disabled={step === "asking"} onClick={() => void start()}>
            {step === "asking" ? "Asking for motion" : "Tap to start"}
          </button>
          <button className="pad-btn-quiet" onClick={() => setStep("touch")}>
            Use touch instead
          </button>
        </div>
      ) : (
        <>
          <div ref={board} className="pad-board" style={{ touchAction: "none" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (pts.current = [])}>
            <Board aim={showAim ? aim : null} darts={d?.darts ?? []} landed={landed} />
            {landed && (
              <div className="pad-callout" key={landed.id} data-big={landed.label === "Bullseye" || landed.label === "Checkout!" || landed.label.startsWith("T") || undefined}>
                {landed.label}
              </div>
            )}
          </div>
          <p className="pad-hint">
            {note ? `${note} ` : ""}
            {!myTurn ? "Wait for your turn." : step === "touch" ? "Press where you aim, pull down, then push up to throw." : "Point at the board, then flick your phone forward to throw."}
          </p>
          {last && myTurn && <p className="pad-sub">{last}</p>}
          <div className="pad-row">
            {step === "live" && (
              <button className="pad-btn-soft" onClick={recentre}>
                Recentre on the bull
              </button>
            )}
            {step === "touch" && (
              <button className="pad-btn-soft" onClick={() => void start()}>
                Try motion
              </button>
            )}
            {step === "live" && (
              <button className="pad-btn-soft" onClick={() => setStep("touch")}>
                Use touch
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** How to hold and throw, drawn. */
function HowTo() {
  return (
    <div className="pad-howto">
      <svg viewBox="0 0 220 120" className="pad-howto-art" aria-hidden="true">
        <circle cx="186" cy="60" r="28" className="pad-howto-board" />
        <circle cx="186" cy="60" r="16" className="pad-howto-ring" />
        <circle cx="186" cy="60" r="3.5" className="pad-howto-bull" />
        <g transform="translate(46 60) rotate(-8)">
          <rect x="-15" y="-30" width="30" height="58" rx="6" className="pad-howto-phone" />
          <rect x="-11" y="-25" width="22" height="46" rx="3" className="pad-howto-screen" />
        </g>
        <path d="M78 60 H146" className="pad-howto-line" />
        <path d="M140 54 L150 60 L140 66" className="pad-howto-arrow" />
        <path d="M28 98 q18 10 36 0" className="pad-howto-flick" />
        <path d="M60 94 l5 4 -6 3" className="pad-howto-arrow" />
      </svg>
      <ol className="pad-steps">
        <li>
          <strong>Hold it like a dart.</strong> Phone upright, screen toward you, its back pointing at the board on your Mac.
        </li>
        <li>
          <strong>Point to aim.</strong> Turn and tip the phone; the cross follows on both screens.
        </li>
        <li>
          <strong>Flick forward to throw.</strong> A quick, firm push. Too soft drops low, too hard flies high.
        </li>
      </ol>
    </div>
  );
}

/** A dartboard with the aim cross and the darts in it. Board units: metres, drawn at 1.25 times the double ring. */
function Board({ aim, darts, landed }: { aim: [number, number] | null; darts: { at: [number, number]; label: string }[]; landed: { at: [number, number]; id: number } | null }) {
  const R = BOARD.doubleOut * 1.25;
  const ring = (r: number) => (r / R) * 100;
  const wedge = (i: number, r0: number, r1: number, cls: string) => {
    const a0 = ((i * 18 - 9) * Math.PI) / 180;
    const a1 = ((i * 18 + 9) * Math.PI) / 180;
    const p = (r: number, a: number) => `${r * Math.sin(a)} ${-r * Math.cos(a)}`;
    return <path key={`${cls}${i}`} d={`M${p(r0, a0)} L${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)} Z`} className={cls} />;
  };
  const inR = ring(BOARD.outerBull);
  const tIn = ring(BOARD.trebleIn);
  const tOut = ring(BOARD.trebleOut);
  const dIn = ring(BOARD.doubleIn);
  const dOut = ring(BOARD.doubleOut);
  return (
    <svg viewBox="-100 -100 200 200" className="pad-svg" aria-label="Dartboard">
      <circle r={100} className="pad-surround" />
      {SEGMENTS.map((_, i) => wedge(i, inR, tIn, i % 2 ? "pad-wedge-a" : "pad-wedge-b"))}
      {SEGMENTS.map((_, i) => wedge(i, tIn, tOut, i % 2 ? "pad-ring-g" : "pad-ring-r"))}
      {SEGMENTS.map((_, i) => wedge(i, tOut, dIn, i % 2 ? "pad-wedge-a" : "pad-wedge-b"))}
      {SEGMENTS.map((_, i) => wedge(i, dIn, dOut, i % 2 ? "pad-ring-g" : "pad-ring-r"))}
      <circle r={inR} className="pad-bull-outer" />
      <circle r={ring(BOARD.bull)} className="pad-bull" />
      {SEGMENTS.map((n, i) => {
        const a = (i * 18 * Math.PI) / 180;
        const r = dOut + 9;
        return (
          <text key={n} x={r * Math.sin(a)} y={-r * Math.cos(a) + 3.5} className="pad-num">
            {n}
          </text>
        );
      })}
      {darts.map((x, i) => {
        const fresh = landed && Math.abs(landed.at[0] - x.at[0]) < 1e-4 && Math.abs(landed.at[1] - x.at[1]) < 1e-4;
        return (
          <g key={`${i}-${x.at[0]}-${x.at[1]}`} transform={`translate(${ring(x.at[0])} ${-ring(x.at[1])})`} className="pad-dart" data-fresh={fresh || undefined}>
            <circle r={3.2} />
            <path d="M0 0 L7 -9 M0 0 L9 -6" />
          </g>
        );
      })}
      {aim && (
        <g transform={`translate(${ring(aim[0])} ${-ring(aim[1])})`} className="pad-aim">
          <circle r={7} />
          <path d="M-12 0 H-4 M4 0 H12 M0 -12 V-4 M0 4 V12" />
        </g>
      )}
    </svg>
  );
}
