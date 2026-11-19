// Once Enter is pressed and the assets are in, compiles every material in the scene for the GPU
// (the slow part of a first frame), so the fly-in and the first steps don't stutter.

import { useThree } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import { useEffect } from "react";
import { useAvailability } from "../explore/mode";
import { introStore, useIntro } from "./introStore";

export function IntroWarmup() {
  const phase = useIntro();
  const availability = useAvailability();
  const active = useProgress((s) => s.active);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const ready = phase === "loading" && !active && availability !== "loading";
  useEffect(() => {
    if (!ready || introStore.warm()) return;
    let cancelled = false;
    const done = () => void (!cancelled && introStore.setWarm());
    // A slow driver must not hold the door shut: go in after a few seconds either way.
    const timer = setTimeout(done, 6000);
    try {
      const compiling = (gl as unknown as { compileAsync?: (s: unknown, c: unknown) => Promise<unknown> }).compileAsync?.(scene, camera);
      if (compiling) compiling.then(done, done);
      else {
        gl.compile(scene, camera);
        done();
      }
    } catch {
      done();
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, gl, scene, camera]);
  return null;
}
