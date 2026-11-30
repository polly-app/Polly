// perf.sample and perf.benchmark, on the perf tools' own code (perf/). Draw calls and triangles
// count every pass of a frame (shadows, probes), as the perf overlay counts them: the renderer's
// counters are reset once per frame, not per draw.

import { perfEnabled } from "../perf/enabled";
import { displayRate, frameBudget, median, p95 } from "../perf/frameStats";
import { programCount, sceneTextureMemory } from "../perf/renderStats";
import { LONG_FRAME_MS } from "../perf/report";
import { notifyPerf, perfState, type RunResult } from "../perf/state";
import { onOfficeFrame } from "./canvas";

export type PerfSample = {
  seconds: number;
  frames: number;
  fps: number;
  frameMs: { median: number; p95: number; max: number };
  longFrames: number;
  displayRate: number;
  frameBudget: number;
  drawCalls: { median: number; p95: number; max: number };
  triangles: { median: number; max: number };
  textures: number;
  textureMemoryMB: number;
  programs: number;
  dpr: number;
  size: { width: number; height: number };
};

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The perf overlay's sampler is running (it resets the counters itself, so we read its numbers). */
const perfSampling = () => perfEnabled() || perfState.run !== null || perfState.pendingStart !== null;

export function sample(seconds = 3): Promise<PerfSample> {
  const secs = Math.min(Math.max(Number(seconds) || 3, 0.5), 60);
  return new Promise((resolve, reject) => {
    const ms: number[] = [];
    const calls: number[] = [];
    const tris: number[] = [];
    let last = 0;
    let start = 0;
    let restore: (() => void) | null = null;
    let off: () => void = () => {};
    try {
      off = onOfficeFrame(({ gl, scene }) => {
        if (!restore && !perfSampling()) {
          // Count all passes: stop the per-draw reset and reset here, once a frame.
          const prev = gl.info.autoReset;
          gl.info.autoReset = false;
          gl.info.reset();
          restore = () => (gl.info.autoReset = prev);
          return;
        }
        const now = performance.now();
        const own = !perfSampling();
        if (last) {
          ms.push(now - last);
          calls.push(own ? gl.info.render.calls : perfState.last.drawCalls);
          tris.push(own ? gl.info.render.triangles : perfState.last.triangles);
        } else start = now;
        // Reset on every frame, the first one too: else the first sample holds two frames.
        if (own) gl.info.reset();
        last = now;
        if (now - start < secs * 1000) return;
        off();
        restore?.();
        const tex = sceneTextureMemory(scene);
        const rate = perfState.refreshRate || displayRate(ms);
        const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
        resolve({
          seconds: r1((now - start) / 1000),
          frames: ms.length,
          fps: r1(1000 / mean),
          frameMs: { median: r1(median(ms)), p95: r1(p95(ms)), max: r1(Math.max(...ms)) },
          longFrames: ms.filter((m) => m > LONG_FRAME_MS).length,
          displayRate: r1(rate),
          frameBudget: frameBudget(rate),
          drawCalls: { median: median(calls), p95: p95(calls), max: Math.max(...calls) },
          triangles: { median: median(tris), max: Math.max(...tris) },
          textures: tex.count,
          textureMemoryMB: r1(tex.bytes / 1048576),
          programs: programCount(gl),
          dpr: gl.getPixelRatio(),
          size: { width: gl.domElement.clientWidth, height: gl.domElement.clientHeight },
        });
      });
    } catch (e) {
      reject(e);
    }
  });
}

export type BenchmarkOptions = { seed?: number; tower?: string | null; timeoutMs?: number };

/** The perf overlay's benchmark (perf/BenchmarkRunner.ts), started the way its Start button does. */
export function benchmark(opts: BenchmarkOptions = {}): Promise<RunResult> {
  if (perfState.run || perfState.pendingStart !== null) return Promise.reject(new Error("A benchmark is already running."));
  const seed = opts.seed ?? 1;
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  perfState.tower = opts.tower ?? null;
  perfState.result = null;
  perfState.message = "";
  perfState.pendingStart = seed;
  notifyPerf();
  return new Promise((resolve, reject) => {
    const begun = performance.now();
    const poll = setInterval(() => {
      if (perfState.pendingStart !== null) return; // the probe mounts and takes it on its next frame
      if (perfState.result) {
        clearInterval(poll);
        resolve(perfState.result);
      } else if (!perfState.run) {
        clearInterval(poll);
        reject(new Error(perfState.message || "The benchmark did not start."));
      } else if (performance.now() - begun > timeoutMs) {
        clearInterval(poll);
        perfState.run.stop(true);
        reject(new Error(`The benchmark ran past ${timeoutMs} ms and was stopped.`));
      }
    }, 200);
  });
}
