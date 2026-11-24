// Pure drawing maths for the shapes (page points). No DOM.

import type { Pt, Rect } from "./guards";
import { clampToPage } from "./placement";

export type Page = { w: number; h: number };

/** The area a box, circle, ring or underline wraps: the element's frame, or a default around the point. */
export function areaOf(at: Pt, rect: Rect | undefined, to: Pt | undefined, pad: number): Rect {
  if (to) {
    const x = Math.min(at.x, to.x);
    const y = Math.min(at.y, to.y);
    return { x, y, w: Math.max(8, Math.abs(to.x - at.x)), h: Math.max(8, Math.abs(to.y - at.y)) };
  }
  const r = rect ?? { x: at.x - 48, y: at.y - 24, w: 96, h: 48 };
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

/** A gentle curve from `from` to `to`, and the head's two barbs at `to`. Both ends stay on the page. */
export function arrow(from: Pt, to: Pt, page: Page): { d: string; head: string } {
  const a = clampToPage(from, page);
  const b = clampToPage(to, page);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // The control point sits to the side of the middle, by a tenth of the length.
  const c = { x: (a.x + b.x) / 2 - (dy / len) * len * 0.1, y: (a.y + b.y) / 2 + (dx / len) * len * 0.1 };
  const tx = b.x - c.x;
  const ty = b.y - c.y;
  const tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl;
  const uy = ty / tl;
  const size = Math.min(12, len / 2);
  const barb = (sign: number) => {
    const cos = Math.cos(0.5);
    const sin = Math.sin(0.5) * sign;
    return `${(b.x - size * (ux * cos - uy * sin)).toFixed(1)},${(b.y - size * (uy * cos + ux * sin)).toFixed(1)}`;
  };
  return {
    d: `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`,
    head: `M${barb(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)} L${barb(-1)}`,
  };
}

/** A cursor-like arrow with its tip at 0,0. */
export const POINTER_PATH = "M0,0 L0,17 L4.4,13.2 L7.4,20 L10.2,18.8 L7.3,12.2 L13,12.2 Z";

export const CHIP_H = 26;
/** Width of a label chip: an estimate from its text, so placement needs no measuring. */
export const chipWidth = (text: string) => Math.round(28 + text.length * 7.6);
