// An agent's banner: its colour in an animated pixel pattern (see pattern.ts). Drawn at one
// canvas pixel per cell and scaled up crisp, so it costs a few thousand cells a frame. It moves
// only while `animate` is on, it is on screen and the user has not asked for reduced motion;
// otherwise it holds one still frame.

import { type CSSProperties, useEffect, useRef } from "react";
import type { Banner as BannerSpec } from "../../hub/contract";
import { rgb, seedOf, TONES, toneAt } from "./pattern";
import "./banner.css";

/** Frames a second while moving: slow drift, not a screensaver. */
const FPS = 14;
export const DEFAULT_BANNER: BannerSpec = { color: "purple", pattern: "dither" };

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = {
  banner?: BannerSpec;
  /** Varies the pattern per agent (its id). */
  seed?: string;
  /** CSS pixels per cell. */
  cell?: number;
  animate?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function Banner({ banner = DEFAULT_BANNER, seed = "", cell = 5, animate = true, className, style }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const tones = TONES[banner.color].map(rgb);
    const s = seedOf(seed);
    let cols = 0;
    let rows = 0;
    let image: ImageData | null = null;
    let visible = true;
    let raf = 0;
    let last = 0;
    const start = performance.now() - s * 20000;

    const paint = (now: number) => {
      if (!image) return;
      const t = (now - start) / 1000;
      const px = image.data;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const [r, g, b] = tones[toneAt(banner.pattern, x, y, cols, rows, t, s)];
          const i = (y * cols + x) * 4;
          px[i] = r;
          px[i + 1] = g;
          px[i + 2] = b;
          px[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    };
    const size = () => {
      const box = el.getBoundingClientRect();
      const c = Math.max(4, Math.ceil(box.width / cell));
      const r = Math.max(3, Math.ceil(box.height / cell));
      if (c === cols && r === rows) return;
      cols = c;
      rows = r;
      el.width = cols;
      el.height = rows;
      image = ctx.createImageData(cols, rows);
      paint(performance.now());
    };
    const moving = animate && !reducedMotion();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || now - last < 1000 / FPS) return;
      last = now;
      paint(now);
    };

    size();
    const resize = new ResizeObserver(size);
    resize.observe(el);
    const seen = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    seen.observe(el);
    if (moving) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
    };
  }, [banner.color, banner.pattern, seed, cell, animate]);

  return (
    <span className={`ag-banner${className ? ` ${className}` : ""}`} data-color={banner.color} style={style} aria-hidden>
      <canvas ref={canvas} />
    </span>
  );
}
