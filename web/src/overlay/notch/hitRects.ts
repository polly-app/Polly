// Hit rectangles: the parts of the page the user can point at. The app keeps the panel
// click-through (`ignoresMouseEvents`) except while the pointer is inside one of these, so a click
// anywhere else reaches the app below. Rects are in page points, origin at the top left.

import type { Rect, Size } from "./shape";

export type { Rect };

/**
 * Cleans measured rects for the app: rounds outward to whole points (so a rect never covers less
 * than the part), clamps to the page, drops empty ones and exact repeats. Idle gives `[]`:
 * nothing is clickable, so every click passes through.
 */
export function computeHitRects(parts: readonly Rect[], page: Size, pad = 0): Rect[] {
  const out: Rect[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (![p.x, p.y, p.w, p.h].every(Number.isFinite)) continue;
    const x0 = Math.max(0, Math.floor(p.x - pad));
    const y0 = Math.max(0, Math.floor(p.y - pad));
    const x1 = Math.min(page.w, Math.ceil(p.x + p.w + pad));
    const y1 = Math.min(page.h, Math.ceil(p.y + p.h + pad));
    if (x1 <= x0 || y1 <= y0) continue;
    const r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const key = `${r.x},${r.y},${r.w},${r.h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export function sameRects(a: readonly Rect[], b: readonly Rect[]): boolean {
  return a.length === b.length && a.every((r, i) => r.x === b[i].x && r.y === b[i].y && r.w === b[i].w && r.h === b[i].h);
}

export function pointInRects(x: number, y: number, rects: readonly Rect[]): boolean {
  return rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

/**
 * Sends `overlay.hitRects` to the app, only when the list changed. The first report is always
 * sent (even `[]`), so the app starts from a known state.
 */
export function createHitRectReporter(send: (msg: { type: "overlay.hitRects"; rects: Rect[] }) => void) {
  let last: Rect[] | null = null;
  return (rects: Rect[]) => {
    if (last && sameRects(last, rects)) return;
    last = rects;
    send({ type: "overlay.hitRects", rects });
  };
}
