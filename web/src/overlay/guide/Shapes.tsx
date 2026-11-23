import { createElement as h, type ReactNode } from "react";
import type { Resolved } from "./anchors";
import { arrow, areaOf, CHIP_H, chipWidth, type Page } from "./geometry";
import type { Pt, Shape } from "./guards";
import { placeChip } from "./placement";

// Each stroke is drawn twice: a wide dark halo under the coloured line, so it reads on a light
// app and on a dark one (requirement 4.10). Colours come from the CSS tokens in guide.css.
const stroke = (key: string, props: Record<string, unknown>, tag: "path" | "rect" | "ellipse" = "path"): ReactNode => [
  h(tag, { key: `${key}h`, className: "cp-halo", ...props }),
  h(tag, { key: `${key}i`, className: "cp-ink", ...props }),
];

/** One shape as SVG parts (a chip is HTML, see `Chip`). `gone` shapes fade out with a transition. */
export function ShapeSvg({ shape, resolved, page, index }: { shape: Shape; resolved: Resolved; page: Page; index: number }): ReactNode {
  if (shape.kind === "label" || shape.kind === "badge" || shape.kind === "pointer") return null;
  const k = `s${index}`;
  const cls = `cp-shape${resolved.gone ? " is-gone" : ""}`;
  if (resolved.gone) return h("g", { key: k, className: cls });
  const { at, to, rect } = resolved;
  let body: ReactNode = null;
  if (shape.kind === "arrow" && to) {
    const a = arrow(at, to, page);
    body = [stroke(`${k}a`, { d: a.d, fill: "none" }), stroke(`${k}b`, { d: a.head, fill: "none" })];
  } else if (shape.kind === "box") {
    const r = areaOf(at, rect, to, 6);
    body = stroke(k, { x: r.x, y: r.y, width: r.w, height: r.h, rx: 6, fill: "none", strokeDasharray: "7 5" }, "rect");
  } else if (shape.kind === "circle" || shape.kind === "ring") {
    const r = areaOf(at, rect, undefined, 8);
    const rx = Math.max(22, r.w / 2);
    const ry = Math.max(22, r.h / 2);
    // The ring is dashed and appears once (guide.css); the circle is a plain line.
    body = stroke(k, { cx: r.x + r.w / 2, cy: r.y + r.h / 2, rx, ry, fill: "none", strokeDasharray: shape.kind === "ring" ? "6 5" : undefined }, "ellipse");
  } else if (shape.kind === "underline") {
    const r = areaOf(at, rect, undefined, 2);
    const y = r.y + r.h;
    const end = to ?? { x: r.x + r.w, y };
    body = stroke(k, { d: `M${r.x},${y} L${end.x},${to ? end.y : y}`, fill: "none" });
  }
  return h("g", { key: k, className: `${cls} cp-${shape.kind}` }, body);
}

/** A label or badge chip, kept inside the page. Not clickable: clicks pass through it. */
export function Chip({ shape, resolved, page, index }: { shape: Shape; resolved: Resolved; page: Page; index: number }): ReactNode {
  if ((shape.kind !== "label" && shape.kind !== "badge") || resolved.gone) return null;
  const text = shape.kind === "badge" ? String(shape.n) : (shape.text ?? "");
  const size = { w: shape.kind === "badge" ? CHIP_H : chipWidth(text), h: CHIP_H };
  // A badge sits at the target's top-left corner, a label near the target.
  const anchor: Pt = shape.kind === "badge" && resolved.rect ? { x: resolved.rect.x, y: resolved.rect.y + size.h + 8 } : resolved.at;
  const p = placeChip(anchor, size, page);
  return h("div", { key: `c${index}`, className: `cp-chip cp-chip-${shape.kind}`, style: { left: p.x, top: p.y, width: size.w, height: size.h } }, text);
}
