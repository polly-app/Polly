// The darts HUD (games/darts): a card with the scores, this turn's darts and how to throw, and on my
// turn without a phone the mouse throw over the whole window:
//
//   move the mouse        aim: the cross follows, with a little sway, as a hand has
//   press, pull down      draw the dart back (the dart in view draws back with it)
//   flick up and let go   throw: the flick's speed is the power (soft drops low, hard flies high),
//                         sideways drift is wobble (`readPullPush`, the same rules as the phone)
//
// The aim goes to the room at most ten times a second, so the others see the cross move. After each
// throw: how it felt, and what the dart scored, big for a moment.

import { useEffect, useMemo, useRef, useState } from "react";
import "./darts.css";
import type { DartsView } from "../../../shared/net";
import { readPullPush } from "../../../shared/net/games/darts/flick";
import { clampAim } from "../../../shared/net/games/darts/rules";
import { sendGame } from "../gameStore";
import { primeSound } from "../sound";
import type { HudProps } from "../types";
import { AimThrottle, myAim, pointerToBoard, setMyAim } from "./aim";
import { dartsLocal, feelOf, useDartsLocal } from "./local";

type Pt = { t: number; x: number; y: number };

const SEEN_KEY = "polly.darts.thrown";
/** Pulling down this far draws the dart all the way back. */
const PULL_FULL_PX = 90;

/** A hand's sway on the aim (metres on the board), a few millimetres, never still. */
export function sway(t: number): [number, number] {
  return [0.0045 * Math.sin(t * 1.3) + 0.0025 * Math.sin(t * 2.9 + 1.1), 0.004 * Math.sin(t * 1.7 + 2.0) + 0.002 * Math.sin(t * 3.4)];
}

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The mouse throw over the whole window while it is my turn. */
function ThrowPad() {
  const throttle = useMemo(() => new AimThrottle((v) => void sendGame({ t: "g-aim", st: "darts", v })), []);
  const pts = useRef<Pt[] | null>(null);
  const base = useRef<[number, number] | null>(myAim() ?? [0, 0.02]);
  const [tip, setTip] = useState<string | null>(null);
  const [ghost, setGhost] = useState(() => !seen());
  const [gauge, setGauge] = useState<{ x: number; y: number; pull: number } | null>(null);

  useEffect(() => () => throttle.stop(), [throttle]);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(null), 2600);
    return () => clearTimeout(t);
  }, [tip]);
  useEffect(() => () => dartsLocal.set({ pull: 0 }), []);

  // The sway: the cross drifts a little around where I point, every frame.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const b = base.current;
      if (b) {
        const [sx, sy] = sway(performance.now() / 1000);
        const a: [number, number] = [clampAim(b[0] + sx), clampAim(b[1] + sy)];
        setMyAim(a);
        throttle.push(a);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [throttle]);

  const aimAt = (e: React.PointerEvent) => {
    const a = pointerToBoard(e.clientX, e.clientY);
    if (a) base.current = a;
  };
  return (
    <div
      className="dt-capture"
      onPointerMove={(e) => {
        const p = pts.current;
        if (!p) return aimAt(e);
        p.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        const pull = Math.max(0, Math.min(1, (Math.max(...p.map((q) => q.y)) - p[0].y) / PULL_FULL_PX));
        const back = Math.max(0, Math.min(1, (e.clientY - p[0].y) / PULL_FULL_PX));
        dartsLocal.set({ pull: back });
        setGauge({ x: p[0].x, y: p[0].y, pull });
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        primeSound();
        e.currentTarget.setPointerCapture(e.pointerId);
        aimAt(e);
        pts.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
        setTip(null);
      }}
      onPointerUp={(e) => {
        const p = pts.current;
        pts.current = null;
        setGauge(null);
        dartsLocal.set({ pull: 0 });
        if (!p) return;
        p.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        const r = readPullPush(p);
        const aim = myAim();
        if (!r || !aim) {
          const pulled = Math.max(...p.map((q) => q.y)) - p[0].y;
          return setTip(pulled < 30 ? "Pull down first, then flick up" : "Flick up quickly as you let go");
        }
        if (ghost) {
          setGhost(false);
          try {
            localStorage.setItem(SEEN_KEY, "1");
          } catch {
            // Shown again next time.
          }
        }
        dartsLocal.set({ feel: { ...feelOf(r.power, r.wobble), id: performance.now() } });
        sendGame({ t: "g-act", st: "darts", a: { k: "throw", aim, power: r.power, wobble: r.wobble } });
      }}
      onPointerCancel={() => {
        pts.current = null;
        setGauge(null);
        dartsLocal.set({ pull: 0 });
      }}
    >
      {gauge && (
        <div className="dt-gauge" style={{ left: gauge.x + 26, top: gauge.y - 10 }}>
          <span className="dt-gauge-bar">
            <i style={{ height: `${gauge.pull * 100}%` }} />
          </span>
          <span className="dt-gauge-text">{gauge.pull < 0.33 ? "Pull down" : "Now flick up"}</span>
        </div>
      )}
      {ghost && !gauge && (
        <div className="dt-ghost" aria-hidden="true">
          <div className="dt-ghost-hand" />
          <span className="dt-ghost-text">Press, pull down, flick up</span>
        </div>
      )}
      {tip && <div className="dt-tip">{tip}</div>}
    </div>
  );
}

const SCORE_WORDS: Record<string, string> = { BULL: "Bullseye", "25": "Outer bull", MISS: "Missed the board" };
function landedWords(label: string): string {
  if (SCORE_WORDS[label]) return SCORE_WORDS[label];
  if (label.startsWith("T")) return `Treble ${label.slice(1)}`;
  if (label.startsWith("D")) return `Double ${label.slice(1)}`;
  return `Single ${label}`;
}

function LandedPop() {
  const { landed, feel } = useDartsLocal();
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!landed) return;
    setShown(landed.id);
    const t = setTimeout(() => setShown((x) => (x === landed.id ? null : x)), 1800);
    return () => clearTimeout(t);
  }, [landed]);
  if (!landed || shown !== landed.id) return null;
  const big = landed.points >= 50 || landed.label.startsWith("T") || landed.win;
  return (
    <div className="dt-pop" data-big={big || undefined} key={landed.id} aria-live="polite">
      <strong>{landed.win ? "Checkout!" : landed.bust ? "Bust" : landed.points ? `${landed.points}` : "0"}</strong>
      <span>{landed.bust ? "Over the score: the turn counts nothing" : landedWords(landed.label)}</span>
      {feel && !landed.win && <em data-tone={feel.tone}>{feel.text}</em>}
    </div>
  );
}

export function DartsHud({ view, me }: HudProps) {
  const g = view.game as DartsView | null;
  if (!g) return null;
  const names = view.seats.map((s) => (s.kind === "person" && s.id === me ? "You" : s.name));
  const over = view.phase === "over" || g.winner !== null;
  const thrower = view.seats[g.turn];
  const myTurn = !over && view.phase === "playing" && thrower?.kind === "person" && thrower.id === me;
  const pad = view.pads.includes(me);
  const darts = g.darts.length ? g.darts : (g.prev?.darts ?? []);
  const showPrev = !g.darts.length && !!g.prev;
  const status = over
    ? g.winner !== null
      ? `${names[g.winner]} ${names[g.winner] === "You" ? "win" : "wins"}${g.best !== null ? `, checkout ${g.best}` : ""}`
      : "Game over"
    : myTurn
      ? `Your throw · dart ${g.darts.length + 1} of 3`
      : `${names[g.turn] ?? "Someone"} is throwing`;
  return (
    <>
      {myTurn && !pad && <ThrowPad />}
      <LandedPop />
      <div className="gm-card dt-card" aria-live="polite">
        <span className="gm-kicker">Darts 301 · down to zero</span>
        <ul className="dt-scores">
          {names.map((n, i) => (
            <li key={i} data-now={(!over && i === g.turn) || undefined} data-won={(over && i === g.winner) || undefined}>
              <span className="dt-name">{n}</span>
              <span className="dt-left">{g.scores[i]}</span>
            </li>
          ))}
        </ul>
        <div className="dt-turn">
          <span className="dt-turn-label">{showPrev ? "Last turn" : "This turn"}</span>
          {[0, 1, 2].map((i) => (
            <span key={i} className="dt-dart" data-empty={!darts[i] || undefined}>
              {darts[i] ? (darts[i].label === "MISS" ? "Miss" : darts[i].label) : "–"}
            </span>
          ))}
          {(showPrev ? g.prev?.bust : g.bust && g.darts.length > 0) && <span className="dt-bust">Bust</span>}
        </div>
        <strong className="dt-status">{status}</strong>
        {myTurn &&
          (pad ? (
            <p className="dt-hint">Throw with your phone: tilt to aim, flick it forward.</p>
          ) : (
            <ol className="dt-steps">
              <li>
                <b>Aim</b> Move the mouse. The ring on the board sways a little, like a hand.
              </li>
              <li>
                <b>Draw back</b> Press and pull down.
              </li>
              <li>
                <b>Throw</b> Flick up and let go. Too soft drops low, too hard flies high.
              </li>
            </ol>
          ))}
        {!over && !myTurn && <p className="dt-hint">Exactly zero wins. Going under is a bust.</p>}
      </div>
    </>
  );
}
