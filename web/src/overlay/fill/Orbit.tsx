import { useEffect, useRef } from "react";
import { threshold } from "../notch/dither";

const SPECTRUM: [number, number, number][] = [
  [139, 92, 246],
  [217, 70, 239],
  [251, 113, 133],
  [245, 158, 11],
  [34, 211, 238],
  [139, 92, 246],
];

function spectrum(t: number): [number, number, number] {
  const x = (((t % 1) + 1) % 1) * (SPECTRUM.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = SPECTRUM[i];
  const b = SPECTRUM[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

const CELL = 2;
const SIZE = 132;
const N = SIZE / CELL;
/** Three comets, a third of a turn apart, each on its own radius and speed. */
const COMETS = [
  { r: 1, speed: 1, offset: 0 },
  { r: 0.82, speed: 1.12, offset: 1 / 3 },
  { r: 1.16, speed: 0.92, offset: 2 / 3 },
];

/**
 * Fill's orbit at the caret: three dithered comets in Polly's spectrum that start wide and tighten
 * round the caret while the draft is written, speeding up as they close in. When the draft is
 * ready (`landing`) they dive into the caret and a ring of printed dots ripples out and dissolves.
 * Drawn in 2 px cells with the Bayer threshold, so it reads as Polly's dither on any background.
 */
export function Orbit({ x, y, caretH, landing }: { x: number; y: number; caretH: number; landing: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const started = useRef(performance.now());
  const landedAt = useRef<number | null>(null);
  useEffect(() => {
    if (landing && landedAt.current === null) landedAt.current = performance.now();
    if (!landing) landedAt.current = null;
  }, [landing]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.width = N;
    el.height = N;
    const ctx = el.getContext("2d")!;
    const img = ctx.createImageData(N, N);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = (N - 1) / 2;
    const orbit = Math.max(8, (caretH * 0.95) / CELL);
    let raf = 0;
    const draw = (now: number) => {
      const t = (now - started.current) / 1000;
      const d = img.data;
      d.fill(0);
      const land = landedAt.current === null ? -1 : (now - landedAt.current) / 1000;
      // Radius: from wide to the orbit, then (landing) into the caret.
      let R = orbit + (c - 2 - orbit) * Math.exp(-2.3 * t) + Math.sin(t * 1.7 * Math.PI * 2) * 0.8;
      if (land >= 0) R *= Math.max(0, 1 - (land / 0.24) ** 2.2);
      const spin = reduced ? 0 : 0.85 * t + 1.3 * (1 - Math.exp(-0.9 * t)) * t;
      const ripple = land >= 0.12 ? 2 + (land - 0.12) * 70 : -1;
      const rippleFade = land >= 0.12 ? Math.max(0, 1 - (land - 0.12) / 0.5) : 0;
      for (let py = 0; py < N; py++) {
        for (let px = 0; px < N; px++) {
          const dx = px - c;
          const dy = py - c;
          const r = Math.hypot(dx, dy);
          const ang = (Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1;
          let cover = 0;
          let col: [number, number, number] = [0, 0, 0];
          if (R > 0.5) {
            for (const k of COMETS) {
              const head = (spin * k.speed + k.offset) % 1;
              const behind = (head - ang + 2) % 1;
              if (behind > 0.36) continue;
              const rr = R * k.r;
              const width = 1.1 + 1.6 * (1 - behind / 0.36);
              const dr = Math.abs(r - rr);
              if (dr > width) continue;
              const v = (1 - behind / 0.36) * (1 - dr / width);
              if (v > cover) {
                cover = v;
                col = spectrum(head * 0.6 + behind);
                // The head runs toward white.
                const w = Math.max(0, 1 - behind / 0.05) * 0.45;
                col = [col[0] + (255 - col[0]) * w, col[1] + (255 - col[1]) * w, col[2] + (255 - col[2]) * w];
              }
            }
          }
          // The caret's own glow, rising as the ring settles; the bloom on landing.
          const settle = 1 - Math.exp(-1.4 * t);
          const glowR = land >= 0 ? 3 + land * 40 : 3;
          const glow = Math.max(0, 1 - r / glowR) * (land >= 0 ? Math.max(0, 1 - land / 0.45) : 0.35 * settle);
          if (glow > cover) {
            cover = glow;
            col = [217, 70, 239];
          }
          if (ripple > 0) {
            const dr = Math.abs(r - ripple);
            const v = Math.max(0, 1 - dr / 1.4) * rippleFade;
            if (v > cover) {
              cover = v;
              col = spectrum(ang);
            }
          }
          if (cover <= threshold(px, py)) continue;
          const i = (py * N + px) * 4;
          d[i] = col[0];
          d[i + 1] = col[1];
          d[i + 2] = col[2];
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (land < 0.9) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [caretH]);
  return <canvas ref={ref} className="cp-orbit" data-show style={{ left: x - SIZE / 2, top: y - SIZE / 2, width: SIZE, height: SIZE }} aria-hidden />;
}
