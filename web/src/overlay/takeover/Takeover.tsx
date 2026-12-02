import { useEffect, useRef, useSyncExternalStore } from "react";
import { threshold } from "../notch/dither";
import type { TakeoverStore } from "./store";

/**
 * The takeover frame: a slowly turning spectrum line round the whole display with a soft bloom
 * inside it and a band of printed dots fading in from the edges, and Polly's cursor (a violet to
 * magenta arrow with a dithered orbit and a small "Polly" tag) riding on the real pointer.
 * Nothing here takes a click: it is marked `data-show`, which grows the panel but adds no hit rect.
 */
export function Takeover({ store }: { store: TakeoverStore }) {
  const s = useSyncExternalStore(store.subscribe, store.get, store.get);
  if (!s.on) return null;
  return (
    <div className={`cp-to${s.leaving ? " is-leaving" : ""}`} data-show aria-hidden>
      <i className="cp-to-bloom" />
      <i className="cp-to-dots">
        <b />
        <b />
        <b />
        <b />
      </i>
      <i className="cp-to-line" />
      {s.seen && <PollyCursor x={s.x} y={s.y} />}
    </div>
  );
}

function PollyCursor({ x, y }: { x: number; y: number }) {
  return (
    <span className="cp-to-cursor" style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}>
      <Orbit />
      <svg className="cp-to-arrow" width="26" height="30" viewBox="0 0 26 30">
        <defs>
          <linearGradient id="cp-to-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8b5cf6" />
            <stop offset="0.6" stopColor="#d946ef" />
            <stop offset="1" stopColor="#f97316" />
          </linearGradient>
        </defs>
        <path d="M3 2.5 L3 23.5 Q3 25 4.3 24.2 L9.6 19.6 L13.4 27.2 Q14 28.3 15.1 27.8 L17.6 26.6 Q18.6 26 18.1 25 L14.4 17.6 L21.6 17.4 Q23.1 17.3 22 16.2 L4.4 1.6 Q3 0.6 3 2.5 Z" fill="url(#cp-to-grad)" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <span className="cp-to-tag">
        <i />
        Polly
      </span>
    </span>
  );
}

/** A small ring of dithered dots turning round the cursor's tip. */
function Orbit() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const n = 28;
    el.width = n;
    el.height = n;
    const ctx = el.getContext("2d")!;
    const img = ctx.createImageData(n, n);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const draw = (now: number) => {
      const t = reduced ? 0 : now / 1000;
      const d = img.data;
      d.fill(0);
      const c = (n - 1) / 2;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const r = Math.hypot(x - c, y - c);
          if (r < 9 || r > 12.5) continue;
          const ang = (Math.atan2(y - c, x - c) / (Math.PI * 2) + 1) % 1;
          const behind = (t * 0.8 - ang + 2) % 1;
          const cover = Math.max(0, 1 - behind / 0.55) * (1 - Math.abs(r - 10.7) / 2.2);
          if (cover <= threshold(x, y)) continue;
          const i = (y * n + x) * 4;
          const k = 1 - behind / 0.55;
          d[i] = 139 + (217 - 139) * k;
          d[i + 1] = 92 + (70 - 92) * k;
          d[i + 2] = 246 + (239 - 246) * k;
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="cp-to-orbit" />;
}
