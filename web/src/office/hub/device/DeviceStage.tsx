// The tablet's stage: the dimmed, blurred world behind, the DOM screen (`children`), and the 3D
// iPad canvas over it. The DOM screen is laid out flat at its rest rectangle; every frame this
// measures that rectangle (the 3D iPad sizes itself around it) and gives the screen the CSS 3D
// transform that matches the iPad's pose. At rest the transform is none,
// so text stays sharp. The stage stays up after closing until the iPad is fully lowered.
//
// The canvas is created once, when the browser is idle after load, and kept: opening never waits
// for a WebGL context or shader compile. It renders only while the tablet is shown.

import { Canvas } from "@react-three/fiber";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Matrix4, NeutralToneMapping, Vector2 } from "three";
import { talkView } from "../../talk/talkCamera";
import { hubUi } from "../hubUi";
import { type DeviceShared, IPad } from "./IPad";
import { blankPose, DEVICE_FOV, domTransform, isGone, layoutFromDom, poseAt, screenMatrix, syncClock } from "./motion";
import "./device.css";

const m = new Matrix4();

/**
 * `layout` "talk": the tablet stands at the right of the window, upright, with the person the user
 * sits with left of it (office/talk); the world on that side stays clear.
 */
export function DeviceStage({ open, layout = "full", onDismiss, children }: { open: boolean; layout?: "full" | "talk"; onDismiss: () => void; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const [warm, setWarm] = useState(false);
  if (open && !shown) setShown(true);
  if (shown && !warm) setWarm(true);

  const stage = useRef<HTMLDivElement>(null);
  const device = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const shared = useRef<DeviceShared>({ layout: null, pointer: new Vector2() });

  // Create the canvas while idle, so the first open is as smooth as the rest.
  useEffect(() => {
    if (warm) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setWarm(true), { timeout: 3000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => setWarm(true), 1500);
    return () => window.clearTimeout(id);
  }, [warm]);

  // While shown: follow the pointer, and drive the DOM side of the pose each frame. A layout
  // effect, so the screen never paints once untransformed before the first frame.
  useLayoutEffect(() => {
    if (!shown) return;
    const pose = blankPose();
    let radius = 23;
    const readRadius = () => {
      const screen = device.current?.firstElementChild;
      if (screen) radius = parseFloat(getComputedStyle(screen).borderTopLeftRadius) || 0;
    };
    readRadius();
    const ro = new ResizeObserver(readRadius);
    if (device.current) ro.observe(device.current);
    const move = (e: PointerEvent) => {
      shared.current.pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
    };
    window.addEventListener("pointermove", move, { passive: true });
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const c = syncClock(hubUi.get().open, now);
      poseAt(c, now, pose);
      const st = stage.current;
      const dv = device.current;
      if (st && dv) {
        const l = layoutFromDom(st.clientWidth, st.clientHeight, dv.offsetLeft, dv.offsetTop, dv.offsetWidth, dv.offsetHeight, radius, shared.current.layout ?? undefined);
        shared.current.layout = l;
        // The camera holds the person's face in the middle of what the tablet leaves free.
        if (st.dataset.layout === "talk") talkView.leftEdge = Math.max(0.2, (dv.offsetLeft - dv.offsetWidth * 0.03) / Math.max(st.clientWidth, 1));
        st.style.perspective = `${l.perspective.toFixed(2)}px`;
        dv.style.transform = domTransform(l, pose, screenMatrix(l, pose, m));
        dv.style.opacity = pose.opacity < 1 ? pose.opacity.toFixed(3) : "";
      }
      if (dim.current) dim.current.style.opacity = pose.dim.toFixed(3);
      if (glass.current) glass.current.style.opacity = pose.opacity.toFixed(3);
      if (isGone(c, now)) {
        setShown(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", move);
    };
  }, [shown]);

  return (
    <div
      className="hub-backdrop"
      ref={stage}
      hidden={!shown && !warm}
      data-shown={shown || undefined}
      data-open={open || undefined}
      data-layout={layout}
      inert={!open}
      aria-hidden={!open}
      onKeyDown={(e) => e.stopPropagation()}
      // Beside someone, a click on the world (their face) never ends the conversation by accident.
      onPointerDown={(e) => e.target === e.currentTarget && layout !== "talk" && onDismiss()}
    >
      <div className="hub-dim" ref={dim} />
      {shown && (
        <div className="hub-device" ref={device} role="dialog" aria-label="Your tablet" aria-modal="true">
          {children}
        </div>
      )}
      {warm && (
        <div className="hub-device-canvas" ref={glass} aria-hidden>
          <Canvas
            frameloop={shown ? "always" : "demand"}
            dpr={[1, 2]}
            gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
            camera={{ fov: DEVICE_FOV, near: 0.02, far: 6, position: [0, 0, 0], rotation: [0, 0, 0] }}
            onCreated={({ gl }) => {
              gl.toneMapping = NeutralToneMapping;
              gl.setClearColor(0x000000, 0);
            }}
          >
            <IPad shared={shared} />
          </Canvas>
        </div>
      )}
    </div>
  );
}
