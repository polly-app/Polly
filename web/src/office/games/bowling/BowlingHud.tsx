// The bowling HUD (spec game-room-play, C2): a small card (frame, whose ball, my score, how to bowl)
// and, on my turn without a phone pad, the swipe on the screen read by the pad's own code: drag the
// ball along the bottom to choose where to stand (sent live as `g-aim`), then swipe up; the swipe's
// speed is the ball's, its slant the aim, its bow the hook. A faint trail shows the swipe. At the
// end the card lists the final scores (the core adds Done and New game).

import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import "./bowling.css";
import { AIM_EVERY_MS, type BowlingView } from "../../../shared/net";
import { sheet } from "../../../shared/net/games/bowling/score";
import { readSwipe, standFromDrag, SWIPE_MIN_SHARE, type SwipePoint } from "../../../shared/net/games/bowling/swipe";
import { ROLL_LIMITS } from "../../../shared/net/games/bowling/sim";
import { mySeat, sendGame } from "../gameStore";
import type { HudProps } from "../types";
import { bowlingLocal, useBowlingLocal } from "./local";

export const HINT = "Drag the ball to choose where you stand, then swipe up. Curve the swipe to hook.";
/** A drag counts as moving the ball while it rises less than this share of the screen. */
const DRAG_RISE = 0.06;
const TRAIL_MS = 700;

/** The ball's x on the swipe layer for a stand (the inverse of `standFromDrag`). */
export const ballXFor = (stand: number, w: number): number => ((stand / ROLL_LIMITS.stand + 1) / 2) * w;

function SwipeLayer({ send }: { send: HudProps["send"] }) {
  const { stand } = useBowlingLocal();
  const box = useRef<HTMLDivElement>(null);
  const pts = useRef<SwipePoint[]>([]);
  const onBall = useRef(false);
  const lastAim = useRef(0);
  const [trail, setTrail] = useState<{ d: string; id: number } | null>(null);
  const trailId = useRef(0);
  const [size, setSize] = useState({ w: 1, h: 1 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth || 1, h: el.clientHeight || 1 });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const point = (e: ReactPointerEvent): SwipePoint => {
    const r = box.current!.getBoundingClientRect();
    return { t: performance.now(), x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const aim = (s: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastAim.current < AIM_EVERY_MS) return;
    lastAim.current = now;
    sendGame({ t: "g-aim", st: "bowling", v: [s, 0] });
  };
  const draw = (list: SwipePoint[]) => {
    if (list.length < 2) return;
    trailId.current += 1;
    setTrail({ d: `M ${list.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L ")}`, id: trailId.current });
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    pts.current = [p];
    const bx = ballXFor(stand, size.w);
    const by = size.h - 72;
    onBall.current = Math.hypot(p.x - bx, p.y - by) < 64;
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pts.current.length) return;
    const p = point(e);
    pts.current.push(p);
    const rise = pts.current[0].y - p.y;
    if (onBall.current && rise < DRAG_RISE * size.h) {
      const s = standFromDrag(p.x, size);
      bowlingLocal.set({ stand: s });
      aim(s);
    } else draw(pts.current);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pts.current.length) return;
    pts.current.push(point(e));
    const list = pts.current;
    pts.current = [];
    const rise = list[0].y - list[list.length - 1].y;
    const swipe = rise >= SWIPE_MIN_SHARE * size.h ? readSwipe(list, size) : null;
    if (swipe) {
      draw(list);
      send({ k: "throw", input: { stand: bowlingLocal.get().stand, ...swipe } });
    } else if (onBall.current) aim(bowlingLocal.get().stand, true);
    onBall.current = false;
  };

  useEffect(() => {
    if (!trail) return;
    const t = setTimeout(() => setTrail((x) => (x?.id === trail.id ? null : x)), TRAIL_MS);
    return () => clearTimeout(t);
  }, [trail]);

  return (
    <div ref={box} className="bw-swipe" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {trail && (
        <svg className="bw-trail" key={trail.id} width={size.w} height={size.h} aria-hidden="true">
          <path d={trail.d} />
        </svg>
      )}
      <div className="bw-ball" style={{ left: ballXFor(stand, size.w) }} aria-label="The ball: drag it to choose where you stand" />
    </div>
  );
}

export function BowlingHud({ view, me, send }: HudProps) {
  const { busy } = useBowlingLocal();
  const g = view.game as BowlingView | null;
  if (!g) return null;
  const seat = mySeat(view, me);
  const over = view.phase === "over" || g.done;
  const scores = g.rolls.map((r) => sheet(r, g.frames).total);
  const myTurn = !over && seat >= 0 && g.turn === seat;
  const pad = view.pads.includes(me);
  const name = view.seats[g.turn]?.name ?? "Someone";

  if (over) {
    const order = scores.map((n, i) => ({ n, name: view.seats[i]?.name ?? `Player ${i + 1}`, me: i === seat })).sort((a, b) => b.n - a.n);
    return (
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
    );
  }

  const line = myTurn ? (busy ? "Setting the pins" : `Your ball ${g.ball}`) : `${name} is bowling`;
  const hint = myTurn && !busy ? (pad ? "Bowl with your phone" : HINT) : null;
  return (
    <>
      {myTurn && !pad && !busy && <SwipeLayer send={send} />}
      <div className="gm-card bw-card" aria-live="polite">
        <span className="gm-kicker">
          Bowling · Frame {g.frame + 1} of {g.frames}
        </span>
        <strong className="bw-line">{line}</strong>
        {seat >= 0 && <span className="bw-score">Your score {scores[seat] ?? 0}</span>}
        {hint && <p className="gm-quiet">{hint}</p>}
      </div>
    </>
  );
}
