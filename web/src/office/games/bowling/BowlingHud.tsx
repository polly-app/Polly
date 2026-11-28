// The bowling HUD (games/bowling): the scorecard along the top (every bowler's frames, marks and
// running totals, the frame in play tinted), a card with whose ball it is and how to bowl, and on my
// turn without a phone the swipe over the whole window:
//
//   drag sideways (or ← →, A D)   choose where to stand; the bowler side-steps with the ball
//   press and swipe up             bowl: the swipe's speed is the ball's, its slant the aim,
//                                  its bow the hook (the same reader as the phone's)
//
// While swiping, a meter shows the ball's speed and hook and the lane's guide turns with the aim.
// Until the first ball, a ghost hand shows the swipe. After each ball, a big result: Strike, Spare,
// Gutter, or the pins down.

import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import "./bowling.css";
import { AIM_EVERY_MS, type BowlingView, type StationView } from "../../../shared/net";
import { sheet } from "../../../shared/net/games/bowling/score";
import { readSwipe, SWIPE_MIN_SHARE, type SwipePoint } from "../../../shared/net/games/bowling/swipe";
import { ROLL_LIMITS } from "../../../shared/net/games/bowling/sim";
import { mySeat, sendGame } from "../gameStore";
import { primeSound } from "../sound";
import type { HudProps } from "../types";
import { bowlingLocal, useBowlingLocal } from "./local";

/** The ball's x on a layer `w` wide for a stand (kept for the pad's drag maths and tests). */
export const ballXFor = (stand: number, w: number): number => ((stand / ROLL_LIMITS.stand + 1) / 2) * w;

const TRAIL_MS = 700;
const SEEN_KEY = "polly.bowling.swiped";
/** A sideways drag across the whole window moves the stand this many times its range. */
const SIDE_GAIN = 1.5;
const KEY_STEP = 0.045;
const RESULT_MS = 2200;

const mph = (ms: number) => Math.round(ms * 2.237);
const clampStand = (s: number) => Math.max(-ROLL_LIMITS.stand, Math.min(ROLL_LIMITS.stand, Math.round(s * 1000) / 1000));

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Shown again next time.
  }
}

function SwipeLayer({ send }: { send: HudProps["send"] }) {
  const box = useRef<HTMLDivElement>(null);
  const pts = useRef<SwipePoint[]>([]);
  const mode = useRef<"none" | "wait" | "side" | "swipe">("none");
  const startStand = useRef(0);
  const lastAim = useRef(0);
  const [trail, setTrail] = useState<{ d: string; id: number; live: boolean } | null>(null);
  const trailId = useRef(0);
  const [meter, setMeter] = useState<{ speed: number; curve: number; x: number; y: number } | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const [ghost, setGhost] = useState(() => !seen());

  const size = () => ({ w: box.current?.clientWidth || 1, h: box.current?.clientHeight || 1 });
  const aim = (s: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastAim.current < AIM_EVERY_MS) return;
    lastAim.current = now;
    sendGame({ t: "g-aim", st: "bowling", v: [s, 0] });
  };
  const setStand = (s: number) => {
    bowlingLocal.set({ stand: clampStand(s) });
    aim(clampStand(s));
  };

  // ← → and A D move the stand.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      const d = e.code === "ArrowLeft" || e.code === "KeyA" ? -1 : e.code === "ArrowRight" || e.code === "KeyD" ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      setStand(bowlingLocal.get().stand + d * KEY_STEP);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(null), 2600);
    return () => clearTimeout(t);
  }, [tip]);
  useEffect(() => {
    if (!trail || trail.live) return;
    const t = setTimeout(() => setTrail((x) => (x?.id === trail.id ? null : x)), TRAIL_MS);
    return () => clearTimeout(t);
  }, [trail]);
  useEffect(() => () => bowlingLocal.set({ preview: null }), []);

  const point = (e: ReactPointerEvent): SwipePoint => {
    const r = box.current!.getBoundingClientRect();
    return { t: performance.now(), x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const path = (list: SwipePoint[]) => `M ${list.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L ")}`;

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    primeSound();
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current = [point(e)];
    mode.current = "wait";
    startStand.current = bowlingLocal.get().stand;
    setTip(null);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode.current === "none") return;
    const p = point(e);
    pts.current.push(p);
    const a = pts.current[0];
    const dx = p.x - a.x;
    const dy = p.y - a.y;
    if (mode.current === "wait" && Math.hypot(dx, dy) > 10) mode.current = Math.abs(dx) > Math.abs(dy) * 1.2 ? "side" : dy < 0 ? "swipe" : "wait";
    const { w, h } = size();
    if (mode.current === "side") {
      setStand(startStand.current + (dx / w) * 2 * ROLL_LIMITS.stand * SIDE_GAIN);
      return;
    }
    if (mode.current !== "swipe") return;
    trailId.current += 1;
    setTrail({ d: path(pts.current), id: trailId.current, live: true });
    // The meter reads the swipe so far as if let go now.
    const s = pts.current.length >= 3 ? readSwipe(pts.current, { w, h }) : null;
    if (s) {
      bowlingLocal.set({ preview: s });
      setMeter({ speed: s.speed, curve: s.curve, x: p.x, y: p.y });
    } else setMeter(null);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const m = mode.current;
    mode.current = "none";
    if (m === "none") return;
    pts.current.push(point(e));
    const list = pts.current;
    pts.current = [];
    setMeter(null);
    bowlingLocal.set({ preview: null });
    if (m === "side") return aim(bowlingLocal.get().stand, true);
    if (m === "wait") return setTip("Press, then swipe up to bowl. Drag sideways to move.");
    const { w, h } = size();
    const rise = list[0].y - list[list.length - 1].y;
    const swipe = rise >= SWIPE_MIN_SHARE * h ? readSwipe(list, { w, h }) : null;
    trailId.current += 1;
    setTrail({ d: path(list), id: trailId.current, live: false });
    if (!swipe) return setTip(rise < SWIPE_MIN_SHARE * h ? "Swipe further up the screen to bowl." : "Keep moving as you let go: a swipe, not a drag.");
    if (ghost) {
      setGhost(false);
      markSeen();
    }
    send({ k: "throw", input: { stand: bowlingLocal.get().stand, ...swipe } });
  };

  return (
    <div ref={box} className="bw-swipe" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {trail && (
        <svg className="bw-trail" data-live={trail.live || undefined} key={trail.live ? "live" : trail.id} aria-hidden="true">
          <path d={trail.d} />
        </svg>
      )}
      {ghost && !trail && (
        <div className="bw-ghost" aria-hidden="true">
          <div className="bw-ghost-path" />
          <div className="bw-ghost-hand" />
          <span className="bw-ghost-text">Swipe up to bowl</span>
        </div>
      )}
      {meter && (
        <div className="bw-meter" style={{ left: meter.x + 18, top: meter.y - 20 }}>
          <span className="bw-meter-speed">{mph(meter.speed)} mph</span>
          <span className="bw-meter-bar">
            <i style={{ width: `${((meter.speed - ROLL_LIMITS.speedMin) / (ROLL_LIMITS.speedMax - ROLL_LIMITS.speedMin)) * 100}%` }} />
          </span>
          <span className="bw-meter-hook">{Math.abs(meter.curve) < 0.15 ? "Straight" : `Hook ${meter.curve < 0 ? "left" : "right"}`}</span>
        </div>
      )}
      {tip && <div className="bw-tip">{tip}</div>}
    </div>
  );
}

/** The scorecard: one row per bowler, a box per frame. */
function ScoreCard({ view, g, me }: { view: StationView; g: BowlingView; me: string }) {
  const over = view.phase === "over" || g.done;
  const rows = g.rolls.map((r, i) => ({ s: sheet(r, g.frames), i }));
  const seat = mySeat(view, me);
  const cols = { gridTemplateColumns: `52px repeat(${g.frames - 1}, 1fr) 1.45fr 44px` };
  return (
    <div className="bw-sheet" role="table" aria-label="Scorecard" data-short={g.frames < 10 || undefined}>
      <div className="bw-sheet-row is-head" role="row" style={cols}>
        <span className="bw-sheet-name" />
        {Array.from({ length: g.frames }, (_, f) => (
          <span key={f} className="bw-sheet-frame" data-last={f === g.frames - 1 || undefined} data-now={(!over && f === g.frame) || undefined}>
            {f + 1}
          </span>
        ))}
        <span className="bw-sheet-total">Total</span>
      </div>
      {rows.map(({ s, i }) => {
        const up = !over && i === g.turn;
        return (
          <div key={i} className="bw-sheet-row" role="row" data-up={up || undefined} style={cols}>
            <span className="bw-sheet-name">{i === seat ? "You" : (view.seats[i]?.name ?? `Player ${i + 1}`)}</span>
            {Array.from({ length: g.frames }, (_, f) => {
              const marks = s.marks[f] ?? [];
              const boxes = f === g.frames - 1 ? 3 : 2;
              const placed: (string | null)[] = Array(boxes).fill(null);
              if (f < g.frames - 1 && marks[0] === "X") placed[boxes - 1] = "X";
              else marks.forEach((m, k) => (placed[k] = m));
              const t = s.totals[f];
              return (
                <span key={f} className="bw-sheet-frame" data-last={f === g.frames - 1 || undefined} data-now={(up && f === g.frame) || undefined}>
                  <span className="bw-sheet-marks">
                    {placed.map((m, k) => (
                      <i key={k} data-strong={m === "X" || m === "/" || undefined}>
                        {m ?? ""}
                      </i>
                    ))}
                  </span>
                  <span className="bw-sheet-run">{t ?? ""}</span>
                </span>
              );
            })}
            <span className="bw-sheet-total">{s.total}</span>
          </div>
        );
      })}
    </div>
  );
}

function ResultBanner() {
  const { result } = useBowlingLocal();
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!result) return;
    setShown(result.id);
    const t = setTimeout(() => setShown((x) => (x === result.id ? null : x)), RESULT_MS);
    return () => clearTimeout(t);
  }, [result]);
  if (!result || shown !== result.id) return null;
  const big = result.callout === "Strike" || result.callout === "Spare";
  const text = result.callout === "Gutter" ? "Gutter ball" : result.callout === "Split" ? `Split · ${result.down} down` : (result.callout ?? (result.down === 0 ? "No pins" : result.down === 1 ? "1 pin" : `${result.down} pins`));
  return (
    <div className="bw-result" data-big={big || undefined} key={result.id} aria-live="polite">
      <strong>{big ? `${text}!` : text}</strong>
      {result.callout === "Split" || (!big && result.callout !== "Gutter" && result.standing !== 0 && result.down > 0) ? <span>{10 - countLeft(result.standing)} down, {countLeft(result.standing)} standing</span> : null}
    </div>
  );
}
const countLeft = (mask: number) => {
  let n = 0;
  for (let i = 0; i < 10; i++) if (mask & (1 << i)) n++;
  return n;
};

export function BowlingHud({ view, me, send }: HudProps) {
  const local = useBowlingLocal();
  const live = view.game as BowlingView | null;
  // While a ball rolls, the card and the sheet show the game as it was before it.
  const g = (local.busy && local.held ? local.held : live) as BowlingView | null;
  if (!g || !live) return null;
  const seat = mySeat(view, me);
  const over = view.phase === "over" || live.done;
  const myTurn = !over && seat >= 0 && live.turn === seat;
  const pad = view.pads.includes(me);
  const name = view.seats[live.turn]?.name ?? "Someone";

  if (over && !local.busy) {
    const scores = live.rolls.map((r) => sheet(r, live.frames).total);
    const order = scores.map((n, i) => ({ n, name: view.seats[i]?.name ?? `Player ${i + 1}`, me: i === seat })).sort((a, b) => b.n - a.n);
    return (
      <>
        <ScoreCard view={view} g={live} me={me} />
        <ResultBanner />
        <div className="gm-card bw-card" aria-live="polite">
          <span className="gm-kicker">Bowling · Final</span>
          <ol className="bw-final">
            {order.map((r, i) => (
              <li key={i} data-me={r.me || undefined}>
                <span>{r.me ? "You" : r.name}</span>
                <strong>{r.n}</strong>
              </li>
            ))}
          </ol>
        </div>
      </>
    );
  }

  const line = local.busy ? (!local.held ? "Setting the pins" : g.turn === seat ? "Bowling…" : `${view.seats[g.turn]?.name ?? "Someone"} is bowling`) : myTurn ? `Your turn · ball ${live.ball}` : `${name} is bowling`;
  const canThrow = myTurn && !pad && !local.busy;
  return (
    <>
      {canThrow && <SwipeLayer send={send} />}
      <ScoreCard view={view} g={g} me={me} />
      <ResultBanner />
      <div className="gm-card bw-card" aria-live="polite">
        <span className="gm-kicker">
          Bowling · Frame {g.frame + 1} of {g.frames}
        </span>
        <strong className="bw-line">{line}</strong>
        {myTurn && !local.busy && live.ball > 1 && live.standing !== 1023 && <span className="bw-score">{countLeft(live.standing)} pins left to pick up</span>}
        {myTurn && !local.busy && (pad ? (
          <p className="gm-quiet">Bowl with your phone: drag the ball to your line, then swipe up.</p>
        ) : (
          <ol className="bw-steps">
            <li>
              <b>Line up</b> Drag sideways, or use <kbd>←</kbd> <kbd>→</kbd>
            </li>
            <li>
              <b>Bowl</b> Press anywhere and swipe up. A faster swipe rolls a faster ball.
            </li>
            <li>
              <b>Hook</b> Curve the swipe: bow it right to hook left, left to hook right.
            </li>
          </ol>
        ))}
      </div>
    </>
  );
}
