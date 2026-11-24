// Bowling on the phone: drag the ball sideways to choose where you stand, then swipe up to bowl.
// The swipe is read by the shared `readSwipe` (aim from direction, speed from the finger's last
// 60 ms, curve from how the path bows). A faint trail of the swipe stays for a moment. Touch only.

import { useEffect, useRef, useState } from "react";
import type { PadClientMessage } from "../shared/net";
import { readSwipe, standFromDrag, type SwipePoint } from "../shared/net/games/bowling/swipe";

type Props = { myTurn: boolean; send: (m: PadClientMessage) => void };

const AIM_MS = 100;
const BALL_R = 30;
const TRAIL_MS = 1400;

export function Bowling({ myTurn, send }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stand, setStand] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const mode = useRef<"none" | "drag" | "swipe">("none");
  const pts = useRef<SwipePoint[]>([]);
  const trail = useRef<{ pts: SwipePoint[]; at: number } | null>(null);
  const lastAim = useRef(0);

  // The faint trail, fading out.
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = canvas.current;
      const b = box.current;
      if (c && b) {
        const dpr = window.devicePixelRatio || 1;
        const w = b.clientWidth;
        const h = b.clientHeight;
        if (c.width !== Math.round(w * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const g = c.getContext("2d")!;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const live = mode.current === "swipe" ? pts.current : null;
        const t = trail.current;
        const path = live ?? (t && performance.now() - t.at < TRAIL_MS ? t.pts : null);
        if (path && path.length > 1) {
          const r = b.getBoundingClientRect();
          const fade = live ? 1 : 1 - (performance.now() - t!.at) / TRAIL_MS;
          g.strokeStyle = `rgba(91, 75, 255, ${0.35 * fade})`;
          g.lineWidth = 10;
          g.lineCap = "round";
          g.lineJoin = "round";
          g.beginPath();
          path.forEach((p, i) => (i ? g.lineTo(p.x - r.left, p.y - r.top) : g.moveTo(p.x - r.left, p.y - r.top)));
          g.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  /** The ball's centre across the box (share of its width), the same as its CSS position. */
  const ballShare = (s: number) => 0.5 + (s / 0.45) * 0.35;

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || !myTurn) return;
    const b = box.current!.getBoundingClientRect();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
    const bx = b.left + ballShare(stand) * b.width;
    const by = b.bottom - BALL_R - 18;
    const onBall = Math.abs(e.clientX - bx) < BALL_R * 1.6 && Math.abs(e.clientY - by) < BALL_R * 1.6;
    mode.current = onBall ? "drag" : "swipe";
    setHint(null);
  };

  const onMove = (e: React.PointerEvent) => {
    if (mode.current === "none") return;
    const b = box.current!.getBoundingClientRect();
    pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const first = pts.current[0];
    if (mode.current === "drag") {
      // Moving up from the ball turns the drag into the throw.
      if (first.y - e.clientY > 24 && Math.abs(e.clientX - first.x) < first.y - e.clientY) {
        mode.current = "swipe";
        pts.current = pts.current.slice(-3);
        return;
      }
      // The ball's track spans 15% to 85% of the box: map the finger onto it (standFromDrag's range).
      const s = standFromDrag(((e.clientX - b.left) / b.width - 0.15) / 0.7 * b.width, { w: b.width });
      setStand(s);
      const now = performance.now();
      if (now - lastAim.current >= AIM_MS) {
        lastAim.current = now;
        send({ t: "g-aim", st: "bowling", v: [s, 0] });
      }
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const m = mode.current;
    mode.current = "none";
    if (m === "drag") {
      send({ t: "g-aim", st: "bowling", v: [stand, 0] });
      return;
    }
    if (m !== "swipe") return;
    pts.current.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    const b = box.current!.getBoundingClientRect();
    const sw = readSwipe(pts.current, { w: b.width, h: b.height });
    trail.current = { pts: pts.current, at: performance.now() };
    pts.current = [];
    if (!sw) return setHint("Swipe up further to bowl");
    send({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand, ...sw } } });
    setHint(`${sw.speed.toFixed(1)} m/s${Math.abs(sw.curve) > 0.15 ? `, hook ${sw.curve < 0 ? "left" : "right"}` : ", straight"}`);
  };

  return (
    <section className="pad-card pad-play">
      <div
        ref={box}
        className="pad-lane"
        data-off={!myTurn || undefined}
        style={{ touchAction: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (mode.current = "none")}
      >
        <svg className="pad-lane-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <rect x="18" y="0" width="64" height="100" className="pad-lane-wood" />
          <rect x="10" y="0" width="8" height="100" className="pad-gutter" />
          <rect x="82" y="0" width="8" height="100" className="pad-gutter" />
          {[30, 40, 50, 60, 70].map((x) => (
            <path key={x} d={`M${x} 62 l-1.2 3 h2.4 Z`} className="pad-arrow" />
          ))}
          <line x1="18" y1="88" x2="82" y2="88" className="pad-foul" />
        </svg>
        <div className="pad-pins" aria-hidden>
          {[[7, 8, 9, 10], [4, 5, 6], [2, 3], [1]].map((row, i) => (
            <div key={i} className="pad-pin-row">
              {row.map((n) => (
                <span key={n} className="pad-pin" />
              ))}
            </div>
          ))}
        </div>
        <div className="pad-ball" style={{ left: `${ballShare(stand) * 100}%` }} />
        <canvas ref={canvas} className="pad-trail" />
      </div>
      <p className="pad-hint">{myTurn ? "Drag the ball to where you stand, then swipe up to bowl." : "Wait for your turn."}</p>
      {hint && <p className="pad-sub">{hint}</p>}
    </section>
  );
}
