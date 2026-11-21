// Character labels (Requirement 10): one DOM layer over the canvas instead of one drei `<Html>`
// per character. Characters call `registerLabel(id, node, anchor)`; the layer renders every label's
// content into its own `div` through one React DOM root (portals), and one `useFrame` projects the
// anchors and writes `transform` and `opacity` only when they change by more than 0.5 px or 0.01
// alpha. A label that has faded out gets `display: none` once and then no writes at all.
//
// A character's name tag sits a little above its head bone, at one size wherever the character
// is, and shows only while the character is drawn, on screen, and not behind a wall or a floor
// (labelOcclusion.ts). Tags never pile up: nearer tags go first, a farther one that would overlap
// one steps up above it once, and hides if it still overlaps. Other labels (a sign by a door) are
// placed and sized as the old `<Html center distanceFactor={7}>`: centred on the anchor, scaled
// by 7 / (2 · tan(fov / 2) · distance).

import { useFrame, useThree } from "@react-three/fiber";
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MathUtils, type Object3D, type PerspectiveCamera, Vector3 } from "three";
import { recordSpan } from "../perf/report";
import { behindPlayer, headHidden } from "./labelOcclusion";
import { HIDDEN, type LabelState, stepLabel, wantLabel } from "./labelVisibility";

const DISTANCE_FACTOR = 7;
const PX_EPS = 0.5;
const ALPHA_EPS = 0.01;
/** A change of scale that moves the edge of a ~200 px label by about half a pixel. */
const SCALE_EPS = 0.0025;
/** Name tags: their one scale, and the gap between the top of the head bone and the tag's middle. */
const TAG_SCALE = 0.86;
const HEAD_GAP = 0.36;
/** Frames between two occlusion tests of one tag (tests are spread over the frames). */
const OCCLUSION_EVERY = 4;
/** Pixels kept between two tags. */
const TAG_GAP = 4;

type Entry = {
  id: string;
  node: ReactNode;
  anchor: Object3D;
  /** Offset of the label above the anchor's origin, in the anchor's frame. */
  offset: Vector3;
  /** A character's head bone: the label is its name tag (see the top of the file). */
  head: Object3D | null;
  /** Whether the head was behind something at the last test. */
  hidden: boolean;
  /** The tag's size in CSS pixels at scale 1, measured once it shows; 0 until then. */
  w: number;
  h: number;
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
export function registerLabel(id: string, node: ReactNode, anchor: Object3D, offsetY = 2.25, head: Object3D | null = null): () => void {
  const existing = entries.get(id);
  if (existing) {
    existing.node = node;
    existing.anchor = anchor;
    existing.offset.set(0, offsetY, 0);
    existing.head = head;
    existing.w = 0;
  } else {
    const { el, inner } = makeElement();
    entries.set(id, { id, node, anchor, offset: new Vector3(0, offsetY, 0), head, hidden: false, w: 0, h: 0, el, inner, state: HIDDEN, x: Infinity, y: Infinity, scale: Infinity, alpha: 0, displayed: false });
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

/** One frame's answer for a label: where it goes and whether it is wanted. */
type Frame = { e: Entry; want: boolean; projected: boolean; x: number; y: number; scale: number; distance: number };
const frames: Frame[] = [];
const placed: [number, number, number, number][] = [];
let tick = 0;

function overlaps(x0: number, y0: number, x1: number, y1: number): boolean {
  for (const [a0, b0, a1, b1] of placed) if (x0 < a1 + TAG_GAP && x1 + TAG_GAP > a0 && y0 < b1 + TAG_GAP && y1 + TAG_GAP > b0) return true;
  return false;
}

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
    tick++;
    frames.length = 0;
    let k = 0;
    for (const e of entries.values()) {
      k++;
      let want = false;
      let distance = Infinity;
      let x = e.x;
      let y = e.y;
      let scale = e.scale;
      // A name tag follows the head (a hidden body hides it); any other label, its anchor.
      const projected = worldVisible(e.head ?? e.anchor);
      if (projected) {
        if (e.head) {
          e.head.getWorldPosition(world);
          world.y += HEAD_GAP;
        } else {
          world.copy(e.offset);
          e.anchor.localToWorld(world);
        }
        distance = world.distanceTo(camera.position);
        ndc.copy(world).project(camera);
        const inFrustum = ndc.z < 1 && ndc.z > -1 && Math.abs(ndc.x) <= 1.05 && Math.abs(ndc.y) <= 1.05;
        want = wantLabel(distance, inFrustum);
        if (want && e.head) {
          // The player's own body, every frame (it moves with the camera); walls, every few frames.
          const overPlayer = behindPlayer(camera.position, world);
          world.y -= HEAD_GAP;
          if ((tick + k) % OCCLUSION_EVERY === 0) e.hidden = headHidden(camera.position, world);
          if (overPlayer || behindPlayer(camera.position, world)) want = false;
          world.y += HEAD_GAP;
        }
        if (e.head && e.hidden) want = false;
        x = (ndc.x * 0.5 + 0.5) * width;
        y = (-ndc.y * 0.5 + 0.5) * height;
        scale = e.head ? TAG_SCALE : camera.isPerspectiveCamera ? DISTANCE_FACTOR / (fovScale * Math.max(distance, 0.01)) : 1;
      }
      frames.push({ e, want, projected, x, y, scale, distance });
    }

    // Name tags, nearest first: one that would overlap a nearer one steps up once, else hides.
    frames.sort((a, b) => a.distance - b.distance);
    placed.length = 0;
    for (const f of frames) {
      const e = f.e;
      if (!e.head || !f.want || !f.projected || e.w === 0) continue;
      const w = (e.w * f.scale) / 2;
      const h = e.h * f.scale;
      let y = f.y;
      if (overlaps(f.x - w, y - h / 2, f.x + w, y + h / 2)) {
        y -= h + TAG_GAP;
        if (overlaps(f.x - w, y - h / 2, f.x + w, y + h / 2)) {
          f.want = false;
          continue;
        }
      }
      f.y = y;
      placed.push([f.x - w, y - h / 2, f.x + w, y + h / 2]);
    }

    frames.forEach((f, rank) => {
      const e = f.e;
      const next = stepLabel(e.state, f.want, dt);
      if (next === e.state && next.alpha === 0) return; // Hidden and settled: no writes.
      e.state = next;
      const style = e.el.style;
      if (next.alpha === 0) {
        if (e.displayed) {
          style.display = "none";
          style.opacity = "0";
          e.displayed = false;
          e.alpha = 0;
        }
        return;
      }
      if (!e.displayed) {
        style.display = "";
        e.displayed = true;
      }
      // Measured once per content, the first frame it shows (its size at scale 1).
      if (e.head && e.w === 0) {
        e.w = e.inner.offsetWidth;
        e.h = e.inner.offsetHeight;
      }
      // Nearer tags draw over farther ones.
      const z = String(1000 - rank);
      if (style.zIndex !== z) style.zIndex = z;
      // A label fading out because its character was hidden keeps its last position.
      if (f.projected && (Math.abs(f.x - e.x) > PX_EPS || Math.abs(f.y - e.y) > PX_EPS || Math.abs(f.scale - e.scale) > SCALE_EPS)) {
        style.transform = `translate3d(${f.x.toFixed(1)}px,${f.y.toFixed(1)}px,0) scale(${f.scale.toFixed(4)})`;
        e.x = f.x;
        e.y = f.y;
        e.scale = f.scale;
      }
      if (Math.abs(next.alpha - e.alpha) > ALPHA_EPS || (next.alpha === 1 && e.alpha !== 1)) {
        style.opacity = next.alpha.toFixed(2);
        e.alpha = next.alpha;
      }
    });
    recordSpan("labels", performance.now() - t0); // a no-op unless a benchmark runs
  });

  return null;
}
