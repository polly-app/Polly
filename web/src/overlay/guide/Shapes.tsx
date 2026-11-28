import { createElement as h, type ReactNode } from "react";
import type { Resolved } from "./anchors";
import { arrow, areaOf, CHIP_H, chipWidth, type Page } from "./geometry";
import type { Pt, Shape } from "./guards";
import { placeChip } from "./placement";

// Each stroke is drawn twice: a wide ink halo under the yellow line, so it reads on a light app and
// on a dark one (requirement 4.10). Both draw themselves on (`pathLength` 1, a dash offset that runs
// to 0, guide.css), so a shape is sketched in front of the user rather than appearing.
const stroke = (key: string, props: Record<string, unknown>, tag: "path" | "rect" | "ellipse" = "path", draw = true): ReactNode => [
  h(tag, { key: `${key}h`, className: `cp-halo${draw ? " cp-draw" : ""}`, pathLength: draw ? 1 : undefined, ...props }),
  h(tag, { key: `${key}i`, className: `cp-ink${draw ? " cp-draw" : ""}`, pathLength: draw ? 1 : undefined, ...props }),
];

/** The arrow's head: a filled triangle at `to`, along the curve's last direction. */
function head(from: Pt, to: Pt, page: Page): string {
  const a = arrow(from, to, page);
  // The last control point is in the curve's path: "M ax,ay Q cx,cy bx,by".
  const m = /Q([-\d.]+),([-\d.]+)\s+([-\d.]+),([-\d.]+)/.exec(a.d);
  const c = m ? { x: Number(m[1]), y: Number(m[2]) } : from;
  const b = m ? { x: Number(m[3]), y: Number(m[4]) } : to;
  const len = Math.hypot(b.x - c.x, b.y - c.y) || 1;
  const ux = (b.x - c.x) / len;
  const uy = (b.y - c.y) / len;
  const size = 13;
  const back = { x: b.x - ux * size, y: b.y - uy * size };
  const side = { x: -uy * size * 0.55, y: ux * size * 0.55 };
  return `M${b.x.toFixed(1)},${b.y.toFixed(1)} L${(back.x + side.x).toFixed(1)},${(back.y + side.y).toFixed(1)} L${(back.x - side.x).toFixed(1)},${(back.y - side.y).toFixed(1)} Z`;
}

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
    body = [stroke(`${k}a`, { d: a.d, fill: "none" }), h("path", { key: `${k}hd`, className: "cp-head", d: head(at, to, page) })];
  } else if (shape.kind === "box") {
    const r = areaOf(at, rect, to, 6);
    body = [
      h("rect", { key: `${k}f`, className: "cp-box-fill", x: r.x, y: r.y, width: r.w, height: r.h, rx: 8 }),
      stroke(k, { x: r.x, y: r.y, width: r.w, height: r.h, rx: 8, fill: "none" }, "rect", false),
    ];
  } else if (shape.kind === "circle" || shape.kind === "ring") {
    const r = areaOf(at, rect, undefined, 8);
    const rx = Math.max(22, r.w / 2);
    const ry = Math.max(22, r.h / 2);
    const c = { cx: r.x + r.w / 2, cy: r.y + r.h / 2 };
    body =
      shape.kind === "ring"
        ? [
            // "Click here": a dashed ring that turns slowly, and a ripple that keeps going out.
            h("ellipse", { key: `${k}p`, className: "cp-ripple", ...c, rx, ry }),
            stroke(k, { ...c, rx, ry, fill: "none" }, "ellipse", false),
          ]
        : stroke(k, { ...c, rx, ry, fill: "none" }, "ellipse");
  } else if (shape.kind === "underline") {
    const r = areaOf(at, rect, undefined, 2);
    const y = r.y + r.h + 1;
    const end = to ?? { x: r.x + r.w, y };
    body = h("path", { key: k, className: "cp-mark cp-draw", pathLength: 1, d: `M${r.x},${y} L${end.x},${to ? end.y : y}` });
  }
  return h("g", { key: k, className: `${cls} cp-${shape.kind}` }, body);
}

/** A label or badge chip, kept inside the page. Not clickable: clicks pass through it. */
export function Chip({ shape, resolved, page, index }: { shape: Shape; resolved: Resolved; page: Page; index: number }): ReactNode {
  if ((shape.kind !== "label" && shape.kind !== "badge") || resolved.gone) return null;
  const text = shape.kind === "badge" ? String(shape.n) : (shape.text ?? "");
  const size = { w: shape.kind === "badge" ? CHIP_H : chipWidth(text), h: CHIP_H };
  // A badge sits at the target's top-left corner, a label near the target.
  const r = resolved.rect;
  // A point target (from a picture) has no size: keep the label clear of a ring drawn round it.
  let anchor: Pt = shape.kind === "badge" && r ? { x: r.x, y: r.y + size.h + 8 } : r ? resolved.at : { x: resolved.at.x, y: resolved.at.y - 22 };
  let p = placeChip(anchor, size, page);
  if (shape.kind === "label" && r) {
    // A label of an element sits clear of it: above its top edge, or under its bottom one.
    const top = { x: r.x + r.w / 2, y: r.y - 2 };
    p = placeChip(top, size, page);
    anchor = top;
    if (p.y + size.h > r.y) {
      anchor = { x: top.x, y: r.y + r.h + 2 };
      p = { x: p.x, y: Math.min(page.h - size.h - 8, r.y + r.h + 14) };
    }
  }
  const above = p.y + size.h <= anchor.y;
  // The tail points at the target: its x is where the target is, inside the chip.
  const tail = Math.max(12, Math.min(size.w - 12, anchor.x - p.x));
  return h(
    "div",
    {
      key: `c${index}`,
      className: `cp-chip cp-chip-${shape.kind}${shape.kind === "label" ? (above ? " is-above" : " is-below") : ""}`,
      style: { left: p.x, top: p.y, minWidth: size.w, height: size.h, "--tail": `${tail}px` },
    },
    text,
  );
}
