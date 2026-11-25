// The empty space screen up close: the same drawing as its picture (emptyScreen.ts), running live
// at about 30 frames a second while it is mounted (only near the screen, on the player's floor).

import { useEffect, useRef } from "react";
import { drawEmptyScreen, emptyFonts, H, W } from "./emptyScreen";

export function EmptyScreenLive({ width, height }: { width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = 0;
    let live = true;
    const start = performance.now();
    const frame = (now: number) => {
      if (!live) return;
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      drawEmptyScreen(ctx, (now - start) / 1000);
    };
    drawEmptyScreen(ctx, 0);
    void emptyFonts().then(() => {
      if (live) raf = requestAnimationFrame(frame);
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, []);
  return <canvas ref={ref} width={W} height={H} style={{ width, height, display: "block" }} />;
}
