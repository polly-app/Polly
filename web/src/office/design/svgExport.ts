// A frame or a selection as SVG, from what the editor drew: boxes from the layer elements
// (offsetLeft/Top/Width/Height, which the canvas zoom does not touch), text broken into lines
// exactly where the editor wraps it (measured on an unscaled copy off screen). Fills (solid,
// gradients, pictures embedded as data URLs), strokes, radii (each corner as a path), clipping,
// rotation and flips, opacity, drop and inner shadows (as the filter chain Figma writes), blur,
// lines and vectors. Pasted into Figma it becomes editable layers; read back by `svgToLayers` it
// becomes the same layers again (frames, text boxes and composite shapes carry data-* hints).

import { fontCss } from "../../shared/design/presets";
import type { DesignNode, Effect, FrameNode, ImageNode, LineNode, Paint, Radius, Stroke, TextNode, VectorNode } from "../../shared/design/types";
import type { Controller } from "./controller";
import { type Box, boundsOf, type Mat, mul } from "./geom";
import { roots } from "./hit";
import { TEXT_ASCENT } from "./svgImport";

const n2 = (v: number) => {
  const o = Math.round(v * 100) / 100;
  return String(o === 0 ? 0 : o);
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** #rrggbb and an opacity from #rrggbb[aa] and an extra opacity. */
function colorParts(hex: string, opacity = 1): { color: string; opacity: number } {
  const a = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1;
  return { color: hex.slice(0, 7), opacity: Math.round(a * opacity * 1000) / 1000 };
}

type Ctx = { ctl: Controller; defs: string[]; n: number; images: Map<string, string> };
const nextId = (c: Ctx, p: string) => `${p}${++c.n}`;

/** Every asset a set of layers shows, as data URLs. */
async function loadImages(ctl: Controller, ids: string[]): Promise<Map<string, string>> {
  const assets = new Set<string>();
  const walk = (id: string) => {
    const n = ctl.doc.nodes[id];
    if (!n || !n.visible) return;
    if (n.type === "image" && n.asset) assets.add(n.asset);
    if ("fills" in n) for (const p of n.fills) if (p.type === "image" && p.visible && p.asset) assets.add(p.asset);
    if (n.type === "frame" || n.type === "group") n.children.forEach(walk);
  };
  ids.forEach(walk);
  const out = new Map<string, string>();
  await Promise.all(
    [...assets].map(async (a) => {
      try {
        const url = await ctl.api.assetUrl(ctl.deptId, a);
        const blob = await (await fetch(url)).blob();
        out.set(
          a,
          await new Promise<string>((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result));
            r.onerror = () => rej(r.error);
            r.readAsDataURL(blob);
          }),
        );
      } catch {
        /* left out */
      }
    }),
  );
  return out;
}

/** The SVG of the given layers: one frame as itself, several in the box around them. */
export async function exportSvg(ctl: Controller, ids: string[]): Promise<string> {
  const doc = ctl.doc;
  const top = roots(doc, ids).filter((id) => doc.nodes[id]?.visible);
  if (!top.length) throw new Error("Nothing visible to export.");
  const ctx: Ctx = { ctl, defs: [], n: 0, images: await loadImages(ctl, top) };
  let w: number;
  let h: number;
  let body: string;
  let name: string;
  if (top.length === 1 && doc.nodes[top[0]].type === "frame") {
    const b = ctl.boxOf(top[0]);
    w = b.w;
    h = b.h;
    name = doc.nodes[top[0]].name;
    body = nodeSvg(ctx, top[0], "");
  } else {
    const box: Box = boundsOf(top.flatMap((id) => ctl.corners(id)));
    w = box.w;
    h = box.h;
    name = top.length === 1 ? doc.nodes[top[0]].name : "Selection";
    const shift: Mat = [1, 0, 0, 1, -box.x, -box.y];
    body = top
      .map((id) => {
        const m = mul(shift, ownMatrixOnPage(ctl, id));
        return nodeSvg(ctx, id, `matrix(${m.map(n2).join(" ")})`);
      })
      .join("");
  }
  const defs = ctx.defs.length ? `<defs>${ctx.defs.join("")}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n2(w)}" height="${n2(h)}" viewBox="0 0 ${n2(w)} ${n2(h)}" fill="none" data-name="${esc(name)}">${body}${defs}</svg>`;
}

/** A layer's own place on the page as a matrix: its local (0..w, 0..h) to the page. */
function ownMatrixOnPage(ctl: Controller, id: string): Mat {
  return ctl.worldMatrix(id);
}

/** A layer's place in its parent: translate, then turn and mirror about its centre. */
function localTransform(n: DesignNode, b: Box): string {
  const parts = [`translate(${n2(b.x)} ${n2(b.y)})`];
  const fx = n.type !== "group" && n.flipX;
  const fy = n.type !== "group" && n.flipY;
  if (n.rotation || fx || fy) {
    parts.push(`translate(${n2(b.w / 2)} ${n2(b.h / 2)})`);
    if (n.rotation) parts.push(`rotate(${n2(n.rotation)})`);
    if (fx || fy) parts.push(`scale(${fx ? -1 : 1} ${fy ? -1 : 1})`);
    parts.push(`translate(${n2(-b.w / 2)} ${n2(-b.h / 2)})`);
  }
  return parts.join(" ");
}

function nodeSvg(ctx: Ctx, id: string, transform: string | null): string {
  const ctl = ctx.ctl;
  const n = ctl.doc.nodes[id];
  if (!n || !n.visible) return "";
  const b = ctl.boxOf(id);
  const t = transform === null ? localTransform(n, b) : transform;
  const common = `${t ? ` transform="${t}"` : ""}${n.opacity < 1 ? ` opacity="${n2(n.opacity)}"` : ""} data-name="${esc(n.name)}"`;
  const w = b.w;
  const h = n.type === "line" ? 0 : b.h;
  switch (n.type) {
    case "group":
      return `<g${common}>${n.children.map((c) => nodeSvg(ctx, c, null)).join("")}</g>`;
    case "frame":
      return frameSvg(ctx, n, w, h, common);
    case "rect":
    case "ellipse":
      return shapeSvg(ctx, n, w, h, common);
    case "image":
      return imageSvg(ctx, n, w, h, common);
    case "line":
      return lineSvgOut(ctx, n, w, common);
    case "vector":
      return vectorSvgOut(ctx, n, w, h, common);
    case "text":
      return textSvg(ctx, n, w, h, common);
  }
}

// --- Geometry ---------------------------------------------------------------------------------------

/** A box's outline with a radius, as an element (rect or a path for per-corner radii). */
function outline(x: number, y: number, w: number, h: number, r: Radius, ellipse: boolean, attrs: string): string {
  if (ellipse) return `<ellipse cx="${n2(x + w / 2)}" cy="${n2(y + h / 2)}" rx="${n2(Math.max(0, w / 2))}" ry="${n2(Math.max(0, h / 2))}"${attrs}/>`;
  if (!Array.isArray(r) || r.every((v) => v === r[0])) {
    const rr = Math.min(Array.isArray(r) ? r[0] : r, w / 2, h / 2);
    return `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(Math.max(0, w))}" height="${n2(Math.max(0, h))}"${rr > 0 ? ` rx="${n2(rr)}"` : ""}${attrs}/>`;
  }
  const lim = Math.min(w / 2, h / 2);
  const [tl, tr, br, bl] = r.map((v) => Math.max(0, Math.min(v, lim)));
  const d = `M${n2(x + tl)} ${n2(y)}H${n2(x + w - tr)}${tr ? `A${n2(tr)} ${n2(tr)} 0 0 1 ${n2(x + w)} ${n2(y + tr)}` : ""}V${n2(y + h - br)}${br ? `A${n2(br)} ${n2(br)} 0 0 1 ${n2(x + w - br)} ${n2(y + h)}` : ""}H${n2(x + bl)}${bl ? `A${n2(bl)} ${n2(bl)} 0 0 1 ${n2(x)} ${n2(y + h - bl)}` : ""}V${n2(y + tl)}${tl ? `A${n2(tl)} ${n2(tl)} 0 0 1 ${n2(x + tl)} ${n2(y)}` : ""}Z`;
  return `<path d="${d}"${attrs}/>`;
}

/** The fill attribute for a paint over a w x h box (defs added as needed). */
function paintAttr(ctx: Ctx, p: Paint, w: number, h: number): string | null {
  if (!p.visible) return null;
  if (p.type === "solid") {
    const c = colorParts(p.color, p.opacity);
    return ` fill="${c.color}"${c.opacity < 1 ? ` fill-opacity="${n2(c.opacity)}"` : ""}`;
  }
  const stops = (list: { at: number; color: string }[]) =>
    list
      .map((s) => {
        const c = colorParts(s.color);
        return `<stop offset="${n2(s.at)}" stop-color="${c.color}"${c.opacity < 1 ? ` stop-opacity="${n2(c.opacity)}"` : ""}/>`;
      })
      .join("");
  if (p.type === "linear") {
    // The CSS gradient line: through the centre at the angle, as long as the box needs.
    const th = (p.angle * Math.PI) / 180;
    const dx = Math.sin(th);
    const dy = -Math.cos(th);
    const L = Math.abs(w * dx) + Math.abs(h * dy);
    const id = nextId(ctx, "g");
    ctx.defs.push(
      `<linearGradient id="${id}" x1="${n2(w / 2 - (dx * L) / 2)}" y1="${n2(h / 2 - (dy * L) / 2)}" x2="${n2(w / 2 + (dx * L) / 2)}" y2="${n2(h / 2 + (dy * L) / 2)}" gradientUnits="userSpaceOnUse">${stops(p.stops)}</linearGradient>`,
    );
    return ` fill="url(#${id})"${p.opacity < 1 ? ` fill-opacity="${n2(p.opacity)}"` : ""}`;
  }
  if (p.type === "radial") {
    const id = nextId(ctx, "g");
    ctx.defs.push(`<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.7071">${stops(p.stops)}</radialGradient>`);
    return ` fill="url(#${id})"${p.opacity < 1 ? ` fill-opacity="${n2(p.opacity)}"` : ""}`;
  }
  const data = ctx.images.get(p.asset);
  if (!data) return null;
  const id = nextId(ctx, "p");
  const par = p.fit === "contain" ? "xMidYMid meet" : p.fit === "fill" ? "none" : "xMidYMid slice";
  ctx.defs.push(`<pattern id="${id}" patternContentUnits="objectBoundingBox" width="1" height="1"><image href="${data}" width="1" height="1" preserveAspectRatio="${par}"/></pattern>`);
  return ` fill="url(#${id})"`;
}

/** A stroke drawn as SVG does (centred), moved in or out to match its alignment. */
function strokeShape(s: Stroke | null, w: number, h: number, r: Radius, ellipse: boolean): string {
  if (!s || s.width <= 0) return "";
  const c = colorParts(s.color);
  const off = s.align === "inside" ? s.width / 2 : s.align === "outside" ? -s.width / 2 : 0;
  const rr: Radius = Array.isArray(r) ? (r.map((v) => Math.max(0, v - off)) as [number, number, number, number]) : Math.max(0, r - off);
  const dash = s.dashed ? ` stroke-dasharray="${n2(s.width * 3)} ${n2(s.width * 2)}"` : "";
  return outline(off, off, w - off * 2, h - off * 2, rr, ellipse, ` data-role="stroke" data-align="${s.align}" data-width="${n2(s.width)}" fill="none" stroke="${c.color}"${c.opacity < 1 ? ` stroke-opacity="${n2(c.opacity)}"` : ""} stroke-width="${n2(s.width)}"${dash}`);
}

/** Shadows and blur as a filter (the chain Figma writes, so Figma reads them back as effects). */
function filterAttr(ctx: Ctx, effects: Effect[]): string {
  const list = effects.filter((e) => e.visible && e.type !== "background-blur");
  if (!list.length) return "";
  const id = nextId(ctx, "f");
  const parts = [`<feFlood flood-opacity="0" result="BackgroundImageFix"/>`];
  let last = "BackgroundImageFix";
  let k = 0;
  const shadows = list.filter((e) => e.type === "drop-shadow" || e.type === "inner-shadow");
  for (const e of shadows) {
    if (e.type !== "drop-shadow" && e.type !== "inner-shadow") continue;
    k++;
    const c = colorParts(e.color);
    const rgb = [1, 3, 5].map((i) => parseInt(c.color.slice(i, i + 2), 16) / 255);
    const color = `<feColorMatrix type="matrix" values="0 0 0 0 ${n2(rgb[0])} 0 0 0 0 ${n2(rgb[1])} 0 0 0 0 ${n2(rgb[2])} 0 0 0 ${n2(c.opacity)} 0"/>`;
    const spread = e.spread ? `<feMorphology radius="${n2(Math.abs(e.spread))}" operator="${e.spread > 0 ? "dilate" : "erode"}" in="SourceAlpha" result="effect${k}_spread"/>` : "";
    const source = e.spread ? `in="effect${k}_spread" ` : "";
    if (e.type === "drop-shadow") {
      parts.push(
        `<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>${spread}<feOffset ${source}dx="${n2(e.x)}" dy="${n2(e.y)}"/><feGaussianBlur stdDeviation="${n2(e.blur / 2)}"/><feComposite in2="hardAlpha" operator="out"/>${color}<feBlend mode="normal" in2="${last}" result="effect${k}_dropShadow"/>`,
      );
      last = `effect${k}_dropShadow`;
    } else {
      parts.push(
        `<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>${spread}<feOffset ${source}dx="${n2(e.x)}" dy="${n2(e.y)}"/><feGaussianBlur stdDeviation="${n2(e.blur / 2)}"/><feComposite in2="hardAlpha" operator="arithmetic" k2="-1" k3="1"/>${color}<feBlend mode="normal" in2="${last === "BackgroundImageFix" ? "SourceGraphic" : last}" result="effect${k}_innerShadow"/>`,
      );
      last = `effect${k}_innerShadow`;
    }
  }
  if (shadows.some((e) => e.type === "drop-shadow")) parts.push(`<feBlend mode="normal" in="SourceGraphic" in2="${last}" result="shape"/>`);
  for (const e of list) if (e.type === "layer-blur") parts.push(`<feGaussianBlur in="SourceGraphic" stdDeviation="${n2(e.blur / 2)}"/>`);
  ctx.defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${parts.join("")}</filter>`);
  return ` filter="url(#${id})"`;
}

// --- Layers -----------------------------------------------------------------------------------------

function fillShapes(ctx: Ctx, fills: Paint[], w: number, h: number, r: Radius, ellipse: boolean): string[] {
  return fills
    .map((p) => paintAttr(ctx, p, w, h))
    .filter((a): a is string => !!a)
    .map((a) => outline(0, 0, w, h, r, ellipse, ` data-role="fill"${a}`));
}

function radiusAttr(r: Radius) {
  return Array.isArray(r) ? ` data-radius="${r.map(n2).join(" ")}"` : r ? ` data-radius="${n2(r)}"` : "";
}

function frameSvg(ctx: Ctx, n: FrameNode, w: number, h: number, common: string): string {
  const shapes = [...fillShapes(ctx, n.fills, w, h, n.radius, false), strokeShape(n.stroke, w, h, n.radius, false)].filter(Boolean);
  const filter = shapes.length ? filterAttr(ctx, n.effects) : "";
  const bg = shapes.length ? `<g data-role="bg"${filter}>${shapes.join("")}</g>` : "";
  let clip = "";
  if (n.clip) {
    const id = nextId(ctx, "c");
    ctx.defs.push(`<clipPath id="${id}">${outline(0, 0, w, h, n.radius, false, "")}</clipPath>`);
    clip = ` clip-path="url(#${id})"`;
  }
  const kids = n.children.map((c) => nodeSvg(ctx, c, null)).join("");
  return `<g${common} data-type="frame" data-box="0 0 ${n2(w)} ${n2(h)}"${n.clip ? ` data-clip="1"` : ""}${radiusAttr(n.radius)}>${bg}${kids ? `<g data-role="content"${clip}>${kids}</g>` : ""}</g>`;
}

function shapeSvg(ctx: Ctx, n: Extract<DesignNode, { type: "rect" | "ellipse" }>, w: number, h: number, common: string): string {
  const ellipse = n.type === "ellipse";
  const r: Radius = n.type === "rect" ? n.radius : 0;
  const filter = filterAttr(ctx, n.effects);
  const fills = fillShapes(ctx, n.fills, w, h, r, ellipse);
  const stroke = strokeShape(n.stroke, w, h, r, ellipse);
  // One plain shape stays one element; more becomes a group the importer puts back together.
  if (fills.length <= 1 && (!n.stroke || n.stroke.align === "center")) {
    const fill = fills.length ? (/ fill="[^"]*"( fill-opacity="[^"]*")?/.exec(fills[0])?.[0] ?? ' fill="none"') : ' fill="none"';
    const s = n.stroke && n.stroke.width > 0 ? colorParts(n.stroke.color) : null;
    const st = s ? ` stroke="${s.color}"${s.opacity < 1 ? ` stroke-opacity="${n2(s.opacity)}"` : ""} stroke-width="${n2(n.stroke!.width)}"${n.stroke!.dashed ? ` stroke-dasharray="${n2(n.stroke!.width * 3)} ${n2(n.stroke!.width * 2)}"` : ""}` : "";
    const el = outline(0, 0, w, h, r, ellipse, `${fill}${st}`);
    // The transform and name go on a wrapper so a per-corner path keeps its own d.
    return `<g${common}${filter} data-type="${n.type}" data-box="0 0 ${n2(w)} ${n2(h)}"${radiusAttr(r)}>${el}</g>`;
  }
  return `<g${common}${filter} data-type="${n.type}" data-box="0 0 ${n2(w)} ${n2(h)}"${radiusAttr(r)}>${fills.join("")}${stroke}</g>`;
}

function imageSvg(ctx: Ctx, n: ImageNode, w: number, h: number, common: string): string {
  const data = n.asset ? ctx.images.get(n.asset) : undefined;
  const par = n.fit === "contain" ? "xMidYMid meet" : n.fit === "fill" ? "none" : "xMidYMid slice";
  let clip = "";
  if (Array.isArray(n.radius) ? n.radius.some((v) => v) : n.radius) {
    const id = nextId(ctx, "c");
    ctx.defs.push(`<clipPath id="${id}">${outline(0, 0, w, h, n.radius, false, "")}</clipPath>`);
    clip = ` clip-path="url(#${id})"`;
  }
  const img = data ? `<image href="${data}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="${par}"/>` : `<rect width="${n2(w)}" height="${n2(h)}" fill="#d9d9d9"/>`;
  return `<g${common}${filterAttr(ctx, n.effects)}${clip} data-type="image" data-box="0 0 ${n2(w)} ${n2(h)}" data-fit="${n.fit}"${radiusAttr(n.radius)}>${img}${strokeShape(n.stroke, w, h, n.radius, false)}</g>`;
}

function lineSvgOut(ctx: Ctx, n: LineNode, w: number, common: string): string {
  const s = n.stroke;
  if (!s) return "";
  const c = colorParts(s.color);
  const sw = Math.max(s.width, 0);
  const stroke = ` stroke="${c.color}"${c.opacity < 1 ? ` stroke-opacity="${n2(c.opacity)}"` : ""} stroke-width="${n2(sw)}"`;
  const dash = s.dashed ? ` stroke-dasharray="${n2(sw * 3)} ${n2(sw * 2)}"` : "";
  const head = Math.max(sw * 3, 6);
  const arrow = (tip: number, dir: 1 | -1) => `<path d="M${n2(tip - dir * head)} ${n2(-head / 2)}L${n2(tip)} 0L${n2(tip - dir * head)} ${n2(head / 2)}" fill="none"${stroke} stroke-linecap="round" stroke-linejoin="round"/>`;
  // A line turns about its middle (its box is w x 0).
  const parts = [`<line x1="0" y1="0" x2="${n2(w)}" y2="0"${stroke}${dash}/>`];
  if (n.arrowEnd === "arrow") parts.push(arrow(w, 1));
  if (n.arrowStart === "arrow") parts.push(arrow(0, -1));
  return `<g${common}${filterAttr(ctx, n.effects)} data-type="line" data-arrows="${n.arrowStart} ${n.arrowEnd}"${s.dashed ? ` data-dashed="1"` : ""}>${parts.join("")}</g>`;
}

function vectorSvgOut(ctx: Ctx, n: VectorNode, w: number, h: number, common: string): string {
  const [vx, vy, vw, vh] = n.viewBox;
  const sx = vw ? w / vw : 1;
  const sy = vh ? h / vh : 1;
  const paint = (c: string) => (c === "none" ? "none" : c === "current" ? n.color : c);
  const paths = n.paths
    .map((p) => {
      const f = paint(p.fill);
      const s = paint(p.stroke);
      const fc = f === "none" ? null : colorParts(f);
      const sc = s === "none" ? null : colorParts(s);
      return `<path d="${esc(p.d)}" fill="${fc ? fc.color : "none"}"${fc && fc.opacity < 1 ? ` fill-opacity="${n2(fc.opacity)}"` : ""}${sc ? ` stroke="${sc.color}"${sc.opacity < 1 ? ` stroke-opacity="${n2(sc.opacity)}"` : ""} stroke-width="${n2(p.strokeWidth)}" stroke-linecap="${p.cap}" stroke-linejoin="${p.join}"` : ""}${p.fillRule === "evenodd" ? ` fill-rule="evenodd" clip-rule="evenodd"` : ""}/>`;
    })
    .join("");
  const fit = `matrix(${n2(sx)} 0 0 ${n2(sy)} ${n2(-vx * sx)} ${n2(-vy * sy)})`;
  return `<g${common}${filterAttr(ctx, n.effects)} data-type="vector" data-box="0 0 ${n2(w)} ${n2(h)}" data-viewbox="${n.viewBox.map(n2).join(" ")}" data-color="${n.color}"><g transform="${fit}">${paths}</g></g>`;
}

// --- Text ---------------------------------------------------------------------------------------------

type Line = { text: string; x: number; top: number; height: number };

/** Where the editor breaks a text layer into lines, measured on an unscaled copy off screen. */
export function measureTextLines(el: HTMLElement, width: number, height: number): Line[] {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout";
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-id");
  Object.assign(copy.style, { position: "absolute", left: "0px", top: "0px", transform: "none", width: `${width}px`, height: `${height}px`, opacity: "1" });
  host.appendChild(copy);
  document.body.appendChild(host);
  try {
    const box = copy.getBoundingClientRect();
    const lines: Line[] = [];
    const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let cur: Line | null = null;
    for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
      const s = t.data;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === "\n") {
          if (cur) lines.push(cur);
          cur = null;
          continue;
        }
        range.setStart(t, i);
        range.setEnd(t, i + 1);
        const r = range.getClientRects()[0];
        if (!r) continue;
        const top = r.top - box.top;
        if (!cur || top > cur.top + Math.max(2, cur.height * 0.5)) {
          if (cur) lines.push(cur);
          cur = { text: "", x: r.left - box.left, top, height: r.height };
        }
        cur.text += ch;
      }
    }
    if (cur) lines.push(cur);
    // Spaces where a line wrapped hang off its end: drop them.
    return lines.map((l) => ({ ...l, text: l.text.replace(/\s+$/, "") })).filter((l) => l.text.length);
  } finally {
    host.remove();
  }
}

function cased(s: string, c: TextNode["case"]) {
  if (c === "upper") return s.toUpperCase();
  if (c === "lower") return s.toLowerCase();
  if (c === "title") return s.replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase());
  return s;
}

function textSvg(ctx: Ctx, n: TextNode, w: number, h: number, common: string): string {
  const el = ctx.ctl.elements.get(n.id);
  const lines = el ? measureTextLines(el, w, h) : [{ text: n.text, x: 0, top: 0, height: n.size * 1.19 }];
  const fill = [...n.fills].reverse().find((p) => p.visible && p.type === "solid");
  const c = fill && fill.type === "solid" ? colorParts(fill.color, fill.opacity) : { color: "#000000", opacity: 1 };
  const family = fontCss(n.font).split(",")[0].replace(/"/g, "").trim();
  const fam = family.startsWith("-apple-system") || family.startsWith("ui-") ? n.font : family;
  const deco = n.decoration === "underline" ? ` text-decoration="underline"` : n.decoration === "strike" ? ` text-decoration="line-through"` : "";
  const resize = n.sizing.h === "hug" ? "auto-width" : n.sizing.v === "hug" ? "auto-height" : "fixed";
  const spans = lines.map((l) => `<tspan x="${n2(l.x)}" y="${n2(l.top + (l.height * TEXT_ASCENT) / 1.19)}">${esc(cased(l.text, n.case))}</tspan>`).join("");
  const attrs = ` fill="${c.color}"${c.opacity < 1 ? ` fill-opacity="${n2(c.opacity)}"` : ""} xml:space="preserve" style="white-space: pre" font-family="${esc(fam)}" font-size="${n2(n.size)}" font-weight="${n.weight}"${n.italic ? ` font-style="italic"` : ""}${n.letterSpacing ? ` letter-spacing="${n2(n.letterSpacing)}"` : ""}${deco}`;
  const hints = ` data-box="0 0 ${n2(w)} ${n2(h)}" data-align="${n.align}" data-valign="${n.valign}" data-resize="${resize}" data-text="${esc(n.text).replace(/\n/g, "&#10;")}"${n.lineHeight ? ` data-line-height="${n2(n.lineHeight)}"` : ""}`;
  const filter = filterAttr(ctx, n.effects);
  return `<text${common}${filter}${attrs}${hints}>${spans}</text>`;
}

