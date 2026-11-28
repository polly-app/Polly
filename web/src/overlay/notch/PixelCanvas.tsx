import { useEffect, useRef } from "react";
import type { Paint } from "./pixels";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A small canvas of square cells, painted by `draw(paint, t)`. While `running` it repaints at `fps`
 * (a low rate on purpose: pixel art moves in steps); otherwise it paints once and stops, so an idle
 * notch runs no timer. Cells are whole device pixels, so the art stays crisp on any display.
 */
export function PixelCanvas({
  w,
  h,
  cell = 2,
  fps = 12,
  running,
  draw,
  tag = "",
  className,
}: {
  w: number;
  h: number;
  cell?: number;
  fps?: number;
  running: boolean;
  draw: (paint: Paint, t: number) => void;
  /** Paint again when this changes (a new phase while not running). */
  tag?: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.max(1, Math.round(globalThis.devicePixelRatio || 1));
    const px = cell * dpr;
    canvas.width = w * px;
    canvas.height = h * px;
    const start = performance.now();
    const frame = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const paint: Paint = (x, y, color) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x) * px, Math.round(y) * px, px, px);
      };
      drawRef.current(paint, (performance.now() - start) / 1000);
    };
    frame();
    if (!running || reducedMotion()) return;
    const id = setInterval(frame, 1000 / fps);
    return () => clearInterval(id);
  }, [w, h, cell, fps, running, tag]);

  return <canvas ref={ref} className={className} style={{ width: w * cell, height: h * cell }} aria-hidden="true" />;
}
