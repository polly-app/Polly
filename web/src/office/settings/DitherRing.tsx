// A pixel ring drawn with Polly's ordered dither: the download's progress around the Gemini mark,
// and a spinner while something works. The filled arc runs Polly's spectrum (violet, magenta,
// coral, amber); its leading edge glows and dissolves through the Bayer pattern; with no value it
// spins as a comet. Drawn on a small canvas at 2 px cells, scaled up without smoothing.

import { useEffect, useRef } from "react";
import { threshold } from "../../overlay/notch/dither";

const SPECTRUM: [number, number, number][] = [
  [124, 92, 255],
  [190, 75, 219],
  [236, 72, 153],
  [251, 113, 92],
  [251, 191, 36],
];

function spectrum(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(0.9999, t)) * (SPECTRUM.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = SPECTRUM[i];
  const b = SPECTRUM[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function DitherRing({ value, size = 132, cell = 2, track = "rgba(23,21,31,0.08)", spinning = false }: { value: number | null; size?: number; cell?: number; track?: string; spinning?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const shown = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const n = Math.round(size / cell);
    el.width = n;
    el.height = n;
    const ctx = el.getContext("2d")!;
    const img = ctx.createImageData(n, n);
    const [tr, tg, tb, ta] = (track.match(/[\d.]+/g) ?? ["0", "0", "0", "0.1"]).map(Number);
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const draw = (now: number) => {
      const target = value ?? 0;
      shown.current += (target - shown.current) * 0.12;
      const t = reduced ? 0 : now / 1000;
      const cx = n / 2 - 0.5;
      const outer = n / 2 - 1;
      const inner = outer - Math.max(3, n * 0.075);
      const d = img.data;
      d.fill(0);
      const spin = value === null || spinning;
      const head = spin ? (t * 0.9) % 1 : shown.current;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const dx = x - cx;
          const dy = y - cx;
          const r = Math.hypot(dx, dy);
          const i = (y * n + x) * 4;
          // A soft halo just outside the ring, dithered.
          const ang = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
          let on = 0;
          let col: [number, number, number] = [0, 0, 0];
          if (r >= inner && r <= outer) {
            if (spin) {
              const behind = (head - ang + 1) % 1;
              const cover = behind < 0.42 ? 1 - behind / 0.42 : 0;
              if (cover > threshold(x, y)) {
                on = 1;
                col = spectrum(1 - behind / 0.42);
              }
            } else if (ang <= head) {
              const edge = head - ang;
              const cover = edge < 0.035 ? 0.4 + (edge / 0.035) * 0.6 : 1;
              if (cover > threshold(x, y)) {
                on = 1;
                col = spectrum(ang);
              }
            }
            if (!on) {
              d[i] = tr;
              d[i + 1] = tg;
              d[i + 2] = tb;
              d[i + 3] = (ta ?? 0.1) * 255;
              continue;
            }
            d[i] = col[0];
            d[i + 1] = col[1];
            d[i + 2] = col[2];
            d[i + 3] = 255;
          } else if (r > outer && r < outer + 3 && (spin || ang <= head)) {
            // The glow at the ring's head.
            const along = spin ? (head - ang + 1) % 1 : head - ang;
            const glow = (1 - (r - outer) / 3) * Math.max(0, 1 - along / 0.12) * 0.7;
            if (glow > threshold(x, y)) {
              const c = spectrum(spin ? 1 : ang);
              d[i] = c[0];
              d[i + 1] = c[1];
              d[i + 2] = c[2];
              d[i + 3] = 200;
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      if (!reduced && (spin || Math.abs(target - shown.current) > 0.001)) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [value, size, cell, track, spinning]);
  return <canvas ref={ref} className="pi-ring" style={{ width: size, height: size, imageRendering: "pixelated" }} aria-hidden />;
}
