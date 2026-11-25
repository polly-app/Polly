// A design node as CSS, in one place: the editor draws every node as an element with these
// styles, and the backend's HTML export (`design/style.py`) writes the same declarations. Both
// pass `fixtures/style.json`. Pure.
//
// Keys are CSS property names (kebab-case); values are strings. Numbers are rounded to 2 decimals
// (alpha to 3) the same way on both sides: floor(n * 100 + 0.5) / 100, written without trailing
// zeros.

import { fontCss } from "./presets";
import type { DesignNode, Effect, LineNode, Paint, ParentNode, Radius, Stroke, TextNode, VectorNode } from "./types";

export type Css = Record<string, string>;
/** Where an asset's picture is loaded from (a blob URL in the editor, a file in an export). */
export type AssetUrl = (asset: string) => string;

const round = (n: number, places: number) => {
  const f = 10 ** places;
  const v = Math.floor(n * f + 0.5) / f;
  return v === 0 ? 0 : v;
};

/** A number for CSS: at most 2 decimals, no trailing zeros. */
export const fmt = (n: number): string => String(round(n, 2));
export const px = (n: number): string => (round(n, 2) === 0 ? "0" : `${fmt(n)}px`);

/** A colour with an extra opacity: `#rrggbb` when opaque, else `rgba(r, g, b, a)`. */
export function rgba(hex: string, opacity = 1): string {
  const h = hex.length === 4 ? "#" + [...hex.slice(1)].map((c) => c + c).join("") : hex;
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  const a = round((h.length === 9 ? parseInt(h.slice(7, 9), 16) / 255 : 1) * opacity, 3);
  return a >= 1 ? h.slice(0, 7).toLowerCase() : `rgba(${r}, ${g}, ${b}, ${String(a)})`;
}

const cssString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r]/g, "")}"`;

/** Whether `node` is placed by its parent's auto layout (not by x and y). */
export function inFlow(node: DesignNode, parent: DesignNode | undefined): boolean {
  return !!parent && parent.type === "frame" && parent.layout.mode !== "none" && !node.absolute;
}

const hasFills = (n: DesignNode): n is Extract<DesignNode, { fills: Paint[] }> => "fills" in n;
const hasStroke = (n: DesignNode): n is Extract<DesignNode, { stroke: Stroke | null }> => "stroke" in n;
const hasRadius = (n: DesignNode): n is Extract<DesignNode, { radius: Radius }> => "radius" in n;

function radiusCss(r: Radius): string | null {
  if (Array.isArray(r)) return r.every((v) => v === 0) ? null : r.map(px).join(" ");
  return r ? px(r) : null;
}

const stops = (list: { at: number; color: string }[], opacity: number) => list.map((s) => `${rgba(s.color, opacity)} ${fmt(s.at * 100)}%`).join(", ");

/** The visible fills as CSS background layers, top layer first (CSS order). */
function backgrounds(fills: Paint[], assetUrl: AssetUrl): Css {
  const layers = fills.filter((p) => p.visible && (p.type !== "image" || p.asset)).reverse();
  if (!layers.length) return {};
  const image: string[] = [];
  const size: string[] = [];
  const repeat: string[] = [];
  const position: string[] = [];
  for (const p of layers) {
    if (p.type === "solid") {
      const c = rgba(p.color, p.opacity);
      image.push(`linear-gradient(${c}, ${c})`);
    } else if (p.type === "linear") image.push(`linear-gradient(${fmt(p.angle)}deg, ${stops(p.stops, p.opacity)})`);
    else if (p.type === "radial") image.push(`radial-gradient(${stops(p.stops, p.opacity)})`);
    else image.push(`url(${cssString(assetUrl(p.asset))})`);
    if (p.type === "image") {
      size.push(p.fit === "fill" ? "100% 100%" : p.fit === "tile" ? "auto" : p.fit);
      repeat.push(p.fit === "tile" ? "repeat" : "no-repeat");
    } else {
      size.push("100% 100%");
      repeat.push("no-repeat");
    }
    position.push("center");
  }
  return { "background-image": image.join(", "), "background-size": size.join(", "), "background-repeat": repeat.join(", "), "background-position": position.join(", ") };
}

function strokeCss(s: Stroke | null): Css {
  if (!s || s.width <= 0) return {};
  const offset = s.align === "inside" ? -s.width : s.align === "center" ? -s.width / 2 : 0;
  return { outline: `${px(s.width)} ${s.dashed ? "dashed" : "solid"} ${rgba(s.color)}`, "outline-offset": px(offset) };
}

function effectsCss(node: DesignNode): Css {
  if (node.type === "group") return {};
  const effects = (node.effects as Effect[]).filter((e) => e.visible);
  const out: Css = {};
  const filters: string[] = [];
  const shadows: string[] = [];
  const textShadows: string[] = [];
  for (const e of effects) {
    if (e.type === "layer-blur") filters.push(`blur(${px(e.blur)})`);
    else if (e.type === "background-blur") {
      out["backdrop-filter"] = `blur(${px(e.blur)})`;
      out["-webkit-backdrop-filter"] = `blur(${px(e.blur)})`;
    } else if (node.type === "text") {
      if (e.type === "drop-shadow") textShadows.push(`${px(e.x)} ${px(e.y)} ${px(e.blur)} ${rgba(e.color)}`);
    } else if (node.type === "line" || node.type === "vector") {
      if (e.type === "drop-shadow") filters.push(`drop-shadow(${px(e.x)} ${px(e.y)} ${px(e.blur)} ${rgba(e.color)})`);
    } else if (e.type === "drop-shadow" || e.type === "inner-shadow") {
      shadows.push(`${e.type === "inner-shadow" ? "inset " : ""}${px(e.x)} ${px(e.y)} ${px(e.blur)} ${px(e.spread)} ${rgba(e.color)}`);
    }
  }
  if (shadows.length) out["box-shadow"] = shadows.join(", ");
  if (textShadows.length) out["text-shadow"] = textShadows.join(", ");
  if (filters.length) out.filter = filters.join(" ");
  return out;
}

const FLEX_ALIGN = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;
const FLEX_JUSTIFY = { start: "flex-start", center: "center", end: "flex-end", "space-between": "space-between" } as const;

/** The size declarations of one axis. */
function axis(node: DesignNode, parent: DesignNode | undefined, which: "h" | "v"): Css {
  const prop = which === "h" ? "width" : "height";
  const value = which === "h" ? node.w : node.h;
  let mode = node.sizing[which];
  // Hug only fits content a frame lays out, or text; fill only inside auto layout.
  if (mode === "hug" && !(node.type === "text" || (node.type === "frame" && node.layout.mode !== "none"))) mode = "fixed";
  if (mode === "fill" && !inFlow(node, parent)) mode = "fixed";

  if (mode === "fixed") return { [prop]: px(value) };
  if (mode === "hug") return { [prop]: which === "h" ? "max-content" : "auto" };
  // fill
  const p = parent as ParentNode & { layout: { mode: string } };
  const main = (p.layout.mode === "row") === (which === "h");
  if (main) return { flex: "1 1 0px", [which === "h" ? "min-width" : "min-height"]: "0" };
  return { "align-self": "stretch", [prop]: "auto" };
}

/** CSS for a node, given its parent node (undefined at the top of a page). */
export function nodeCss(node: DesignNode, parent: DesignNode | undefined, assetUrl: AssetUrl): Css {
  const css: Css = { "box-sizing": "border-box" };
  if (!node.visible) css.display = "none";

  if (inFlow(node, parent)) {
    css.position = "relative";
    css["flex-shrink"] = "0";
  } else {
    css.position = "absolute";
    css.left = px(node.x);
    css.top = px(node.y);
  }
  Object.assign(css, axis(node, parent, "h"), axis(node, parent, "v"));
  // A fill on the main axis grows and shrinks from a zero basis; no separate shrink rule.
  if (css.flex) delete css["flex-shrink"];
  const turn: string[] = [];
  if (node.rotation) turn.push(`rotate(${fmt(node.rotation)}deg)`);
  // Older files have no flip fields: read as not flipped.
  if (node.type !== "group" && (node.flipX || node.flipY)) turn.push(`scale(${node.flipX ? -1 : 1}, ${node.flipY ? -1 : 1})`);
  if (turn.length) css.transform = turn.join(" ");
  if (node.opacity < 1) css.opacity = fmt(node.opacity);

  if (node.type === "ellipse") css["border-radius"] = "50%";
  else if (hasRadius(node)) {
    const r = radiusCss(node.radius);
    if (r) css["border-radius"] = r;
  }
  if (node.type !== "text" && hasFills(node)) Object.assign(css, backgrounds(node.fills, assetUrl));
  if (node.type !== "line" && hasStroke(node)) Object.assign(css, strokeCss(node.stroke));
  Object.assign(css, effectsCss(node));

  if (node.type === "frame") {
    if (node.clip) css.overflow = "hidden";
    const l = node.layout;
    if (l.mode !== "none") {
      css.display = node.visible ? "flex" : "none";
      css["flex-direction"] = l.mode;
      if (l.gap) css.gap = px(l.gap);
      if (l.padding.some((p) => p)) css.padding = l.padding.map(px).join(" ");
      css["align-items"] = FLEX_ALIGN[l.align];
      css["justify-content"] = FLEX_JUSTIFY[l.justify];
      if (l.wrap) css["flex-wrap"] = "wrap";
    }
  }
  if (node.type === "image" && node.asset) {
    css["background-image"] = `url(${cssString(assetUrl(node.asset))})`;
    css["background-size"] = node.fit === "fill" ? "100% 100%" : node.fit;
    css["background-repeat"] = "no-repeat";
    css["background-position"] = "center";
  }
  if (node.type === "text") Object.assign(css, textCss(node));
  if (node.type === "line" || node.type === "vector") css.overflow = "visible";
  return css;
}

function textCss(node: TextNode): Css {
  const css: Css = {
    "font-family": fontCss(node.font),
    "font-size": px(node.size),
    "font-weight": String(node.weight),
    "line-height": node.lineHeight ? px(node.lineHeight) : "normal",
    "text-align": node.align,
    "white-space": node.sizing.h === "hug" ? "pre" : "pre-wrap",
    "overflow-wrap": "break-word",
    display: node.visible ? "flex" : "none",
    "flex-direction": "column",
    "justify-content": node.valign === "middle" ? "center" : node.valign === "bottom" ? "flex-end" : "flex-start",
  };
  if (node.italic) css["font-style"] = "italic";
  if (node.letterSpacing) css["letter-spacing"] = px(node.letterSpacing);
  if (node.decoration !== "none") css["text-decoration"] = node.decoration === "strike" ? "line-through" : "underline";
  if (node.case !== "none") css["text-transform"] = node.case === "upper" ? "uppercase" : node.case === "lower" ? "lowercase" : "capitalize";
  // The top visible colour shows, as the fill list reads (top first) and as shapes stack them.
  const fill = [...node.fills].reverse().find((p) => p.visible && p.type === "solid");
  css.color = fill && fill.type === "solid" ? rgba(fill.color, fill.opacity) : "transparent";
  return css;
}

/** A CSS map as a React style object ("background-image" to backgroundImage, "-webkit-x" to WebkitX). */
export function reactStyle(css: Css): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(css)) out[k.replace(/^-webkit-/, "Webkit-").replace(/-([a-z])/gi, (_m, c: string) => c.toUpperCase())] = v;
  return out;
}

/** A CSS map as an inline `style` attribute value, keys in sorted order. */
export function styleAttr(css: Css): string {
  return Object.keys(css)
    .sort()
    .map((k) => `${k}: ${css[k]}`)
    .join("; ");
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A line's drawing: an SVG as wide as the line, centred on it, arrow heads drawn as paths. */
export function lineSvg(node: LineNode): string {
  const s = node.stroke;
  const width = s ? Math.max(s.width, 0) : 0;
  const head = node.arrowStart !== "none" || node.arrowEnd !== "none" ? Math.max(width * 3, 6) : 0;
  const h = Math.max(width, head * 2, 1);
  const y = h / 2;
  const color = s ? rgba(s.color) : "transparent";
  const dash = s?.dashed ? ` stroke-dasharray="${fmt(width * 3)} ${fmt(width * 2)}"` : "";
  const parts = [`<line x1="0" y1="${fmt(y)}" x2="${fmt(node.w)}" y2="${fmt(y)}" stroke="${color}" stroke-width="${fmt(width)}"${dash}/>`];
  const arrow = (tipX: number, dir: 1 | -1) =>
    `<path d="M ${fmt(tipX - dir * head)} ${fmt(y - head / 2)} L ${fmt(tipX)} ${fmt(y)} L ${fmt(tipX - dir * head)} ${fmt(y + head / 2)}" fill="none" stroke="${color}" stroke-width="${fmt(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (node.arrowEnd === "arrow") parts.push(arrow(node.w, 1));
  if (node.arrowStart === "arrow") parts.push(arrow(0, -1));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(node.w)}" height="${fmt(h)}" viewBox="0 0 ${fmt(node.w)} ${fmt(h)}" style="position: absolute; left: 0; top: ${fmt(-y)}px; overflow: visible">${parts.join("")}</svg>`;
}

/** A vector's drawing: its paths in its view box, stretched to the node's box. */
export function vectorSvg(node: VectorNode): string {
  const paint = (c: string) => (c === "none" ? "none" : c === "current" ? rgba(node.color) : rgba(c));
  const paths = node.paths
    .map(
      (p) =>
        `<path d="${attr(p.d)}" fill="${paint(p.fill)}" stroke="${paint(p.stroke)}" stroke-width="${fmt(p.strokeWidth)}" stroke-linecap="${p.cap}" stroke-linejoin="${p.join}" fill-rule="${p.fillRule}"/>`,
    )
    .join("");
  const [x, y, w, h] = node.viewBox;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)}" preserveAspectRatio="none" style="display: block; overflow: visible">${paths}</svg>`;
}
