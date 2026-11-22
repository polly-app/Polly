// The maths for showing live HTML on a screen in the world (ScreenHtml.tsx). Pure: three.js
// matrices in, numbers out, no DOM.
//
// A screen is a plane `m` metres wide and tall, centred on its object, facing the object's +z. Its
// HTML is laid out at `px` CSS pixels, top-left origin. One CSS matrix3d carries every pixel of it
// to where the plane lands in the viewport: element px -> plane metres -> world -> clip -> viewport
// px. The browser does the perspective divide, so the page draws the text itself, at the display's
// own resolution, whatever resolution the 3D frame is rendered at.

import { Matrix4, Vector4 } from "three";

export type Size = { w: number; h: number };

/**
 * The element-to-viewport matrix (column-major, as CSS matrix3d reads it): `viewProj` is the
 * camera's projection x view, `world` the plane's world matrix, `view` the viewport in CSS px.
 */
export function screenMatrix(out: Matrix4, viewProj: Matrix4, world: Matrix4, m: Size, px: Size, view: Size): Matrix4 {
  const sx = m.w / px.w;
  const sy = m.h / px.h;
  // Element px (x right, y down) onto the plane (x right, y up, centred), metres.
  const toPlane = PLANE.set(sx, 0, 0, -m.w / 2, 0, -sy, 0, m.h / 2, 0, 0, 1, 0, 0, 0, 0, 1);
  // Clip space to viewport px (y down). z passes through, which keeps the matrix invertible.
  const toView = VIEW.set(view.w / 2, 0, 0, view.w / 2, 0, -view.h / 2, 0, view.h / 2, 0, 0, 1, 0, 0, 0, 0, 1);
  return out.multiplyMatrices(toView, viewProj).multiply(world).multiply(toPlane);
}

const PLANE = new Matrix4();
const VIEW = new Matrix4();
const CORNER = new Vector4();

/** The CSS for a matrix from `screenMatrix`. */
export function cssMatrix(m: Matrix4): string {
  const e = m.elements;
  let s = "matrix3d(";
  for (let i = 0; i < 16; i++) s += (Math.abs(e[i]) < 1e-12 ? 0 : e[i]) + (i < 15 ? "," : ")");
  return s;
}

export type Footprint = {
  /** False when a corner is at or behind the camera: the plane cannot be drawn as one piece. */
  ok: boolean;
  /** The width the plane takes on screen, CSS px (its longer projected horizontal edge). */
  width: number;
  /** Whether any of it is inside the viewport. */
  inView: boolean;
};

/** Where the plane lands, from the matrix `screenMatrix` made with the same `px`. */
export function footprint(matrix: Matrix4, px: Size, view: Size, minDepth = 0.05): Footprint {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [u, v] of [
    [0, 0],
    [px.w, 0],
    [px.w, px.h],
    [0, px.h],
  ] as const) {
    CORNER.set(u, v, 0, 1).applyMatrix4(matrix);
    // w is the depth along the view direction (perspective camera).
    if (!(CORNER.w > minDepth)) return { ok: false, width: 0, inView: false };
    xs.push(CORNER.x / CORNER.w);
    ys.push(CORNER.y / CORNER.w);
  }
  const width = Math.max(Math.hypot(xs[1] - xs[0], ys[1] - ys[0]), Math.hypot(xs[2] - xs[3], ys[2] - ys[3]));
  const inView = Math.max(...xs) > 0 && Math.min(...xs) < view.w && Math.max(...ys) > 0 && Math.min(...ys) < view.h;
  return { ok: true, width, inView };
}

/** The scale steps the HTML is drawn into its box at: its own size times one of these. */
export const ZOOM_STEPS = [0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * The scale to draw the HTML into its box at, so it is rastered close to the size it takes on
 * screen (a browser may raster a 3D-transformed layer at its box size and scale the bitmap, which
 * blurs when the two differ much). The HTML's layout never changes with it. `ratio` is the
 * on-screen width over the HTML's own width. Goes up at once when the screen grows past the
 * current step, and down only once it is well under it, so walking about does not raster it again
 * and again.
 */
export function zoomFor(ratio: number, current: number, max: number): number {
  const steps = ZOOM_STEPS.filter((z) => z <= max + 1e-9);
  const top = steps[steps.length - 1] ?? 1;
  const want = steps.find((z) => z >= ratio) ?? top;
  if (current <= 0) return want;
  if (want > current) return want;
  // Down only when the next step down still covers it with room to spare.
  if (want < current && ratio < current * 0.7) return want;
  return current;
}

/**
 * Whether the HTML should be up: the plane is whole in front of the camera, in view, and large
 * enough on screen for its detail to matter (below that the texture shows it as well).
 * `shown` is the current answer, for hysteresis.
 */
export function wantHtml(f: Footprint, shown: boolean, showAt: number, hideBelow: number): boolean {
  if (!f.ok || !f.inView) return false;
  return f.width >= (shown ? hideBelow : showAt);
}
