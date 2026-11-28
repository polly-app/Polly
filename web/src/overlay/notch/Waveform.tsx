import { useRef, type RefObject } from "react";
import { brand } from "../../shared/brand";
import { threshold } from "./dither";
import { PixelCanvas } from "./PixelCanvas";

const BARS = 36;
const COLS = BARS * 2 - 1;
const ROWS = 11;

/**
 * The voice while the key is held: pixel bars that scroll in from the right, one a frame, each as
 * tall as the mic was loud. The tip of each bar is dithered, so loud speech reads solid and quiet
 * speech breaks up into pixels. A low breathing floor keeps it alive while you think.
 */
export function Waveform({ levelRef, empty }: { levelRef: RefObject<number>; empty: boolean }) {
  const history = useRef<number[]>(Array.from({ length: BARS }, () => 0));
  const smooth = useRef(0);
  return (
    <div className="cp-wave">
      <PixelCanvas
        className="cp-wave-canvas"
        w={COLS}
        h={ROWS}
        cell={5}
        fps={16}
        running
        draw={(paint, t) => {
          const raw = Math.min(1, Math.max(0, levelRef.current ?? 0));
          smooth.current += (raw - smooth.current) * 0.5;
          // Speech is never flat: each new bar swings a little around the level.
          const v = smooth.current * (0.7 + 0.3 * Math.abs(Math.sin(t * 11.3)));
          history.current.push(v);
          if (history.current.length > BARS) history.current.shift();
          const mid = (ROWS - 1) / 2;
          history.current.forEach((level, b) => {
            const x = b * 2;
            const idle = 0.09 + 0.06 * Math.sin(t * 2.4 + b * 0.42);
            const half = Math.max(idle, level) * (ROWS / 2 + 0.4);
            for (let y = 0; y < ROWS; y++) {
              const d = Math.abs(y - mid);
              const fill = half - d;
              if (fill >= 1) paint(x, y, d <= 1 ? brand.white : brand.lilac);
              else if (fill > 0 && fill > threshold(x, y)) paint(x, y, brand.purple);
            }
          });
        }}
      />
      {empty && <span className="cp-wave-hint">Listening. Click and drag to mark something. Let go of the keys when you&rsquo;re done.</span>}
    </div>
  );
}
