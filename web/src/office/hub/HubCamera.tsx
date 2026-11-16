// The short camera zoom that goes with the tablet. It eases the camera's field of view in while
// the tablet is open and back out when it closes. Field of view (not position) on purpose: the
// follow camera, the orbit controls and the lift ride all own the camera's position at different
// times, and none of them touch its lens, so this works from anywhere without fighting them.

import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { type PerspectiveCamera } from "three";
import { hubUi } from "./hubUi";

/** How far the lens closes: 1 is no zoom. */
const ZOOM = 0.72;
/** Seconds for the zoom in or out. */
const TIME = 0.32;

const reducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function HubCamera() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  /** The lens the scene asked for, kept from before the first zoom; and the zoom, 0 out to 1 in. */
  const lens = useRef<{ base: number; t: number } | null>(null);
  useFrame((_, dt) => {
    if (!camera.isPerspectiveCamera) return;
    const l = (lens.current ??= { base: camera.fov, t: 0 });
    const target = hubUi.get().open && !reducedMotion() ? 1 : 0;
    if (l.t === target) return;
    const step = Math.min(dt, 0.1) / TIME;
    l.t = target > l.t ? Math.min(l.t + step, 1) : Math.max(l.t - step, 0);
    const k = l.t * l.t * (3 - 2 * l.t);
    camera.fov = l.base * (1 + (ZOOM - 1) * k);
    camera.updateProjectionMatrix();
  });
  return null;
}
