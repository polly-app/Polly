// The in-canvas half of the perf tools: Adaptive_DPR (always), and frame and render sampling plus the
// benchmark tick (only while the overlay is on or a run is active). Mounted inside <Canvas>.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { AdaptiveDpr } from "./AdaptiveDpr";
import { startBenchmark } from "./BenchmarkRunner";
import { programCount, sceneTextureMemory } from "./renderStats";
import { notifyPerf, perfState, usePerfActive } from "./state";

/** Texture scans walk the scene's materials: once a second is plenty. */
const TEXTURE_SCAN_MS = 1000;

function StatsSampler() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const last = useRef(0);
  const scanAt = useRef(0);

  // Count every pass of a frame (shadows, reflection probes): reset once per frame, here.
  useEffect(() => {
    const prev = gl.info.autoReset;
    gl.info.autoReset = false;
    gl.info.reset();
    return () => {
      gl.info.autoReset = prev;
      perfState.frames.clear();
    };
  }, [gl]);

  useFrame(() => {
    const now = performance.now();
    const ms = last.current ? now - last.current : 0;
    last.current = now;
    if (ms > 0) perfState.frames.push(ms);
    const l = perfState.last;
    l.drawCalls = gl.info.render.calls;
    l.triangles = gl.info.render.triangles;
    gl.info.reset();
    perfState.programs = programCount(gl);
    if (now - scanAt.current > TEXTURE_SCAN_MS) {
      scanAt.current = now;
      const t = sceneTextureMemory(scene);
      l.textures = t.count;
      l.textureMemoryBytes = t.bytes;
    }
    const seed = perfState.pendingStart;
    if (seed !== null) {
      perfState.pendingStart = null;
      startBenchmark(seed, gl);
      notifyPerf();
      return;
    }
    if (ms > 0) {
      perfState.run?.tick({
        frameMs: ms,
        drawCalls: l.drawCalls,
        triangles: l.triangles,
        textures: l.textures,
        textureMemoryBytes: l.textureMemoryBytes,
        programs: perfState.programs,
      });
    }
  });
  return null;
}

export function PerfProbe() {
  const active = usePerfActive();
  return (
    <>
      <AdaptiveDpr />
      {active && <StatsSampler />}
    </>
  );
}
