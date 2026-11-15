// Adaptive device pixel ratio: full Retina while the frame budget holds, 0.25 lower after two slow
// 1 s windows, back up after three fast ones. The decision is `stepDpr` (pure); this applies it.
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { initDpr, maxDprFor, stepDpr, type DprState } from "./dprController";
import { dprStore } from "./dprStore";
import { displayRate, frameBudget, p95, percentile } from "./frameStats";
import { perfState } from "./state";

const WINDOW_MS = 1000;
/**
 * A frame longer than this is a stall (loading, compiling, a hidden window), not fill-rate: the
 * window it falls in is thrown away, since resolution can't fix it. GPU-bound frames are 20-40 ms.
 */
const STALL_MS = 100;

/**
 * The display's refresh rate for one window: its median frame rate, snapped to 60 or 120 Hz. The
 * caller keeps the highest seen, because under GPU load the frame rate drops but the screen still
 * refreshes at its own rate, and that rate sets the budget (a 120 Hz screen at 60 fps is over
 * budget). A window with stalls in it says nothing about the refresh rate and is skipped.
 */
export const refreshEstimate = (frameTimes: ArrayLike<number>): number => {
  if (percentile(frameTimes, 0.9) > 40) return 0;
  const rate = displayRate(frameTimes);
  return rate >= 90 ? 120 : rate >= 45 ? 60 : 0;
};

export function AdaptiveDpr() {
  const state = useRef<DprState>(initDpr(dprStore.get()));
  const win = useRef<number[]>([]);
  const acc = useRef(0);
  const last = useRef(0);

  // Start at full resolution for this screen, and start again when the window moves to another one.
  useEffect(() => {
    const reset = () => {
      const max = maxDprFor(window.devicePixelRatio);
      state.current = initDpr(max);
      dprStore.set(max);
      win.current = [];
      acc.current = 0;
    };
    reset();
    let mq: MediaQueryList | null = null;
    const watch = () => {
      mq?.removeEventListener("change", onChange);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener("change", onChange);
    };
    const onChange = () => {
      reset();
      watch();
    };
    watch();
    return () => mq?.removeEventListener("change", onChange);
  }, []);

  useFrame(() => {
    const now = performance.now();
    const ms = last.current ? now - last.current : 0;
    last.current = now;
    if (ms <= 0) return;
    if (ms > STALL_MS) {
      win.current = [];
      acc.current = 0;
      return;
    }
    win.current.push(ms);
    acc.current += ms;
    if (acc.current < WINDOW_MS) return;
    const frames = win.current;
    perfState.refreshRate = Math.max(perfState.refreshRate, refreshEstimate(frames));
    const s = state.current;
    const next = stepDpr(s, { windowP95: p95(frames), budget: frameBudget(perfState.refreshRate), windowMs: acc.current });
    if (next.dpr !== s.dpr) {
      perfState.run?.noteDpr(s.dpr, next.dpr);
      dprStore.set(next.dpr);
    }
    state.current = next;
    win.current = [];
    acc.current = 0;
  });
  return null;
}
