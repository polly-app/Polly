// Where a label chip goes: near its target, never off the page. Pure.

import type { Pt, Rect } from "./guards";

export const MARGIN = 8;
export const GAP = 14;

/**
 * The top-left of a chip of `size` for a target at `at`. Above the target when it fits, else
 * below; centred on it, then pulled inside the page by `MARGIN`. A chip bigger than the page is
 * pinned to the margin (it cannot fit, but it never starts off-screen).
 */
export function placeChip(at: Pt, size: { w: number; h: number }, page: { w: number; h: number }): Pt {
  const above = at.y - GAP - size.h;
  const y = above >= MARGIN ? above : at.y + GAP + 4;
  const fit = (v: number, extent: number, limit: number) => Math.max(MARGIN, Math.min(v, limit - extent - MARGIN));
  return { x: fit(at.x - size.w / 2, size.w, page.w), y: fit(y, size.h, page.h) };
}

export function chipRect(at: Pt, size: { w: number; h: number }, page: { w: number; h: number }): Rect {
  return { ...placeChip(at, size, page), ...size };
}

/** A point pulled onto the page. Used for a pointer or an arrow end that would leave the screen. */
export function clampToPage(p: Pt, page: { w: number; h: number }, margin = 2): Pt {
  return {
    x: Math.max(margin, Math.min(p.x, page.w - margin)),
    y: Math.max(margin, Math.min(p.y, page.h - margin)),
  };
}
