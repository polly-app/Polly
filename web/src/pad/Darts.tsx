// Darts on the phone. Hold the phone like you are taking a photo of the board on the Mac (upright,
// screen toward you): where its back points is the aim, and a quick jab toward the board throws.
// "Turn on motion" asks for the phone's motion (iOS needs the tap, and HTTPS) and takes where it
// points as the bull. A meter shows the flick as it happens and where the last throw landed on it;
// a small level shows how far off the bull the aim is. The aim used is the one held just before the
// flick, so the jab itself does not pull it. Without motion (denied, none arriving, or a desktop
// browser) the board takes touch: press where you aim, pull down, flick up.
//
// Every dart at the board lands on this board too, with what it scored, big for a moment, and for
// my own darts how the throw felt.

import { useCallback, useEffect, useRef, useState } from "react";
import { AIM_EVERY_MS, type PadClientMessage, type PadDarts, type PadView } from "../shared/net";
import { BOARD, CLEAN_POWER, SEGMENTS } from "../shared/net/games/darts/board";
import { FLICK_MAX, FLICK_MIN, type MotionSample, PULL_MIN_PX, readFlick, readPullPush } from "../shared/net/games/darts/flick";
import { type Burst, BurstPop, WaitForStart } from "./common";
import { aimFrom, askMotion, Linear, pointing, type Pointing } from "./motion";
import { buzz, type PadEvents } from "./socket";

type Props = { view: PadView; myTurn: boolean; send: (m: PadClientMessage) => void; events: PadEvents };
type Step = "intro" | "asking" | "live" | "touch";

const COOL_MS = 900;
const WINDOW_MS = 400;
/** The aim used for a flick: this long before its peak. */
const AIM_BEFORE_MS = 180;
/** Motion that never came: the board takes touch instead. */
const NO_MOTION_MS = 1500;
const TOUCH_SEEN = "polly.pad.dartsTouch";
const PULL_FULL_PX = 90;

/** The meter runs from a gentle move (0) to the hardest flick (1); a throw's power sits on it here. */
const METER_FROM = FLICK_MIN * 0.4;
const meterOfForward = (f: number): number => Math.max(0, Math.min(1, (f - METER_FROM) / (FLICK_MAX - METER_FROM)));
const meterOfPower = (p: number): number => meterOfForward(FLICK_MIN + p * (FLICK_MAX - FLICK_MIN));
/** The clean zone on the meter (power within the clean band). */
const CLEAN_FROM = meterOfPower(CLEAN_POWER - 0.08);
const CLEAN_TO = meterOfPower(CLEAN_POWER + 0.12);

/** How a throw felt, from its power and wobble (the shared landing: soft drops, hard flies high). */
export function feelWords(power: number, wobble: number): { text: string; good: boolean } {
  const p = power < CLEAN_POWER - 0.2 ? "Too soft, it dropped" : power < CLEAN_POWER - 0.08 ? "A little soft" : power <= CLEAN_POWER + 0.12 ? "Clean throw" : power <= CLEAN_POWER + 0.25 ? "A little hard" : "Too hard, it flew high";
  const side = wobble > 0.45 ? ", shaky" : wobble > 0.25 ? ", a bit sideways" : "";
  return { text: p + side, good: power >= CLEAN_POWER - 0.08 && power <= CLEAN_POWER + 0.12 && wobble <= 0.25 };
}

const SCORE_WORDS: Record<string, string> = { BULL: "Bullseye", "25": "Outer bull", MISS: "Missed the board" };
export function landedWords(label: string): string {
  if (SCORE_WORDS[label]) return SCORE_WORDS[label];
  if (label.startsWith("T")) return `Treble ${label.slice(1)}`;
  if (label.startsWith("D")) return `Double ${label.slice(1)}`;
  return `Single ${label}`;
}
const pointsOf = (label: string): number => (label === "BULL" ? 50 : label === "25" ? 25 : label === "MISS" ? 0 : label.startsWith("T") ? 3 * Number(label.slice(1)) : label.startsWith("D") ? 2 * Number(label.slice(1)) : Number(label) || 0);

const seen = (k: string) => {
  try {
    return localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
};
const markSeen = (k: string) => {
  try {
    localStorage.setItem(k, "1");
  } catch {
    // Shown again next time.
  }
};

export function Darts({ view, myTurn, send, events }: Props) {
  const d = view.d?.k === "darts" ? view.d : null;
  const lobby = view.phase === "lobby";
  const [step, setStep] = useState<Step>("intro");
  const [note, setNote] = useState<string | null>(null);
  const [aim, setAim] = useState<[number, number]>([0, 0]);
  const [feel, setFeel] = useState<{ text: string; good: boolean; power: number } | null>(null);
  const [burst, setBurst] = useState<Burst | null>(null);
  const [fresh, setFresh] = useState<{ at: [number, number]; id: number } | null>(null);
  const [touchDemo, setTouchDemo] = useState(() => !seen(TOUCH_SEEN));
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
  /** The live flick, 0..1 of the meter, eased down; drawn straight into the meter's style. */
  const flick = useRef(0);
  const meter = useRef<HTMLDivElement>(null);
  const myFeel = useRef<{ text: string; good: boolean; power: number } | null>(null);
  const latest = useRef<PadDarts | null>(d);
  latest.current = d;

  const throwDart = useCallback(
    (a: [number, number], power: number, wobble: number) => {
      send({ t: "g-act", st: "darts", a: { k: "throw", aim: a, power, wobble } });
      const f = { ...feelWords(power, wobble), power };
      myFeel.current = f;
      setFeel(f);
      buzz(15);
    },
    [send],
  );

  // Where darts land: the dart flies in, then what it scored.
  useEffect(
    () =>
      events.on(({ st, ev }) => {
        if (st !== "darts" || ev.k !== "dart") return;
        const e = ev as { at: [number, number]; label: string; seat: number; bust: boolean; win: boolean };
        const id = performance.now();
        setFresh({ at: e.at, id });
        const live = latest.current;
        const mine = !!live && e.seat === live.me;
        const who = mine ? "" : `${live?.players[e.seat]?.name ?? "Someone"}: `;
        const pts = pointsOf(e.label);
        const big = e.win || e.label === "BULL" || e.label.startsWith("T");
        const title = e.win ? "Checkout!" : e.bust ? "Bust" : `${who}${pts}`;
        const sub = e.win ? undefined : e.bust ? "Over the score: this turn counts nothing" : landedWords(e.label);
        const f = mine ? myFeel.current : null;
        myFeel.current = null;
        setBurst({ id, title, sub: f && !e.win && !e.bust ? `${sub} · ${f.text}` : sub, big });
        buzz(e.win ? [30, 60, 30] : big ? [20, 40, 20] : 25);
      }),
    [events],
  );
  // The meter: eased every frame from the live flick.
  useEffect(() => {
    if (step !== "live") return;
    let raf = 0;
    let shown = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const want = flick.current;
      shown = want > shown ? want : shown + (want - shown) * 0.12;
      flick.current *= 0.9;
      meter.current?.style.setProperty("--flick", shown.toFixed(3));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step]);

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
      got = true;
      const now = performance.now();
      const buf = samples.current;
      const p = point.current;
      buf.push({ t: now, ax: acc[0], ay: acc[1], az: acc[2], beta: p?.pitch ?? 0, gamma: p?.yaw ?? 0 });
      while (buf.length && now - buf[0].t > WINDOW_MS) buf.shift();
      const fwd = (m: MotionSample) => Math.max(-m.az, m.ay);
      const f = fwd(buf[buf.length - 1]);
      flick.current = Math.max(flick.current, meterOfForward(f));
      if (!turnRef.current || now < cool.current) return;
      // Read the flick once its peak has passed, so the whole push counts toward its power.
      let peak = 0;
      for (const m of buf) peak = Math.max(peak, fwd(m));
      if (f > peak * 0.6) return;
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
      setNote("This phone isn't sending motion, so it's touch for now.");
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
      setNote(window.isSecureContext ? "Motion wasn't allowed, so it's touch for now. To use motion, reload this page and tap Allow." : "Motion needs a secure page, so it's touch here.");
      return;
    }
    centre.current = null;
    setStep("live");
  };

  const recentre = () => {
    if (point.current) centre.current = point.current;
    buzz(10);
  };

  // Touch: press where you aim, pull down, flick up.
  const pts = useRef<{ t: number; x: number; y: number }[]>([]);
  const held = useRef<[number, number] | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState<{ x: number; y: number; k: number } | null>(null);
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
    setTouchDemo(false);
    const r = board.current!.getBoundingClientRect();
    setPull({ x: e.clientX - r.left, y: e.clientY - r.top, k: 0 });
    send({ t: "g-aim", st: "darts", v: a });
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pts.current;
    if (!p.length) return;
    p.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const low = Math.max(...p.map((q) => q.y));
    setPull((was) => (was ? { ...was, k: Math.max(0, Math.min(1, (low - p[0].y) / PULL_FULL_PX)) } : was));
  };
  const onUp = (e: React.PointerEvent) => {
    const p = pts.current;
    if (!p.length) return;
    p.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const t = readPullPush(p);
    const pulled = Math.max(...p.map((q) => q.y)) - p[0].y;
    pts.current = [];
    setPull(null);
    const a = held.current;
    held.current = null;
    if (t && a && myTurn) {
      markSeen(TOUCH_SEEN);
      throwDart(a, t.power, t.wobble);
    } else if (myTurn) setNote(pulled < PULL_MIN_PX ? "Pull down further before you flick up." : "Flick up faster as you let go.");
  };

  const thrower = d?.players[d.turn]?.name ?? "Someone";
  const status = !d
    ? "Darts 301"
    : d.winner !== null
      ? d.winner === d.me
        ? "You win!"
        : `${d.players[d.winner]?.name ?? "Someone"} wins`
      : myTurn
        ? `Your throw · dart ${d.prev ? 1 : d.darts.length + 1} of 3`
        : !view.ownerHere
          ? "Waiting for your Mac"
          : `${thrower} is throwing`;
  const aiming = myTurn && (step === "live" || step === "touch");
  const ready = step === "live" || step === "touch";

  return (
    <section className="pad-play pad-darts">
      {lobby ? (
        <WaitForStart game="Darts 301" count={d?.players.length ?? null} />
      ) : (
        <ScoreStrip d={d} status={status} />
      )}

      {!ready ? (
        <div className="pad-card pad-howto pad-enter">
          <div className="pad-kicker">How to throw with your phone</div>
          <HowToTiles />
          <p className="pad-copy pad-permission">Your phone will ask to use Motion &amp; Orientation. Tap Allow, so the phone can tell where it points.</p>
          <button className="pad-btn" disabled={step === "asking"} onClick={() => void start()}>
            {step === "asking" ? "Waiting for your answer…" : "Turn on motion"}
          </button>
          <button className="pad-btn-quiet" onClick={() => setStep("touch")}>
            Use touch instead
          </button>
        </div>
      ) : (
        <>
          <div
            ref={board}
            className="pad-board"
            data-off={!aiming || undefined}
            style={{ touchAction: "none" }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => {
              pts.current = [];
              setPull(null);
            }}
          >
            <Board aim={aiming ? aim : null} darts={d?.darts ?? []} fresh={fresh} />
            {step === "touch" && touchDemo && myTurn && <TouchDemo />}
            {pull && (
              <div className="pad-pull" style={{ left: pull.x, top: pull.y }}>
                <span className="pad-pull-bar">
                  <i style={{ height: `${pull.k * 100}%` }} />
                </span>
                <span className="pad-pull-text">{pull.k < 0.34 ? "Pull down" : "Now flick up"}</span>
              </div>
            )}
            <BurstPop burst={burst} />
          </div>

          {step === "live" && (
            <div className="pad-card pad-dock">
              <div ref={meter} className="pad-meter" aria-label="Flick strength" style={{ ["--z0" as string]: CLEAN_FROM, ["--z1" as string]: CLEAN_TO }}>
                <div className="pad-meter-head">
                  <span>Flick</span>
                  <span className="pad-meter-legend">
                    <i data-z="soft">soft</i>
                    <i data-z="clean">clean</i>
                    <i data-z="hard">hard</i>
                  </span>
                </div>
                <div className="pad-meter-track">
                  <div className="pad-meter-zone" />
                  <div className="pad-meter-fill" />
                  {feel && <div className="pad-meter-mark" style={{ left: `${meterOfPower(feel.power) * 100}%` }} data-good={feel.good || undefined} />}
                </div>
              </div>
              <Level aim={aim} />
            </div>
          )}

          <p className="pad-hint">
            {note ? <span className="pad-note">{note} </span> : null}
            {!myTurn
              ? lobby
                ? "Point around to try it. Throws count once the game starts."
                : "Wait for your turn. The darts land here as they're thrown."
              : step === "touch"
                ? "Press where you want to hit, pull down, then flick up and let go."
                : "Point the back of your phone at the board, then jab it forward and stop, like throwing a dart."}
          </p>
          <div className="pad-row">
            {step === "live" && (
              <button className="pad-btn-soft" onClick={recentre}>
                Point at the bull, then tap to recentre
              </button>
            )}
            {step === "touch" && (
              <button className="pad-btn-soft" onClick={() => void start()}>
                Turn on motion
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

function ScoreStrip({ d, status }: { d: PadDarts | null; status: string }) {
  return (
    <div className="pad-card pad-scorecard pad-enter">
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
  );
}

/** How far the aim is off the bull, as a small spirit level. */
function Level({ aim }: { aim: [number, number] }) {
  const r = 0.2;
  const x = Math.max(-1, Math.min(1, aim[0] / r));
  const y = Math.max(-1, Math.min(1, aim[1] / r));
  const off = Math.hypot(aim[0], aim[1]);
  return (
    <div className="pad-level" aria-label="Aim">
      <div className="pad-level-dial">
        <i className="pad-level-cross" />
        <b style={{ transform: `translate(${x * 18}px, ${-y * 18}px)` }} data-on={off < 0.016 || undefined} />
      </div>
      <span>{off < 0.016 ? "On the bull" : `${Math.round(off * 100)} cm off`}</span>
    </div>
  );
}

/** The three moves, each a short loop: hold it like a photo, point to aim, jab to throw. */
function HowToTiles() {
  return (
    <ol className="pad-tiles">
      <li className="pad-tile">
        <svg viewBox="0 0 120 96" className="pad-tile-art" aria-hidden="true">
          <g className="pad-art-board-far">
            <circle cx="60" cy="16" r="11" />
            <circle cx="60" cy="16" r="6" className="pad-art-board-ring" />
            <circle cx="60" cy="16" r="1.8" className="pad-art-board-bull" />
          </g>
          <path d="M60 30 V54" className="pad-art-sight" />
          <g className="pad-art-hold">
            <rect x="44" y="52" width="32" height="40" rx="6" className="pad-art-phone" />
            <rect x="47.5" y="56" width="25" height="32" rx="3" className="pad-art-phone-screen" />
            <path d="M60 64 V80 M52 72 H68" className="pad-art-phone-cross" />
          </g>
        </svg>
        <div>
          <strong>Hold it like a photo</strong>
          <span>Phone upright, screen facing you, as if taking a picture of the board on your Mac.</span>
        </div>
      </li>
      <li className="pad-tile">
        <svg viewBox="0 0 120 96" className="pad-tile-art" aria-hidden="true">
          <g className="pad-art-board-far">
            <circle cx="60" cy="22" r="18" />
            <circle cx="60" cy="22" r="10" className="pad-art-board-ring" />
            <circle cx="60" cy="22" r="2.4" className="pad-art-board-bull" />
          </g>
          <g className="pad-art-point-cross">
            <circle cx="60" cy="22" r="4.5" />
            <path d="M52 22 H56 M64 22 H68 M60 14 V18 M60 26 V30" />
          </g>
          <g className="pad-art-point-phone">
            <rect x="46" y="54" width="28" height="38" rx="6" className="pad-art-phone" />
            <rect x="49" y="58" width="22" height="30" rx="3" className="pad-art-phone-screen" />
          </g>
        </svg>
        <div>
          <strong>Point to aim</strong>
          <span>Turn and tip the phone a little. The ring moves on your phone and on the Mac.</span>
        </div>
      </li>
      <li className="pad-tile">
        <svg viewBox="0 0 120 96" className="pad-tile-art" aria-hidden="true">
          <g className="pad-art-board-far">
            <circle cx="60" cy="16" r="11" />
            <circle cx="60" cy="16" r="6" className="pad-art-board-ring" />
            <circle cx="60" cy="16" r="1.8" className="pad-art-board-bull" />
          </g>
          <path d="M60 52 L60 20" className="pad-art-dart-path" />
          <g className="pad-art-dart">
            <path d="M60 20 L60 30" />
            <path d="M57 30 L60 34 L63 30" />
          </g>
          <g className="pad-art-jab">
            <rect x="44" y="52" width="32" height="40" rx="6" className="pad-art-phone" />
            <rect x="47.5" y="56" width="25" height="32" rx="3" className="pad-art-phone-screen" />
          </g>
          <g className="pad-art-power">
            <rect x="96" y="34" width="8" height="54" rx="4" className="pad-art-power-track" />
            <rect x="96" y="34" width="8" height="54" rx="4" className="pad-art-power-fill" />
          </g>
        </svg>
        <div>
          <strong>Jab forward to throw</strong>
          <span>A quick push toward the board, then stop. Firm and short: too soft drops low, too hard flies high.</span>
        </div>
      </li>
      <li className="pad-tile pad-tile-alt">
        <svg viewBox="0 0 120 96" className="pad-tile-art" aria-hidden="true">
          <TouchArt />
        </svg>
        <div>
          <strong>Or use touch</strong>
          <span>Press on the board where you want to hit, pull down, then flick up and let go.</span>
        </div>
      </li>
    </ol>
  );
}

/** A finger pressing on a board, pulling down and flicking up; the dart lands where it pressed. */
function TouchArt() {
  return (
    <>
      <g className="pad-art-board-near">
        <circle cx="60" cy="44" r="34" />
        <circle cx="60" cy="44" r="21" className="pad-art-board-ring" />
        <circle cx="60" cy="44" r="4" className="pad-art-board-bull" />
      </g>
      <circle cx="70" cy="30" r="3" className="pad-art-touch-hit" />
      <g className="pad-art-finger">
        <circle cx="70" cy="30" r="9" />
      </g>
      <circle cx="70" cy="30" r="9" className="pad-art-ripple" />
    </>
  );
}

/** The touch how-to over the board until the first touch throw. */
function TouchDemo() {
  return (
    <div className="pad-touchdemo" aria-hidden="true">
      <svg viewBox="0 0 120 96">
        <g className="pad-art-finger pad-art-finger-big">
          <circle cx="70" cy="30" r="9" />
        </g>
        <circle cx="70" cy="30" r="9" className="pad-art-ripple" />
      </svg>
      <span>Press, pull down, flick up</span>
    </div>
  );
}

/** A dartboard with the aim ring and the darts in it. Board units: metres, drawn at 1.25 times the double ring. */
function Board({ aim, darts, fresh }: { aim: [number, number] | null; darts: { at: [number, number]; label: string }[]; fresh: { at: [number, number]; id: number } | null }) {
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
      <defs>
        <radialGradient id="pad-board-light" cx="0.38" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </radialGradient>
      </defs>
      <circle r={100} className="pad-surround" />
      <circle r={dOut + 1.4} className="pad-wire" />
      {SEGMENTS.map((_, i) => wedge(i, inR, tIn, i % 2 ? "pad-wedge-a" : "pad-wedge-b"))}
      {SEGMENTS.map((_, i) => wedge(i, tIn, tOut, i % 2 ? "pad-ring-g" : "pad-ring-r"))}
      {SEGMENTS.map((_, i) => wedge(i, tOut, dIn, i % 2 ? "pad-wedge-a" : "pad-wedge-b"))}
      {SEGMENTS.map((_, i) => wedge(i, dIn, dOut, i % 2 ? "pad-ring-g" : "pad-ring-r"))}
      <circle r={inR} className="pad-bull-outer" />
      <circle r={ring(BOARD.bull)} className="pad-bull" />
      <circle r={100} fill="url(#pad-board-light)" pointerEvents="none" />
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
        const isFresh = !!fresh && Math.abs(fresh.at[0] - x.at[0]) < 1e-4 && Math.abs(fresh.at[1] - x.at[1]) < 1e-4;
        return (
          <g key={`${i}-${x.at[0]}-${x.at[1]}${isFresh ? `-${fresh!.id}` : ""}`} transform={`translate(${ring(x.at[0])} ${-ring(x.at[1])})`}>
            {isFresh && <circle r={4} className="pad-dart-ring" />}
            <g className="pad-dart" data-fresh={isFresh || undefined}>
              <path d="M0 0 L9 -11" className="pad-dart-barrel" />
              <path d="M9 -11 L16 -12 L11 -16 Z M9 -11 L15 -6 L13 -12 Z" className="pad-dart-flight" />
              <circle r={2.2} className="pad-dart-tip" />
            </g>
          </g>
        );
      })}
      {aim && (
        <g transform={`translate(${ring(aim[0])} ${-ring(aim[1])})`} className="pad-aim">
          <circle r={8} />
          <path d="M-14 0 H-5 M5 0 H14 M0 -14 V-5 M0 5 V14" />
        </g>
      )}
    </svg>
  );
}
