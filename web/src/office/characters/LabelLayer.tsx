// Character labels (Requirement 10): one DOM layer over the canvas instead of one drei `<Html>`
// per character. Characters call `registerLabel(id, node, anchor)`; the layer renders every label's
// content into its own `div` through one React DOM root (portals), and one `useFrame` projects the
// anchors and writes `transform` and `opacity` only when they change by more than 0.5 px or 0.01
// alpha. A label that has faded out gets `display: none` once and then no writes at all.
//
// Placement and size match the old `<Html center distanceFactor={7}>`: centred on the anchor, and
// scaled by 7 / (2 · tan(fov / 2) · distance) with a perspective camera.

import { useFrame, useThree } from "@react-three/fiber";
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MathUtils, type Object3D, type PerspectiveCamera, Vector3 } from "three";
import { recordSpan } from "../perf/report";
import { HIDDEN, type LabelState, stepLabel, wantLabel } from "./labelVisibility";

const DISTANCE_FACTOR = 7;
const PX_EPS = 0.5;
const ALPHA_EPS = 0.01;
/** A change of scale that moves the edge of a ~200 px label by about half a pixel. */
const SCALE_EPS = 0.0025;

type Entry = {
  id: string;
  node: ReactNode;
  anchor: Object3D;
  /** Offset of the label above the anchor's origin, in the anchor's frame. */
  offset: Vector3;
  /** Outer element: positioned and faded by the layer. */
  el: HTMLDivElement;
  /** Inner element: centred on the anchor; the label content renders here. */
  inner: HTMLDivElement;
  state: LabelState;
  x: number;
  y: number;
  scale: number;
  alpha: number;
  displayed: boolean;
};

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function makeElement(): { el: HTMLDivElement; inner: HTMLDivElement } {
  const el = document.createElement("div");
  el.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;display:none;opacity:0;will-change:transform,opacity";
  const inner = document.createElement("div");
  inner.style.transform = "translate3d(-50%,-50%,0)";
  el.appendChild(inner);
  return { el, inner };
}

/**
 * Shows `node` above `anchor` (at `offsetY` in the anchor's frame). Calling it again with the same
 * id updates the content. Returns the function that removes the label.
 */
export function registerLabel(id: string, node: ReactNode, anchor: Object3D, offsetY = 2.25): () => void {
  const existing = entries.get(id);
  if (existing) {
    existing.node = node;
    existing.anchor = anchor;
    existing.offset.set(0, offsetY, 0);
  } else {
    const { el, inner } = makeElement();
    entries.set(id, { id, node, anchor, offset: new Vector3(0, offsetY, 0), el, inner, state: HIDDEN, x: Infinity, y: Infinity, scale: Infinity, alpha: 0, displayed: false });
  }
  emit();
  return () => unregisterLabel(id);
}

export function unregisterLabel(id: string): void {
  const e = entries.get(id);
  if (!e) return;
  entries.delete(id);
  e.el.remove();
  emit();
}

/** Visible only if the anchor and all its ancestors are (hidden floors, offscreen characters). */
function worldVisible(o: Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const world = new Vector3();
const ndc = new Vector3();

/** Mount once inside the Canvas. */
export function LabelLayer() {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const parent = gl.domElement.parentElement;
    if (!parent) return;
    const container = document.createElement("div");
    container.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:10";
    container.className = "label-layer";
    parent.appendChild(container);
    // The React root gets its own detached host: React owns a root's container and clears it on
    // the first commit, which would remove the label elements appended to `container`.
    const root: Root = createRoot(document.createElement("div"));
    const render = () => {
      for (const e of entries.values()) if (e.el.parentElement !== container) container.appendChild(e.el);
      root.render(<>{[...entries.values()].map((e) => createPortal(e.node, e.inner, e.id))}</>);
    };
    render();
    listeners.add(render);
    return () => {
      listeners.delete(render);
      // Unmount after the current render pass (React warns about synchronous unmounts during one).
      queueMicrotask(() => root.unmount());
      container.remove();
    };
  }, [gl]);

  useFrame((state, rawDt) => {
    if (entries.size === 0) return;
    const t0 = performance.now();
    const dt = Math.min(rawDt, 0.1);
    const camera = state.camera as PerspectiveCamera;
    const { width, height } = state.size;
    const fovScale = camera.isPerspectiveCamera ? 2 * Math.tan(MathUtils.degToRad(camera.fov) / 2) : 1;
    for (const e of entries.values()) {
      let want = false;
      let distance = Infinity;
      const projected = worldVisible(e.anchor);
      if (projected) {
        world.copy(e.offset);
        e.anchor.localToWorld(world);
        distance = world.distanceTo(camera.position);
        ndc.copy(world).project(camera);
        const inFrustum = ndc.z < 1 && ndc.z > -1 && Math.abs(ndc.x) <= 1.05 && Math.abs(ndc.y) <= 1.05;
        want = wantLabel(distance, inFrustum);
      }
      const next = stepLabel(e.state, want, dt);
      if (next === e.state && next.alpha === 0) continue; // Hidden and settled: no writes.
      e.state = next;
      const style = e.el.style;
      if (next.alpha === 0) {
        if (e.displayed) {
          style.display = "none";
          style.opacity = "0";
          e.displayed = false;
          e.alpha = 0;
        }
        continue;
      }
      if (!e.displayed) {
        style.display = "";
        e.displayed = true;
      }
      const x = (ndc.x * 0.5 + 0.5) * width;
      const y = (-ndc.y * 0.5 + 0.5) * height;
      const scale = camera.isPerspectiveCamera ? DISTANCE_FACTOR / (fovScale * Math.max(distance, 0.01)) : 1;
      // A label fading out because its character was hidden keeps its last position.
      if (projected && (Math.abs(x - e.x) > PX_EPS || Math.abs(y - e.y) > PX_EPS || Math.abs(scale - e.scale) > SCALE_EPS)) {
        style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${scale.toFixed(4)})`;
        e.x = x;
        e.y = y;
        e.scale = scale;
      }
      if (Math.abs(next.alpha - e.alpha) > ALPHA_EPS || (next.alpha === 1 && e.alpha !== 1)) {
        style.opacity = next.alpha.toFixed(2);
        e.alpha = next.alpha;
      }
    }
    recordSpan("labels", performance.now() - t0); // a no-op unless a benchmark runs
  });

  return null;
}
