// Live HTML on a screen in the world, sharp at any distance: the page draws the text itself at the
// display's resolution, instead of a canvas texture resampled by the 3D frame (which the adaptive
// pixel ratio may also render at a lower resolution).
//
// How: the HTML sits in the page layer under the 3D canvas (layer.tsx), carried onto the plane by
// one CSS matrix3d (projection.ts), and a plane that writes clear pixels cuts a hole in the canvas
// where the screen is. Whatever stands in front of the screen draws over the hole as usual, so a
// person walking past still hides it.
//
// Hybrid, for speed: the caller keeps its texture plane behind this. The HTML is mounted only while
// the screen is large enough on screen to need it (in the walking view, in view, whole in front of
// the camera) and dropped a moment after it no longer is; far away, from the Dollhouse or on a
// hidden floor, the texture shows alone. The hole opens only once the HTML has been laid out, so
// the swap never shows an empty frame.
//
// The HTML is laid out once, at its own size, and never again as the player walks: walking up only
// changes how large it is drawn, so no text, line or "…" moves. For sharpness, its box is sized
// near the on-screen size in steps (`zoomFor`) with the content scaled into it, so a browser that
// rasters a 3D layer at its box size (WebKit) still rasters it at about the size it is seen; a
// scale is not a layout, so a step changes only the raster.
//
// All of it runs in a scene render hook, with this frame's camera, so the HTML never lags the 3D.
// Nothing here takes the mouse.

import { useThree } from "@react-three/fiber";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Matrix4, type Mesh, type Object3D, Vector3 } from "three";
import { modeStore } from "../explore/mode";
import { addRenderHook } from "../world/renderHooks";
import { SCREEN_HOLE } from "./hole";
import { useWorldScreenLayer } from "./layer";
import { cssMatrix, footprint, screenMatrix, type Size, wantHtml, zoomFor } from "./projection";

/** On-screen width (CSS px) at which the HTML comes up, and below which it goes again. */
const SHOW_AT = 180;
const HIDE_BELOW = 140;
/** How long the HTML stays mounted after it is no longer wanted, for a quick return. */
const KEEP_MS = 2500;
/** Frames the HTML is laid out and painted, hidden behind the canvas, before the hole opens. */
const WARM_FRAMES = 2;
/** Runs after culling and the shadow fit. */
const HOOK_ORDER = 100;

const noRaycast = () => undefined;

type Props = {
  /** The plane, metres. */
  width: number;
  height: number;
  /** The HTML's own layout size, CSS px (the plane's aspect). */
  px: Size;
  /** The largest scale it is drawn at (default 1: never above its own size). */
  maxZoom?: number;
  /** How far in front of the parent's origin the hole sits, metres (over the texture plane). */
  z?: number;
  /** Called when the HTML takes over from the texture, and when it hands back. */
  onShown?(shown: boolean): void;
  children: ReactNode;
};

export function ScreenHtml({ width, height, px, maxZoom = 1, z = 0.004, onShown, children }: Props) {
  const layer = useWorldScreenLayer();
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  const hole = useRef<Mesh>(null);
  const [mounted, setMounted] = useState(false);
  const dom = useMemo(() => {
    const el = document.createElement("div");
    el.className = "world-screen";
    const content = document.createElement("div");
    content.className = "world-screen-content";
    el.appendChild(content);
    return { el, content, root: null as Root | null };
  }, []);
  const props = useRef({ width, height, px, maxZoom, onShown });
  props.current = { width, height, px, maxZoom, onShown };

  // The element in the layer, with its own React root (the stores it reads are module state).
  useLayoutEffect(() => {
    if (!layer) return;
    layer.appendChild(dom.el);
    // A fresh container per root: the old root unmounts a moment later (below), and a second mount
    // (React's development double run) must not pass the same container to createRoot again.
    const content = document.createElement("div");
    content.className = "world-screen-content";
    content.style.cssText = dom.content.style.cssText;
    dom.content.replaceWith(content);
    dom.content = content;
    const root = createRoot(content);
    dom.root = root;
    return () => {
      dom.root = null;
      dom.el.remove();
      // Not during this commit: React warns when a root unmounts while another renders.
      queueMicrotask(() => root.unmount());
    };
  }, [layer, dom]);
  useLayoutEffect(() => {
    dom.content.style.width = `${px.w}px`;
    dom.content.style.height = `${px.h}px`;
    dom.root?.render(mounted ? children : null);
  });

  useEffect(() => {
    const viewProj = new Matrix4();
    const matrix = new Matrix4();
    const at = new Vector3();
    const s = { up: false, warm: 0, zoom: 0, mounted: false, offSince: 0, z: "" };
    const down = (mesh: Mesh) => {
      const was = s.up;
      s.up = false;
      s.warm = 0;
      mesh.visible = false;
      delete dom.el.dataset.up;
      if (was) props.current.onShown?.(false);
    };
    const off = addRenderHook(scene, HOOK_ORDER, (_gl, _scene, camera, target) => {
      const mesh = hole.current;
      // Only the main render: not reflection probes or other targets.
      if (!mesh || target) return;
      const { width: w, height: h, px, maxZoom, onShown } = props.current;
      const size = get().size;
      const view = { w: size.width, h: size.height };
      // Drawn at all: the walking view, and the screen and every parent shown.
      let drawn = modeStore.get() === "explore" && "isPerspectiveCamera" in camera;
      for (let o: Object3D | null = mesh.parent; o && drawn; o = o.parent) drawn = o.visible;
      let want = false;
      let ratio = 0;
      if (drawn) {
        viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        const f = footprint(screenMatrix(matrix, viewProj, mesh.matrixWorld, { w, h }, px, view), px, view);
        want = wantHtml(f, s.up || s.warm > 0, SHOW_AT, HIDE_BELOW);
        ratio = f.width / px.w;
      }
      if (!want) {
        if (s.up || s.warm) down(mesh);
        if (s.mounted) {
          const now = performance.now();
          if (!s.offSince) s.offSince = now;
          else if (now - s.offSince > KEEP_MS) {
            s.mounted = false;
            s.zoom = 0;
            setMounted(false);
          }
        }
        return;
      }
      s.offSince = 0;
      if (!s.mounted) {
        s.mounted = true;
        setMounted(true);
      }
      const zoom = zoomFor(ratio, s.zoom, maxZoom);
      if (zoom !== s.zoom) {
        s.zoom = zoom;
        dom.content.style.transform = `scale(${zoom})`;
        dom.el.style.width = `${px.w * zoom}px`;
        dom.el.style.height = `${px.h * zoom}px`;
      }
      screenMatrix(matrix, viewProj, mesh.matrixWorld, { w, h }, { w: px.w * zoom, h: px.h * zoom }, view);
      dom.el.style.transform = cssMatrix(matrix);
      // Nearer screens over farther ones, should two ever overlap on screen.
      const zIndex = String(Math.max(0, 100000 - Math.round(mesh.getWorldPosition(at).distanceTo(camera.position) * 100)));
      if (zIndex !== s.z) dom.el.style.zIndex = s.z = zIndex;
      if (s.up) return;
      // Laid out and painted behind the canvas for a few frames, then the hole opens.
      dom.el.dataset.up = "";
      if (dom.content.firstChild) s.warm++;
      if (s.warm > WARM_FRAMES) {
        s.up = true;
        mesh.visible = true;
        onShown?.(true);
      }
    });
    return () => {
      off();
      if (hole.current) down(hole.current);
    };
  }, [scene, get, dom]);

  return (
    <mesh ref={hole} position-z={z} material={SCREEN_HOLE} visible={false} raycast={noRaycast}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}
