// Bowling on the phone: the lane in perspective with the pins that stand, the ball on the approach.
// (Timing: the Mac's bowler walks the approach and lets go `RELEASE_T` after the roll event, so the
// phone's replay starts then too, and the new score shows when the pins settle, as on the Mac.)
// Drag the ball sideways to choose where you stand (the Mac's bowler steps there too), then swipe
// up from it to bowl: the swipe's slant is the aim, its speed the ball's, its bow the hook (the
// shared `readSwipe`, the same as the Mac's mouse). Every roll at the lane (mine and the others')
// is replayed here from the room's event with the shared `simulate` (same input, pins and seed),
// in step with the Mac's screen, then the callout and the pins knocked. A small sheet shows my
// frames; until my first throw a finger shows the swipe.

import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { brand } from "../shared/brand";
import { AIM_EVERY_MS, type PadBowling, type PadClientMessage, type PadView } from "../shared/net";
import { RELEASE_T } from "../office/games/bowling/delivery";
import { LANE, PIN_SPOTS } from "../shared/net/games/bowling/lane";
import type { Event as BowlingEvent } from "../shared/net/games/bowling/rules";
import { countPins, ROLL_LIMITS, type RollResult, simulate } from "../shared/net/games/bowling/sim";
import { readSwipe, type SwipePoint } from "../shared/net/games/bowling/swipe";
import { type Burst, BurstPop, WaitForStart } from "./common";
import { BALL_Y, paintBall, paintGuide, paintLane, paintPin, paintRack, project, scaleAt, unproject, type View, viewFor } from "./lane";
import { buzz, type PadEvents } from "./socket";

type Props = { view: PadView; myTurn: boolean; send: (m: PadClientMessage) => void; events: PadEvents };
type Roll = Extract<BowlingEvent, { k: "roll" }>;
type Replay = { ev: Roll; roll: RollResult; start: number; settle: number };

/** The seats' ball colours (the Mac's, in the brand's colours). */
const BALLS = [brand.purple, "#3f7fe0", "#7ea51a", "#e0a92a", "#8f82e6", "#2f8f87"];
const TRAIL_MS = 900;
const HOLD_MS = 1400;
/** A throw the room never answered (not my turn after all): the ball comes back. */
const SENT_TIMEOUT_MS = 4000;
const HINT_KEY = "polly.pad.bowled";

const seen = () => {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
};

/** A roll's ball and pins at `t` seconds. */
function frameAt(r: RollResult, t: number): number {
  const n = r.frames.length / r.stride;
  return Math.max(0, Math.min(n - 1, Math.floor(t * r.fps)));
}

/** The result of a roll, big for strikes and spares. */
export function burstFor(ev: Roll, mine: boolean, name: string, id: number): Burst {
  const down = countPins(ev.downMask);
  const left = countPins(ev.standingAfter);
  const who = mine ? "" : `${name}: `;
  if (ev.callout === "Strike") return { id, title: `${who}Strike!`, sub: "All ten down", big: true };
  if (ev.callout === "Spare") return { id, title: `${who}Spare!`, sub: "Picked them all up", big: true };
  if (ev.callout === "Gutter") return { id, title: `${who}Gutter ball`, sub: "Keep it off the edges", big: false };
  if (ev.callout === "Split") return { id, title: `${who}Split`, sub: `${down} down, ${left} left apart`, big: false };
  return { id, title: `${who}${down === 0 ? "No pins" : down === 1 ? "1 pin" : `${down} pins`}`, sub: left ? `${left} left standing` : undefined, big: false };
}

export function Bowling(props: Props) {
  // The lobby has no lane: the game's canvas and its clock mount when the game starts.
  if (props.view.phase === "lobby") {
    const d = props.view.d?.k === "bowling" ? props.view.d : null;
    return (
      <section className="pad-play pad-bowl">
        <WaitForStart game="Bowling" count={d?.players.length ?? null}>
          <ol className="pad-steps-mini">
            <li>Drag the ball left or right to choose your line.</li>
            <li>Swipe up from the ball to bowl. A faster swipe rolls a faster ball.</li>
            <li>Curve the swipe to hook it into the pins.</li>
          </ol>
        </WaitForStart>
      </section>
    );
  }
  return <BowlingGame {...props} />;
}

function BowlingGame({ view, myTurn: turnNow, send, events }: Props) {
  const latest = view.d?.k === "bowling" ? view.d : null;
  const latestRef = useRef(latest);
  latestRef.current = latest;
  // While a roll plays, the card keeps what it showed before it (the Mac shows the score as the pins settle).
  const [hold, setHold] = useState<PadBowling | null>(null);
  const d = hold ?? latest;
  const myTurn = turnNow && !hold;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stand, setStand] = useState(0);
  const [hint, setHint] = useState(!seen());
  const [burst, setBurst] = useState<Burst | null>(null);
  /** The swipe so far, read as a throw: the readout while the finger is down. */
  const [reading, setReading] = useState<{ speed: number; curve: number } | null>(null);
  const preview = useRef<number>(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  /** What the roll is doing, in words: the wind-up, then the roll. */
  const [stage, setStage] = useState<string | null>(null);

  const live = useRef({ myTurn, stand, standing: d?.standing ?? 0x3ff, turn: d?.turn ?? 0, me: d?.me ?? -1, hint, players: d?.players ?? [] });
  live.current = { myTurn, stand, standing: d?.standing ?? 0x3ff, turn: d?.turn ?? 0, me: d?.me ?? -1, hint, players: d?.players ?? [] };
  const replay = useRef<Replay | null>(null);
  const sentAt = useRef<number | null>(null);
  const gesture = useRef<{ mode: "drag" | "swipe"; pts: SwipePoint[] } | null>(null);
  const trail = useRef<{ pts: SwipePoint[]; at: number } | null>(null);
  const lastAim = useRef(0);
  const geo = useRef<View | null>(null);

  // A new turn of mine starts in the middle; the ball is back.
  useEffect(() => {
    if (!myTurn) return;
    setStand(0);
    sentAt.current = null;
  }, [myTurn, d?.frame, d?.ball]);

  // Rolls at the lane, replayed.
  useEffect(
    () =>
      events.on(({ st, ev }) => {
        if (st !== "bowling" || ev.k !== "roll") return;
        const e = ev as Roll;
        const roll = simulate(e.input, e.standingBefore, e.seed);
        const settle = (roll.frames.length / roll.stride - 1) / roll.fps;
        // The ball leaves the bowler's hand on the Mac RELEASE_T after the event.
        replay.current = { ev: e, roll, start: performance.now() + RELEASE_T * 1000, settle };
        sentAt.current = null;
        setHold((h) => h ?? latestRef.current);
        setBusy(true);
        setMsg(null);
        const mine = e.seat === live.current.me;
        const name = live.current.players[e.seat]?.name ?? "Someone";
        const id = performance.now();
        const result = burstFor(e, mine, name, id);
        const done = (RELEASE_T + settle) * 1000;
        setStage(mine ? "Bowling…" : `${name} is bowling…`);
        window.setTimeout(() => replay.current?.ev === e && setStage("Rolling…"), RELEASE_T * 1000);
        window.setTimeout(() => {
          setBurst(result);
          if (replay.current?.ev === e) {
            setHold(null);
            setStage(null);
          }
          if (mine && e.callout === "Strike") buzz([30, 60, 30]);
        }, done);
        window.setTimeout(() => {
          if (replay.current?.ev === e) replay.current = null;
          setBusy(false);
        }, done + HOLD_MS);
      }),
    [events],
  );

  // Size the canvas to its box at the screen's density.
  useEffect(() => {
    const b = box.current!;
    const c = canvas.current!;
    const fit = () => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = b.clientWidth;
      const h = b.clientHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      geo.current = viewFor(w, h);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);

  // The picture, every frame while the page shows.
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current;
      const v = geo.current;
      if (!c || !v) return;
      const g = c.getContext("2d")!;
      const dpr = c.width / Math.max(1, v.w);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintLane(g, v);
      const now = performance.now();
      const L = live.current;
      const r = replay.current;
      if (r && now < r.start) {
        // The wind-up: the bowler walks up with the ball on the Mac.
        paintRack(g, v, r.ev.standingBefore);
        paintBall(g, v, r.ev.input.stand, BALL_Y, 0, BALLS[r.ev.seat % BALLS.length]);
      } else if (r) {
        const t = (now - r.start) / 1000;
        const f = frameAt(r.roll, t);
        const o = f * r.roll.stride;
        const fr = r.roll.frames;
        // Far to near, so nearer things cover farther ones.
        const things: { y: number; draw: () => void }[] = [];
        for (let i = 0; i < 10; i++) {
          if (!(r.ev.standingBefore & (1 << i))) continue;
          const px = fr[o + 3 + i * 3];
          const py = fr[o + 4 + i * 3];
          const tilt = fr[o + 5 + i * 3];
          if (py > LANE.length + 1.1) continue;
          things.push({ y: py, draw: () => paintPin(g, v, px, py, tilt, r.roll.fallDir[i * 2], r.roll.fallDir[i * 2 + 1]) });
        }
        const by = fr[o + 1];
        if (by < LANE.length + 0.9) things.push({ y: by, draw: () => paintBall(g, v, fr[o], by, fr[o + 2], BALLS[r.ev.seat % BALLS.length]) });
        things.sort((a, b) => b.y - a.y).forEach((x) => x.draw());
      } else {
        paintRack(g, v, L.standing);
        const waiting = sentAt.current !== null;
        if (L.myTurn && !waiting) {
          paintGuide(g, v, L.stand, gesture.current?.mode === "swipe" ? preview.current : 0);
          paintBall(g, v, L.stand, BALL_Y, 0, BALLS[Math.max(0, L.me) % BALLS.length], 0);
        }
        if (waiting && now - sentAt.current! > SENT_TIMEOUT_MS) sentAt.current = null;
      }
      // The swipe: live, then fading.
      const live2 = gesture.current?.mode === "swipe" ? gesture.current.pts : null;
      const tr = trail.current;
      const path = live2 ?? (tr && now - tr.at < TRAIL_MS ? tr.pts : null);
      if (path && path.length > 1) {
        const fade = live2 ? 1 : 1 - (now - tr!.at) / TRAIL_MS;
        const tg = g.createLinearGradient(path[0].x, path[0].y, path[path.length - 1].x, path[path.length - 1].y);
        tg.addColorStop(0, `rgba(91, 75, 255, ${0.08 * fade})`);
        tg.addColorStop(1, `rgba(91, 75, 255, ${0.6 * fade})`);
        g.strokeStyle = tg;
        g.lineWidth = 14;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.stroke();
      }
      // The first-time hint: a finger swiping up from the ball, bowing a little.
      if (L.hint && L.myTurn && !r && !gesture.current && sentAt.current === null) {
        const [bx, by] = project(v, L.stand, BALL_Y);
        const u = ((now / 1600) % 1.25) / 1.0;
        if (u <= 1) {
          const e = 1 - (1 - u) * (1 - u);
          const len = v.h * 0.42;
          const pts: [number, number][] = [];
          for (let k = 0; k <= 20; k++) {
            const q = (k / 20) * e;
            pts.push([bx + Math.sin(q * Math.PI) * 18, by - 20 - q * len]);
          }
          g.strokeStyle = `rgba(91, 75, 255, ${0.35 * (1 - u * 0.6)})`;
          g.lineWidth = 10;
          g.lineCap = "round";
          g.beginPath();
          pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
          g.stroke();
          const [fx, fy] = pts[pts.length - 1];
          g.save();
          g.shadowColor = "rgba(16, 14, 30, 0.35)";
          g.shadowBlur = 10;
          g.shadowOffsetY = 3;
          g.fillStyle = "rgba(255, 255, 255, 0.96)";
          g.beginPath();
          g.arc(fx, fy, 18, 0, Math.PI * 2);
          g.fill();
          g.restore();
          g.strokeStyle = "rgba(91, 75, 255, 0.9)";
          g.lineWidth = 3;
          g.beginPath();
          g.arc(fx, fy, 18, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = "rgba(91, 75, 255, 0.9)";
          g.beginPath();
          g.arc(fx, fy, 5, 0, Math.PI * 2);
          g.fill();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const point = (e: ReactPointerEvent): SwipePoint => {
    const r = canvas.current!.getBoundingClientRect();
    return { t: e.timeStamp, x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const ready = () => myTurn && !busy && sentAt.current === null && !replay.current;

  const aim = (s: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastAim.current < AIM_EVERY_MS) return;
    lastAim.current = now;
    send({ t: "g-aim", st: "bowling", v: [s, 0] });
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!ready() || !geo.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the gesture still works without capture.
    }
    const p = point(e);
    const v = geo.current;
    const [bx, by] = project(v, stand, BALL_Y);
    const r = LANE.ballRadius * scaleAt(v, BALL_Y) * 1.08;
    const onBall = Math.hypot(p.x - bx, p.y - (by - r)) < Math.max(36, r * 1.8);
    gesture.current = { mode: onBall ? "drag" : "swipe", pts: [p] };
    setMsg(null);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const gst = gesture.current;
    const v = geo.current;
    if (!gst || !v) return;
    const p = point(e);
    gst.pts.push(p);
    if (gst.mode === "swipe") {
      const sw = gst.pts.length >= 3 ? readSwipe(gst.pts, { w: v.w, h: v.h }) : null;
      preview.current = sw?.aim ?? 0;
      setReading(sw ? { speed: sw.speed, curve: sw.curve } : null);
      return;
    }
    const first = gst.pts[0];
    // Moving up from the ball turns the drag into the throw.
    if (first.y - p.y > 28 && Math.abs(p.x - first.x) < (first.y - p.y) * 1.2) {
      gesture.current = { mode: "swipe", pts: gst.pts.slice(-3) };
      return;
    }
    const [x] = unproject(v, p.x, project(v, 0, BALL_Y)[1]);
    const s = Math.round(Math.max(-ROLL_LIMITS.stand, Math.min(ROLL_LIMITS.stand, x)) * 1000) / 1000;
    setStand(s);
    aim(s);
  };

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const gst = gesture.current;
    gesture.current = null;
    setReading(null);
    preview.current = 0;
    if (!gst) return;
    if (gst.mode === "drag") return aim(stand, true);
    gst.pts.push(point(e));
    trail.current = { pts: gst.pts, at: performance.now() };
    const v = geo.current!;
    const sw = readSwipe(gst.pts, { w: v.w, h: v.h });
    if (!sw) {
      const up = gst.pts[0].y - gst.pts[gst.pts.length - 1].y;
      return setMsg(up < v.h * 0.18 ? "Swipe further up the lane to bowl" : "Swipe a little slower and longer");
    }
    send({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand, ...sw } } });
    sentAt.current = performance.now();
    buzz(18);
    if (hint) {
      setHint(false);
      try {
        localStorage.setItem(HINT_KEY, "1");
      } catch {
        // Fine: the hint shows again next time.
      }
    }
    const hook = Math.abs(sw.curve) < 0.15 ? "straight" : `hooking ${sw.curve < 0 ? "left" : "right"}`;
    setMsg(`${(sw.speed * 3.6).toFixed(0)} km/h, ${hook}`);
  };

  const bowler = d?.players[d.turn]?.name ?? "Someone";
  const line = !d
    ? "Bowling"
    : d.done
      ? `Final score ${d.me >= 0 ? (d.players[d.me]?.total ?? 0) : ""}`
      : busy
        ? (stage ?? "Setting the pins")
        : myTurn
          ? `Your turn, ball ${d.ball}`
        : view.sub?.startsWith("Waiting") || !view.ownerHere
          ? (view.sub ?? "Waiting")
          : `${bowler} is bowling`;
  const tip = myTurn && !busy ? "Drag the ball sideways to line up. Swipe up from it to bowl: faster rolls harder, a curved swipe hooks." : !view.ownerHere ? "Open the Game Room on your Mac to carry on." : d?.done ? "Start a new game on your Mac." : "Watch the roll here and on your Mac.";

  return (
    <section className="pad-play pad-bowl">
      <div className="pad-card pad-scorecard pad-enter">
        <div className="pad-score-top">
          <div>
            <div className="pad-kicker">{d ? `Frame ${d.frame + 1} of ${d.frames}` : "Bowling"}</div>
            <div className="pad-line">{line}</div>
          </div>
          <PinDiagram standing={d?.standing ?? 0x3ff} />
        </div>
        {d && d.me >= 0 && <Sheet marks={d.marks} totals={d.totals} frames={d.frames} current={d.frame} />}
        {d && d.players.length > 1 && (
          <div className="pad-players">
            {d.players.map((p, i) => (
              <span key={i} data-now={(i === d.turn && !d.done) || undefined}>
                {i === d.me ? "You" : p.name} <strong>{p.total}</strong>
              </span>
            ))}
          </div>
        )}
      </div>
      <div ref={box} className="pad-lane-box">
        <canvas ref={canvas} className="pad-lane-canvas" style={{ touchAction: "none" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (gesture.current = null)} aria-label="The lane: drag the ball, swipe up to bowl" />
        <BurstPop burst={burst} ms={HOLD_MS + 600} />
        {reading ? (
          <div className="pad-reading">
            <strong>{Math.round(reading.speed * 3.6)} km/h</strong>
            <span>{Math.abs(reading.curve) < 0.15 ? "Straight" : `Hook ${reading.curve < 0 ? "left" : "right"}`}</span>
          </div>
        ) : (
          hint && myTurn && !busy && <div className="pad-hint-chip">Swipe up from the ball to bowl</div>
        )}
        {stage && <div className="pad-stage">{stage}</div>}
      </div>
      <p className="pad-hint">{msg ?? tip}</p>
    </section>
  );
}

/** The ten pins as a triangle of dots: the ones standing filled. */
function PinDiagram({ standing }: { standing: number }) {
  const W = 0.3048 * 3;
  return (
    <svg className="pad-pins" viewBox="-0.55 -0.12 1.1 0.95" aria-label={`${countPins(standing)} pins standing`}>
      {PIN_SPOTS.map(([x, y], i) => (
        <circle key={i} cx={(x / W) * 0.9} cy={0.78 - ((y - LANE.length) / W) * 0.9 * 0.95} r={0.085} data-up={(standing & (1 << i)) !== 0 || undefined} />
      ))}
    </svg>
  );
}

/** My frames: marks above, running totals below. */
function Sheet({ marks, totals, frames, current }: { marks: string[][]; totals: (number | null)[]; frames: number; current: number }) {
  return (
    <div className="pad-sheet" style={{ gridTemplateColumns: `repeat(${frames}, 1fr)` }}>
      {Array.from({ length: frames }, (_, f) => (
        <div key={f} className="pad-frame" data-now={f === current || undefined}>
          <div className="pad-frame-no">{f + 1}</div>
          <div className="pad-frame-marks">
            {Array.from({ length: f === frames - 1 ? 3 : 2 }, (_, k) => {
              const m = f < frames - 1 && marks[f]?.[0] === "X" ? (k === 1 ? "X" : "") : (marks[f]?.[k] ?? "");
              return <span key={k}>{m}</span>;
            })}
          </div>
          <div className="pad-frame-total">{totals[f] ?? ""}</div>
        </div>
      ))}
    </div>
  );
}
