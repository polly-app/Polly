// The canvas camera: the page is drawn at `zoom` and shifted by (x, y) screen pixels, so a page
// point p shows at p * zoom + (x, y) in the canvas element. Pure.

import type { Box, Point } from "./geom";

export type Camera = { x: number; y: number; zoom: number };

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 64;
/** The steps Cmd+= and Cmd+- go through. */
export const ZOOM_STEPS = [0.02, 0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const toScreen = (c: Camera, p: Point): Point => ({ x: p.x * c.zoom + c.x, y: p.y * c.zoom + c.y });
export const toWorld = (c: Camera, p: Point): Point => ({ x: (p.x - c.x) / c.zoom, y: (p.y - c.y) / c.zoom });

/** Zooms to `zoom`, keeping the page point under the screen point `at` where it is. */
export function zoomAt(c: Camera, at: Point, zoom: number): Camera {
  const z = clampZoom(zoom);
  const w = toWorld(c, at);
  return { zoom: z, x: at.x - w.x * z, y: at.y - w.y * z };
}

export const panBy = (c: Camera, dx: number, dy: number): Camera => ({ ...c, x: c.x + dx, y: c.y + dy });

/** The next zoom step in or out from `zoom`. */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > zoom * 1.001) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < zoom / 1.001) ?? MIN_ZOOM;
}

/**
 * The camera that shows `box` in a viewport of `vw` x `vh`, centred, with `pad` screen pixels
 * around it, never zooming past `maxZoom`.
 */
export function fitBox(box: Box, vw: number, vh: number, pad = 64, maxZoom = 1): Camera {
  const w = Math.max(box.w, 1);
  const h = Math.max(box.h, 1);
  const zoom = clampZoom(Math.min((vw - pad * 2) / w, (vh - pad * 2) / h, maxZoom));
  return { zoom, x: vw / 2 - (box.x + box.w / 2) * zoom, y: vh / 2 - (box.y + box.h / 2) * zoom };
}

/** The page area the viewport shows. */
export function visibleArea(c: Camera, vw: number, vh: number): Box {
  const a = toWorld(c, { x: 0, y: 0 });
  return { x: a.x, y: a.y, w: vw / c.zoom, h: vh / c.zoom };
}

/** How much a wheel event zooms: smooth for pinches and trackpads, steady for mouse wheels. */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const d = deltaMode === 1 ? deltaY * 16 : deltaY;
  return Math.exp(-Math.max(-50, Math.min(50, d)) * 0.006);
}

/** The dot grid's spacing on screen: 20 page px, doubled or halved to stay between 12 and 48 px. */
export function gridSpacing(zoom: number): number {
  let s = 20 * zoom;
  for (let i = 0; i < 20 && s < 12; i++) s *= 2;
  for (let i = 0; i < 20 && s > 48; i++) s /= 2;
  return s;
}


/** The canvas colour on screen: the page's own colour (null when it has none the canvas can use). */
export function canvasColor(pageBackground: string | undefined): string | null {
  return pageBackground && /^#[0-9a-f]{6}/i.test(pageBackground) ? pageBackground.slice(0, 7) : null;
}
