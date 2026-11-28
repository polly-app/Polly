import { createElement as h, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Resolved } from "./anchors";
import type { Page } from "./geometry";
import type { Pt, Shape } from "./guards";
import { clampToPage } from "./placement";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where Polly's cursor was last, page-wide: the next pointer flies from there (or from the notch). */
let last: Pt | null = null;

/** Points on a curve from `a` to `b` that bows up and to the side, for the flight. */
export function flightPath(a: Pt, b: Pt, steps = 14): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bow = Math.min(160, len * 0.28);
  const c = { x: (a.x + b.x) / 2 + (dy / len) * bow, y: (a.y + b.y) / 2 - (dx / len) * bow * 0.4 - bow * 0.5 };
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  });
}

/**
 * Polly's cursor: her own pointer (purple with a white sticker edge), separate from the user's. It
 * flies out of the notch to its first spot along a curve, glides from spot to spot after that, and
 * lands with a small press. The user's own cursor is never moved.
 */
export function Pointer({ shape, resolved, page }: { shape: Shape; resolved: Resolved; page: Page }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const target = resolved.gone || shape.kind !== "pointer" ? null : clampToPage(resolved.at, page);
  const key = target ? `${Math.round(target.x)},${Math.round(target.y)}` : "";

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !target) return;
    const from = last ?? { x: page.w / 2, y: 0 };
    last = target;
    const at = (p: Pt) => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    el.style.transform = at(target);
    if (reducedMotion() || typeof el.animate !== "function") return;
    const far = Math.hypot(target.x - from.x, target.y - from.y);
    if (far < 2) return;
    const path = flightPath(from, target);
    el.animate(
      path.map((p, i) => ({ transform: `${at(p)} rotate(${i === path.length - 1 ? 0 : -8}deg) scale(${i === 0 ? 0.6 : 1})`, offset: i / (path.length - 1) })),
      { duration: Math.min(900, 380 + far * 0.45), easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
    );
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!target) return null;
  return h(
    "div",
    { ref, className: "cp-pointer", "aria-hidden": true },
    h(
      "svg",
      { width: 30, height: 34, viewBox: "-3 -3 30 34" },
      h("path", { className: "cp-pointer-body", d: "M0,0 L0,22 L5.6,16.8 L9.4,25.4 L13.2,23.8 L9.5,15.4 L17,15.4 Z" }),
    ),
    h("span", { className: "cp-pointer-press" }),
  );
}

/** Forget where the cursor was (a guide ended): the next one flies from the notch again. */
export function resetPointer() {
  last = null;
}
