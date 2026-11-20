// Bringing files into a design and taking them out. Pure parts: SVG icons with simple paths become
// vector layers (anything richer stays a picture), Polly design files become pages, and a frame
// becomes a standalone HTML page. The editor adds uploads and downloads around them.

import { LIMITS, problems } from "../../shared/design/ops";
import { lineSvg, nodeCss, styleAttr, vectorSvg, type AssetUrl } from "../../shared/design/style";
import type { DesignDoc, DesignNode, NodeInput, Op, VectorPath } from "../../shared/design/types";
import { nodeInput } from "./clipboard";

// --- SVG ------------------------------------------------------------------------------------------

type El = { name: string; attrs: Record<string, string>; children: El[]; text: string };

/** A small XML reader, enough for icon SVGs. Null when the markup does not parse. */
export function parseXml(src: string): El | null {
  const text = src
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  const root: El = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: El[] = [root];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let last = 0;
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    stack[stack.length - 1].text += text.slice(last, m.index);
    last = tag.lastIndex;
    const [, close, name, attrText, self] = m;
    if (close) {
      if (stack.length < 2 || stack[stack.length - 1].name !== name) return null;
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attr = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    for (let a = attr.exec(attrText); a; a = attr.exec(attrText)) attrs[a[1]] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    const el: El = { name, attrs, children: [], text: "" };
    stack[stack.length - 1].children.push(el);
    if (!self) stack.push(el);
  }
  if (stack.length !== 1) return null;
  return root.children.length === 1 ? root.children[0] : null;
}

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");

const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
  orange: "#ffa500",
  yellow: "#ffff00",
  purple: "#800080",
  transparent: "none",
};

/** An SVG paint as a vector path's paint ("none", "current", or #rrggbb[aa]); null when unknown. */
export function svgPaint(v: string): string | null {
  const s = v.trim().toLowerCase();
  if (s === "none") return "none";
  if (s === "currentcolor") return "current";
  if (NAMED[s]) return NAMED[s];
  if (/^#[0-9a-f]{3}$/.test(s)) return "#" + [...s.slice(1)].map((c) => c + c).join("");
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s)) return s;
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (rgb) {
    const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    let out = "#" + hex(+rgb[1]) + hex(+rgb[2]) + hex(+rgb[3]);
    if (rgb[4] !== undefined) {
      const a = rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
      if (a < 1) out += hex(a * 255);
    }
    return out;
  }
  return null;
}

const SKIP = new Set(["title", "desc", "metadata"]);
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;
const n = (v: string | undefined, fallback = 0) => {
  const f = parseFloat(v ?? "");
  return Number.isFinite(f) ? f : fallback;
};

type Inherited = { fill: string; stroke: string; strokeWidth: number; cap: VectorPath["cap"]; join: VectorPath["join"]; fillRule: VectorPath["fillRule"] };

function styleOf(el: El): Record<string, string> {
  const out: Record<string, string> = { ...el.attrs };
  for (const part of (el.attrs.style ?? "").split(";")) {
    const [k, ...v] = part.split(":");
    if (k && v.length) out[k.trim()] = v.join(":").trim();
  }
  return out;
}

/** The path data of a basic shape. */
function shapeD(el: El): string | null {
  const a = el.attrs;
  switch (el.name) {
    case "path":
      return a.d ?? null;
    case "rect": {
      const x = n(a.x);
      const y = n(a.y);
      const w = n(a.width);
      const h = n(a.height);
      if (w <= 0 || h <= 0) return null;
      let rx = Math.min(n(a.rx, n(a.ry)), w / 2);
      let ry = Math.min(n(a.ry, n(a.rx)), h / 2);
      if (rx <= 0 || ry <= 0) rx = ry = 0;
      if (!rx) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    }
    case "circle":
    case "ellipse": {
      const cx = n(a.cx);
      const cy = n(a.cy);
      const rx = el.name === "circle" ? n(a.r) : n(a.rx);
      const ry = el.name === "circle" ? n(a.r) : n(a.ry);
      if (rx <= 0 || ry <= 0) return null;
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
    }
    case "line":
      return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
    case "polyline":
    case "polygon": {
      const pts = (a.points ?? "").trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4 || pts.some((p) => !Number.isFinite(p))) return null;
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i + 1 < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
      return el.name === "polygon" ? d + "Z" : d;
    }
  }
  return null;
}

/**
 * An SVG as a vector layer when it is simple: paths and basic shapes, in plain groups, with flat
 * colours (no transforms, gradients, masks, text, images or styles). Null otherwise (the file is
 * then imported as a picture).
 */
export function svgToVector(src: string, name = "Vector"): NodeInput | null {
  if (src.length > 200_000) return null;
  const svg = parseXml(src);
  if (!svg || svg.name !== "svg") return null;
  const vb = (svg.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  let viewBox: [number, number, number, number];
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) viewBox = vb as [number, number, number, number];
  else {
    const w = n(svg.attrs.width);
    const h = n(svg.attrs.height);
    if (w <= 0 || h <= 0) return null;
    viewBox = [0, 0, w, h];
  }
  const paths: VectorPath[] = [];
  const root = styleOf(svg);
  const base: Inherited = { fill: "#000000", stroke: "none", strokeWidth: 1, cap: "butt", join: "miter", fillRule: "nonzero" };
  const inherit = (s: Record<string, string>, up: Inherited): Inherited | null => {
    const out = { ...up };
    if (s.fill !== undefined) {
      const p = svgPaint(s.fill);
      if (p === null) return null;
      out.fill = p;
    }
    if (s.stroke !== undefined) {
      const p = svgPaint(s.stroke);
      if (p === null) return null;
      out.stroke = p;
    }
    if (s["stroke-width"] !== undefined) out.strokeWidth = n(s["stroke-width"], 1);
    if (s["stroke-linecap"]) out.cap = (["butt", "round", "square"] as const).find((c) => c === s["stroke-linecap"]) ?? out.cap;
    if (s["stroke-linejoin"]) out.join = (["miter", "round", "bevel"] as const).find((c) => c === s["stroke-linejoin"]) ?? out.join;
    if (s["fill-rule"]) out.fillRule = s["fill-rule"] === "evenodd" ? "evenodd" : "nonzero";
    if (s["clip-rule"] === undefined) {
      /* ignored */
    }
    return out;
  };
  const top = inherit(root, base);
  if (!top) return null;
  const walk = (el: El, up: Inherited): boolean => {
    if (SKIP.has(el.name)) return true;
    const s = styleOf(el);
    if (s.transform || s.mask || s["clip-path"] || s.filter || (s.opacity && n(s.opacity, 1) !== 1)) return false;
    const mine = inherit(s, up);
    if (!mine) return false;
    if (el.name === "g") return el.children.every((c) => walk(c, mine));
    if (el.name === "defs") return el.children.length === 0;
    if (!SHAPES.has(el.name)) return false;
    const d = shapeD(el);
    if (!d || !PATH_D.test(d) || d.length > LIMITS.d) return false;
    if (mine.fill === "none" && mine.stroke === "none") return true;
    // Lines and polylines have no fill area.
    const fill = el.name === "line" || el.name === "polyline" ? "none" : mine.fill;
    paths.push({ d: d.trim(), fill, stroke: mine.stroke, strokeWidth: mine.stroke === "none" ? 0 : mine.strokeWidth, cap: mine.cap, join: mine.join, fillRule: mine.fillRule });
    return paths.length <= LIMITS.paths;
  };
  if (!svg.children.every((c) => walk(c, top))) return null;
  if (!paths.length) return null;
  const w = n(svg.attrs.width, viewBox[2]) || viewBox[2];
  const h = n(svg.attrs.height, viewBox[3]) || viewBox[3];
  return { type: "vector", name, w, h, viewBox, paths, color: "#000000" };
}

/** The natural size of an SVG (its width and height, or its view box), for importing as a picture. */
export function svgSize(src: string): { w: number; h: number } | null {
  const svg = parseXml(src);
  if (!svg || svg.name !== "svg") return null;
  const vb = (svg.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  const w = n(svg.attrs.width, vb.length === 4 ? vb[2] : 0);
  const h = n(svg.attrs.height, vb.length === 4 ? vb[3] : 0);
  return w > 0 && h > 0 ? { w, h } : null;
}

// --- Polly design files ---------------------------------------------------------------------------

/** A Polly design file from JSON text, or a plain reason it is not one. */
export function readDesignJson(text: string): { doc: DesignDoc } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: "That file is not JSON." };
  }
  const d = raw as Partial<DesignDoc>;
  if (!d || typeof d !== "object" || !Array.isArray(d.pages) || !d.nodes || typeof d.nodes !== "object") return { error: "That JSON is not a Polly design file." };
  const doc: DesignDoc = { schema: 1, name: typeof d.name === "string" ? d.name : "Imported", pages: d.pages, nodes: d.nodes, references: Array.isArray(d.references) ? d.references : [] };
  const bad = problems(doc);
  if (bad.length) return { error: `That design file is damaged: ${bad[0]}.` };
  return { doc };
}

/** Ops that add a design file's pages (and their layers) to another file, every id temporary. */
export function importDocOps(src: DesignDoc): Op[] {
  const ops: Op[] = [];
  src.pages.forEach((page, i) => {
    const pid = `$page${i}`;
    ops.push({ op: "page.create", page: { id: pid, name: page.name, background: page.background } });
    for (const id of page.children) if (src.nodes[id]) ops.push({ op: "create", parent: pid, node: nodeInput(src, id) });
  });
  return ops;
}

// --- Export ---------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One node and its children as HTML with inline styles (the editor's drawing, as markup). */
export function nodeHtml(doc: DesignDoc, id: string, assetUrl: AssetUrl, top = true): string {
  const node = doc.nodes[id];
  if (!node) return "";
  const parent = top ? undefined : doc.nodes[node.parent];
  const css = nodeCss(top ? ({ ...node, x: 0, y: 0, rotation: 0 } as DesignNode) : node, parent, assetUrl);
  if (top) css.position = "relative";
  let inner = "";
  if (node.type === "frame" || node.type === "group") inner = node.children.map((c) => nodeHtml(doc, c, assetUrl, false)).join("");
  else if (node.type === "text") inner = esc(node.text);
  else if (node.type === "line") inner = lineSvg(node);
  else if (node.type === "vector") inner = vectorSvg(node);
  const name = esc(node.name).replace(/"/g, "&quot;");
  return `<div data-name="${name}" style="${styleAttr(css).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">${inner}</div>`;
}

/** A standalone HTML page showing one frame (or layer). */
export function frameHtmlPage(doc: DesignDoc, id: string, assetUrl: AssetUrl): string {
  const node = doc.nodes[id];
  const title = esc(node?.name ?? doc.name);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>html,body{margin:0;padding:0}body{display:flex;justify-content:center;padding:24px;background:#f5f5f5;-webkit-font-smoothing:antialiased}</style>
</head>
<body>
${nodeHtml(doc, id, assetUrl)}
</body>
</html>
`;
}

/** A file name for an export: the layer (or file) name, the scale, the extension. */
export function exportName(name: string, format: string, scale?: number): string {
  const base = name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Design";
  return `${base}${scale && scale > 1 ? `@${scale}x` : ""}.${format}`;
}

/** What kind of file the editor is being handed. */
export function fileKind(name: string, type: string): "image" | "svg" | "json" | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (type === "image/svg+xml" || ext === "svg") return "svg";
  if (/^image\/(png|jpeg|webp|gif)$/.test(type) || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (type === "application/json" || ext === "json") return "json";
  return null;
}

/** Fits a picture's natural size into at most `max` px on its long side. */
export function fitSize(w: number, h: number, max = 800): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 200, h: 200 };
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}
