// Shared state between the in-canvas probe (frame sampling, the run) and the DOM overlay.
import { useSyncExternalStore } from "react";
import type { BenchmarkRun } from "./benchmarkRun";
import { perfEnabled, subscribePerf } from "./enabled";
import { RingBuffer } from "./frameStats";
import type { BenchmarkReport } from "./report";

export type RunResult = { report: BenchmarkReport; partial: boolean };

export const perfState = {
  /** Frame times (ms) of the last 120 frames, while stats are collected. */
  frames: new RingBuffer(120),
  /** Counts of the last full frame, shadow and probe passes included. */
  last: { drawCalls: 0, triangles: 0, textures: 0, textureMemoryBytes: 0 },
  programs: 0,
  /** Refresh-rate estimate (Hz): the fastest steady frame rate seen. Drives the frame budget. */
  refreshRate: 0,
  run: null as BenchmarkRun | null,
  /** A seed the overlay asked to start a run with; the probe starts it on its next frame. */
  pendingStart: null as number | null,
  /** The department tower (plot id) the next run goes into instead of the HQ, or null for the HQ. */
  tower: null as string | null,
  result: null as RunResult | null,
  /** A note for the overlay (why a run could not start). */
  message: "",
};

const listeners = new Set<() => void>();
let version = 0;

/** Tells subscribers the run, result or enabled flag changed. */
export function notifyPerf(): void {
  version++;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  const off = subscribePerf(() => {
    enabled = perfEnabled();
    notifyPerf();
  });
  return () => {
    listeners.delete(l);
    off();
  };
};

let enabled = perfEnabled();
/** Re-reads `?perf` and the stored flag (after a chord toggle). */
export const refreshEnabled = () => {
  enabled = perfEnabled();
  notifyPerf();
};

/** Re-renders on run, result and enabled changes. */
export function usePerfVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}
export function usePerfEnabled(): boolean {
  usePerfVersion();
  return enabled;
}
export function usePerfActive(): boolean {
  usePerfVersion();
  return enabled || perfState.run !== null || perfState.pendingStart !== null;
}
