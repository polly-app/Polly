// SVG to editable layers. Pure. An SVG file, a drop, or pasted SVG text (Figma's "Copy as SVG"
// included) becomes a frame of real layers: <g> a group, <rect> a rectangle, <circle> and
// <ellipse> an ellipse, <line> a line, <path>/<polygon>/<polyline> a vector, <text>/<tspan> text,
// <image> (a data URL) a picture, a nested <svg> a clipping frame. Transforms are flattened into
// boxes, rotations and path data; fills, strokes, opacity and gradients (from <defs>) carry over;
// a group clipped by a rectangle becomes a clipping frame; Figma-style shadow filters become
// shadows. What cannot be carried over is skipped with a note; an SVG that cannot be read as layers
// at all is refused with a reason (the editor then adds it as a picture).

import { FONTS } from "../../shared/design/presets";
import type { Effect, NodeInput, Paint, Stop, Stroke } from "../../shared/design/types";
import { apply, type Mat, mul, IDENTITY, type Point, RAD } from "./geom";
import { parseXml, svgPaint } from "./importExport";

type El = NonNullable<ReturnType<typeof parseXml>>;

/** A picture inside the SVG, to be uploaded; layers name it as `asset: "$img:<key>"`. */
export type PendingImage = { key: string; href: string };
export type SvgLayers = { node: NodeInput; images: PendingImage[]; warnings: string[] };
export type SvgResult = SvgLayers | { fail: string };

/** Content area and ascent of a line of type, in ems (the export writes baselines the same way). */
export const TEXT_CONTENT = 1.19;
export const TEXT_ASCENT = 0.95;

// --- Numbers, transforms, paths ---------------------------------------------------------------------

const r2 = (v: number) => {
  const o = Math.round(v * 100) / 100;
  return o === 0 ? 0 : o;
};
const r3 = (v: number) => {
  const o = Math.round(v * 1000) / 1000;
  return o === 0 ? 0 : o;
};
const len = (v: string | undefined, fallback = 0) => {
  const f = parseFloat(v ?? "");
  return Number.isFinite(f) ? f : fallback;
};

/** An SVG `transform` attribute as a matrix (null for skews it cannot keep apart, which still apply). */
export function parseTransform(t: string | undefined): Mat {
  let m = IDENTITY;
  if (!t) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  for (let x = re.exec(t); x; x = re.exec(t)) {
    const a = x[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    let n: Mat = IDENTITY;
    switch (x[1]) {
      case "matrix":
        if (a.length === 6) n = a as Mat;
        break;
      case "translate":
        n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
        break;
      case "scale":
        n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const r = (a[0] ?? 0) * RAD;
        const c = Math.cos(r);
        const s = Math.sin(r);
        const cx = a[1] ?? 0;
        const cy = a[2] ?? 0;
        n = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
        break;
      }
      case "skewX":
        n = [1, 0, Math.tan((a[0] ?? 0) * RAD), 1, 0, 0];
        break;
      case "skewY":
        n = [1, Math.tan((a[0] ?? 0) * RAD), 0, 1, 0, 0];
        break;
    }
    m = mul(m, n);
  }
  return m;
}

/** A matrix as turn, scale and mirror, when it has no skew: x' = T R diag(sx, sy). */
export function decompose(m: Mat): { rotation: number; sx: number; sy: number; skew: boolean } {
  const sx = Math.hypot(m[0], m[1]);
  const det = m[0] * m[3] - m[1] * m[2];
  const sy = sx ? det / sx : 0;
  const rotation = Math.atan2(m[1], m[0]) / RAD;
  const skew = Math.abs(m[0] * m[2] + m[1] * m[3]) > 1e-6 * Math.max(1, sx * Math.abs(sy));
  return { rotation: Math.abs(rotation) < 1e-9 ? 0 : rotation, sx, sy, skew };
}

type Seg = { c: "M" | "L" | "C" | "Q" | "Z"; p: number[] };

const PATH_TOKENS = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Path data as absolute M, L, C, Q and Z segments (arcs become curves). Null when unreadable. */
export function normalizePath(d: string): Seg[] | null {
  const tokens: (string | number)[] = [];
  for (let m = PATH_TOKENS.exec(d); m; m = PATH_TOKENS.exec(d)) tokens.push(m[1] ?? parseFloat(m[2]));
  PATH_TOKENS.lastIndex = 0;
  const out: Seg[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  let cmd = "";
  while (i < tokens.length) {
    if (typeof tokens[i] === "string") cmd = tokens[i++] as string;
    else if (!cmd) return null;
    const lower = cmd.toLowerCase();
    const n = ARGS[lower];
    if (n === undefined) return null;
    if (lower === "z") {
      out.push({ c: "Z", p: [] });
      cx = sx;
      cy = sy;
      lastC = lastQ = null;
      continue;
    }
    const a: number[] = [];
    for (let k = 0; k < n; k++) {
      const t = tokens[i++];
      if (typeof t !== "number") return null;
      a.push(t);
    }
    const rel = cmd === lower;
    const X = (v: number) => (rel ? cx + v : v);
    const Y = (v: number) => (rel ? cy + v : v);
    switch (lower) {
      case "m":
        cx = X(a[0]);
        cy = Y(a[1]);
        sx = cx;
        sy = cy;
        out.push({ c: "M", p: [cx, cy] });
        cmd = rel ? "l" : "L";
        lastC = lastQ = null;
        break;
      case "l":
        cx = X(a[0]);
        cy = Y(a[1]);
        out.push({ c: "L", p: [cx, cy] });
        lastC = lastQ = null;
        break;
      case "h":
        cx = rel ? cx + a[0] : a[0];
        out.push({ c: "L", p: [cx, cy] });
        lastC = lastQ = null;
        break;
      case "v":
        cy = rel ? cy + a[0] : a[0];
        out.push({ c: "L", p: [cx, cy] });
        lastC = lastQ = null;
        break;
      case "c": {
        const p = [X(a[0]), Y(a[1]), X(a[2]), Y(a[3]), X(a[4]), Y(a[5])];
        out.push({ c: "C", p });
        lastC = [p[2], p[3]];
        lastQ = null;
        cx = p[4];
        cy = p[5];
        break;
      }
      case "s": {
        const c1: number[] = lastC ? [2 * cx - lastC[0], 2 * cy - lastC[1]] : [cx, cy];
        const p: number[] = [c1[0], c1[1], X(a[0]), Y(a[1]), X(a[2]), Y(a[3])];
        out.push({ c: "C", p });
        lastC = [p[2], p[3]];
        lastQ = null;
        cx = p[4];
        cy = p[5];
        break;
      }
      case "q": {
        const p = [X(a[0]), Y(a[1]), X(a[2]), Y(a[3])];
        out.push({ c: "Q", p });
        lastQ = [p[0], p[1]];
        lastC = null;
        cx = p[2];
        cy = p[3];
        break;
      }
      case "t": {
        const c1: number[] = lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy];
        const p: number[] = [c1[0], c1[1], X(a[0]), Y(a[1])];
        out.push({ c: "Q", p });
        lastQ = [p[0], p[1]];
        lastC = null;
        cx = p[2];
        cy = p[3];
        break;
      }
      case "a": {
        const x2 = X(a[5]);
        const y2 = Y(a[6]);
        for (const b of arcToCubics(cx, cy, a[0], a[1], a[2], !!a[3], !!a[4], x2, y2)) out.push({ c: "C", p: b });
        cx = x2;
        cy = y2;
        lastC = lastQ = null;
        break;
      }
    }
  }
  return out;
}

/** An elliptical arc as cubic curves (SVG implementation notes, F.6.5). */
export function arcToCubics(x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): number[][] {
  if ((x1 === x2 && y1 === y2) || !rxIn || !ryIn) return [[x1, y1, x2, y2, x2, y2]];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const phi = phiDeg * RAD;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / (den || 1)));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n;
  const k = (4 / 3) * Math.tan(step / 4);
  const pt = (a: number) => [cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos];
  const dv = (a: number) => [-rx * Math.sin(a) * cos - ry * Math.cos(a) * sin, -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos];
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a1 = t1 + i * step;
    const a2 = a1 + step;
    const p1 = pt(a1);
    const p2 = i === n - 1 ? [x2, y2] : pt(a2);
    const d1 = dv(a1);
    const d2 = dv(a2);
    out.push([p1[0] + k * d1[0], p1[1] + k * d1[1], p2[0] - k * d2[0], p2[1] - k * d2[1], p2[0], p2[1]]);
  }
  return out;
}

/** Segments through a matrix. */
export function transformSegs(segs: Seg[], m: Mat): Seg[] {
  return segs.map((s) => {
    const p: number[] = [];
    for (let i = 0; i < s.p.length; i += 2) {
      const q = apply(m, { x: s.p[i], y: s.p[i + 1] });
      p.push(q.x, q.y);
    }
    return { c: s.c, p };
  });
}

export function segsToD(segs: Seg[]): string {
  return segs.map((s) => s.c + s.p.map(r3).join(" ")).join("");
}

/** The exact box of segments (curve extremes included). */
export function segsBounds(segs: Seg[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  for (const s of segs) {
    if (s.c === "M") {
      cx = sx = s.p[0];
      cy = sy = s.p[1];
      add(cx, cy);
    } else if (s.c === "L") {
      cx = s.p[0];
      cy = s.p[1];
      add(cx, cy);
    } else if (s.c === "Z") {
      cx = sx;
      cy = sy;
    } else if (s.c === "C") {
      const [ax, ay, bx, by, ex, ey] = s.p;
      add(ex, ey);
      for (const [p0, p1, p2, p3, axis] of [
        [cx, ax, bx, ex, 0],
        [cy, ay, by, ey, 1],
      ] as const) {
        // Roots of the derivative of a cubic Bezier on one axis.
        const a = -p0 + 3 * p1 - 3 * p2 + p3;
        const b = 2 * (p0 - 2 * p1 + p2);
        const c = p1 - p0;
        const roots: number[] = [];
        if (Math.abs(a) < 1e-12) {
          if (Math.abs(b) > 1e-12) roots.push(-c / b);
        } else {
          const disc = b * b - 4 * a * c;
          if (disc >= 0) roots.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
        }
        for (const t of roots)
          if (t > 0 && t < 1) {
            const v = (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3;
            if (axis === 0) add(v, ey);
            else add(ex, v);
            // Only the extreme on this axis matters; the other coordinate is within the box anyway.
          }
      }
      cx = ex;
      cy = ey;
    } else if (s.c === "Q") {
      const [ax, ay, ex, ey] = s.p;
      add(ex, ey);
      for (const [p0, p1, p2, axis] of [
        [cx, ax, ex, 0],
        [cy, ay, ey, 1],
      ] as const) {
        const den = p0 - 2 * p1 + p2;
        if (Math.abs(den) > 1e-12) {
          const t = (p0 - p1) / den;
          if (t > 0 && t < 1) {
            const v = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2;
            if (axis === 0) add(v, ey);
            else add(ex, v);
          }
        }
      }
      cx = ex;
      cy = ey;
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// --- Styles -----------------------------------------------------------------------------------------

const INHERITED = ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor", "stroke-linecap", "stroke-linejoin", "fill-rule", "stroke-dasharray", "color", "text-decoration"] as const;
type Inh = Partial<Record<(typeof INHERITED)[number], string>>;

function ownStyle(el: El): Record<string, string> {
  const out: Record<string, string> = { ...el.attrs };
  for (const part of (el.attrs.style ?? "").split(";")) {
    const at = part.indexOf(":");
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

function inherit(up: Inh, own: Record<string, string>): Inh {
  const out: Inh = { ...up };
  for (const k of INHERITED) if (own[k] !== undefined && own[k] !== "inherit") out[k] = own[k];
  return out;
}

const NAMED_EXTRA: Record<string, string> = { silver: "#c0c0c0", navy: "#000080", teal: "#008080", maroon: "#800000", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", fuchsia: "#ff00ff", darkgray: "#a9a9a9", lightgray: "#d3d3d3", gainsboro: "#dcdcdc", whitesmoke: "#f5f5f5" };

/** A colour as #rrggbb (alpha dropped into `a`), "none", or null. */
function readColor(v: string | undefined, inh: Inh): { hex: string; a: number } | "none" | null {
  if (v === undefined) return null;
  const s = v.trim().toLowerCase();
  if (s === "none" || s === "transparent") return "none";
  if (s === "currentcolor") return readColor(inh.color ?? "#000000", {});
  const p = svgPaint(s) ?? (NAMED_EXTRA[s] ? NAMED_EXTRA[s] : null);
  if (!p || p === "current") return p === "current" ? { hex: "#000000", a: 1 } : null;
  if (p === "none") return "none";
  return p.length === 9 ? { hex: p.slice(0, 7), a: parseInt(p.slice(7), 16) / 255 } : { hex: p, a: 1 };
}

const hexA = (hex: string, a: number) => (a >= 0.999 ? hex : hex + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, "0"));
const opacityOf = (v: string | undefined) => {
  if (v === undefined) return 1;
  const f = v.trim().endsWith("%") ? parseFloat(v) / 100 : parseFloat(v);
  return Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 1;
};

// --- The walk -----------------------------------------------------------------------------------------

type Ctx = { ids: Map<string, El>; warnings: Set<string>; images: PendingImage[]; fatal: string | null };

const SKIP = new Set(["title", "desc", "metadata", "defs", "linearGradient", "radialGradient", "clipPath", "mask", "filter", "pattern", "symbol", "marker", "script"]);

function collectIds(el: El, ids: Map<string, El>) {
  if (el.attrs.id) ids.set(el.attrs.id, el);
  el.children.forEach((c) => collectIds(c, ids));
}

const refId = (v: string | undefined) => /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(v ?? "")?.[1] ?? null;
const hrefOf = (el: El) => el.attrs.href ?? el.attrs["xlink:href"] ?? "";
const nameOf = (el: El, fallback: string) => (el.attrs["data-name"] ?? el.attrs.id ?? fallback).slice(0, 120);

/** Gradient stops (inherited through href). */
function stopsOf(ctx: Ctx, g: El, depth = 0): Stop[] {
  const own = g.children.filter((c) => c.name === "stop");
  if (!own.length && depth < 4) {
    const up = ctx.ids.get(hrefOf(g).replace(/^#/, ""));
    if (up) return stopsOf(ctx, up, depth + 1);
  }
  return own.map((s) => {
    const st = ownStyle(s);
    const off = st.offset ?? "0";
    const at = off.trim().endsWith("%") ? parseFloat(off) / 100 : parseFloat(off);
    const c = readColor(st["stop-color"] ?? "#000000", {});
    const col = c && c !== "none" ? hexA(c.hex, c.a * opacityOf(st["stop-opacity"])) : "#00000000";
    return { at: Math.max(0, Math.min(1, Number.isFinite(at) ? at : 0)), color: col };
  });
}

/**
 * A fill or stroke paint for a box of w x h (in the shape's own units, from (bx, by)). Gradients
 * become CSS-style gradients over the box; a pattern holding one picture becomes a picture fill.
 */
function paintOf(ctx: Ctx, value: string | undefined, opacity: number, inh: Inh, box: { x: number; y: number; w: number; h: number }): Paint | "none" | null {
  if (value === undefined) return null;
  const id = refId(value);
  if (id) {
    const g = ctx.ids.get(id);
    if (!g) return "none";
    if (g.name === "linearGradient") {
      const stops = stopsOf(ctx, g);
      if (stops.length < 2) return stops.length ? { type: "solid", color: stops[0].color.slice(0, 7), opacity, visible: true } : "none";
      const user = g.attrs.gradientUnits === "userSpaceOnUse";
      const frac = (v: string | undefined, d: number) => (v === undefined ? d : v.trim().endsWith("%") ? parseFloat(v) / 100 : parseFloat(v));
      let p1 = { x: frac(g.attrs.x1, 0), y: frac(g.attrs.y1, 0) };
      let p2 = { x: frac(g.attrs.x2, 1), y: frac(g.attrs.y2, 0) };
      const gt = parseTransform(g.attrs.gradientTransform);
      p1 = apply(gt, p1);
      p2 = apply(gt, p2);
      // In box pixels, from the box's top-left.
      const toBox = (p: Point) => (user ? { x: p.x - box.x, y: p.y - box.y } : { x: p.x * box.w, y: p.y * box.h });
      const a = toBox(p1);
      const b = toBox(p2);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const angle = Math.atan2(dx, -dy) / RAD;
      // Where the two points fall on the CSS gradient line through the centre.
      const th = angle * RAD;
      const dir = { x: Math.sin(th), y: -Math.cos(th) };
      const L = Math.abs(box.w * dir.x) + Math.abs(box.h * dir.y) || 1;
      const t = (p: Point) => ((p.x - box.w / 2) * dir.x + (p.y - box.h / 2) * dir.y) / L + 0.5;
      const t1 = t(a);
      const t2 = t(b);
      return {
        type: "linear",
        angle: r2(angle),
        stops: stops.map((s) => ({ color: s.color, at: Math.max(0, Math.min(1, r3(t1 + s.at * (t2 - t1)))) })),
        opacity,
        visible: true,
      };
    }
    if (g.name === "radialGradient") {
      const stops = stopsOf(ctx, g);
      if (stops.length < 2) return stops.length ? { type: "solid", color: stops[0].color.slice(0, 7), opacity, visible: true } : "none";
      return { type: "radial", stops, opacity, visible: true };
    }
    if (g.name === "pattern") {
      // Figma: <pattern><use href="#image0" .../></pattern> with the picture in <defs>.
      const use = g.children.find((c) => c.name === "use" || c.name === "image");
      const img = use?.name === "image" ? use : use ? ctx.ids.get(hrefOf(use).replace(/^#/, "")) : undefined;
      const href = img ? hrefOf(img) : "";
      if (img && href.startsWith("data:image/")) {
        const key = imageKey(ctx, href);
        return { type: "image", asset: `$img:${key}`, fit: "cover", visible: true };
      }
      ctx.warnings.add("A pattern fill was left out.");
      return "none";
    }
    return "none";
  }
  const c = readColor(value, inh);
  if (c === "none") return "none";
  if (!c) {
    ctx.warnings.add(`The colour "${value}" was read as black.`);
    return { type: "solid", color: "#000000", opacity, visible: true };
  }
  return { type: "solid", color: c.hex, opacity: r3(opacity * c.a), visible: true };
}

function imageKey(ctx: Ctx, href: string): string {
  const found = ctx.images.find((i) => i.href === href);
  if (found) return found.key;
  const key = `i${ctx.images.length + 1}`;
  ctx.images.push({ key, href });
  return key;
}

function fillsOf(ctx: Ctx, inh: Inh, box: { x: number; y: number; w: number; h: number }): Paint[] {
  const p = paintOf(ctx, inh.fill ?? "#000000", opacityOf(inh["fill-opacity"]), inh, box);
  return p && p !== "none" ? [p] : [];
}

function strokeOf(ctx: Ctx, inh: Inh, scale: number): Stroke | null {
  const v = inh.stroke;
  if (!v || v === "none") return null;
  const width = len(inh["stroke-width"], 1) * scale;
  if (width <= 0) return null;
  let color: string;
  if (refId(v)) {
    const p = paintOf(ctx, v, 1, inh, { x: 0, y: 0, w: 1, h: 1 });
    color = p && p !== "none" && p.type !== "image" ? (p.type === "solid" ? p.color : p.stops[0].color.slice(0, 7)) : "#000000";
    if (p && p !== "none" && p.type !== "solid") ctx.warnings.add("A gradient stroke became a flat colour.");
  } else {
    const c = readColor(v, inh);
    if (!c || c === "none") return null;
    color = hexA(c.hex, c.a * opacityOf(inh["stroke-opacity"]));
  }
  const dash = inh["stroke-dasharray"];
  return { color, width: r2(width), align: "center", dashed: !!dash && dash !== "none" && dash.trim() !== "0" };
}

/** Shadows and blur from a filter (feDropShadow, or the feOffset / feGaussianBlur / feColorMatrix chain Figma writes). */
function effectsOf(ctx: Ctx, filterRef: string | undefined, scale: number): Effect[] {
  const id = refId(filterRef);
  if (!id) return [];
  const f = ctx.ids.get(id);
  if (!f || f.name !== "filter") return [];
  const out: Effect[] = [];
  let cur = { dx: 0, dy: 0, blur: 0, spread: 0, inner: false, seen: false };
  for (const c of f.children) {
    const a = c.attrs;
    switch (c.name) {
      case "feDropShadow": {
        const col = readColor(a["flood-color"] ?? "#000000", {});
        const hex = col && col !== "none" ? col.hex : "#000000";
        out.push({ type: "drop-shadow", x: r2(len(a.dx, 2) * scale), y: r2(len(a.dy, 2) * scale), blur: r2(len(a.stdDeviation, 2) * 2 * scale), spread: 0, color: hexA(hex, opacityOf(a["flood-opacity"])), visible: true });
        break;
      }
      case "feOffset":
        cur.dx = len(a.dx);
        cur.dy = len(a.dy);
        cur.seen = true;
        break;
      case "feMorphology":
        cur.spread = (a.operator === "erode" ? -1 : 1) * len(a.radius);
        cur.seen = true;
        break;
      case "feGaussianBlur":
        if (a.in === "SourceGraphic" && !cur.seen) out.push({ type: "layer-blur", blur: r2(len(a.stdDeviation) * 2 * scale), visible: true });
        else {
          cur.blur = len(a.stdDeviation) * 2;
          cur.seen = true;
        }
        break;
      case "feComposite":
        if (a.operator === "arithmetic" && len(a.k2) < 0) cur.inner = true;
        break;
      case "feColorMatrix": {
        if (a.in === "SourceAlpha") break;
        const v = (a.values ?? "").trim().split(/[\s,]+/).map(Number);
        if (!cur.seen || v.length !== 20) break;
        const col = hexA(
          "#" +
            [v[4], v[9], v[14]]
              .map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)
                .toString(16)
                .padStart(2, "0"))
              .join(""),
          v[18],
        );
        out.push({ type: cur.inner ? "inner-shadow" : "drop-shadow", x: r2(cur.dx * scale), y: r2(cur.dy * scale), blur: r2(cur.blur * scale), spread: r2(cur.spread * scale), color: col, visible: true });
        cur = { dx: 0, dy: 0, blur: 0, spread: 0, inner: false, seen: false };
        break;
      }
    }
  }
  if (!out.length) ctx.warnings.add("A filter was left out.");
  return out.slice(0, 8);
}

/** The rectangle a clip path is, in the referencing element's space; null when it is not one. */
function clipRect(ctx: Ctx, ref: string | undefined): { x: number; y: number; w: number; h: number; rx: number; m: Mat } | null {
  const id = refId(ref);
  const cp = id ? ctx.ids.get(id) : undefined;
  if (!cp || cp.name !== "clipPath") return null;
  const shapes = cp.children.filter((c) => !SKIP.has(c.name));
  if (shapes.length !== 1 || shapes[0].name !== "rect") return null;
  const r = shapes[0];
  return { x: len(r.attrs.x), y: len(r.attrs.y), w: len(r.attrs.width), h: len(r.attrs.height), rx: len(r.attrs.rx, len(r.attrs.ry)), m: parseTransform(r.attrs.transform) };
}

/** A box in local units through a matrix: its place and size in the container, its turn and mirror. */
function placeBox(m: Mat, b: { x: number; y: number; w: number; h: number }, base: Point) {
  const d = decompose(m);
  const c = apply(m, { x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const w = Math.abs(b.w * d.sx);
  const h = Math.abs(b.h * d.sy);
  return { x: r2(c.x - w / 2 - base.x), y: r2(c.y - h / 2 - base.y), w: r2(w), h: r2(h), rotation: r2(d.rotation), flipY: d.sy < 0, skew: d.skew, scale: Math.sqrt(Math.abs(d.sx * d.sy)) };
}

function knownFont(family: string | undefined): string {
  const list = (family ?? "").split(",").map((f) => f.trim().replace(/^['"]|['"]$/g, ""));
  for (const f of list) {
    const hit = FONTS.find((x) => x.name.toLowerCase() === f.toLowerCase());
    if (hit) return hit.name;
  }
  const first = (list[0] ?? "").toLowerCase();
  if (/mono|courier|consol|code/.test(first)) return "SF Mono";
  if (/helvetica|arial/.test(first)) return "Helvetica Neue";
  if (/georgia|times|serif|garamond|playfair|merriweather/.test(first) && !/sans/.test(first)) return "New York";
  return "SF Pro";
}

function walk(ctx: Ctx, el: El, m0: Mat, up: Inh, base: Point): NodeInput[] {
  if (SKIP.has(el.name) || ctx.fatal) return [];
  if (el.name === "style") {
    if (el.text.trim()) ctx.fatal = "it styles its shapes with CSS";
    return [];
  }
  if (el.name === "foreignObject") {
    ctx.warnings.add("Embedded HTML was left out.");
    return [];
  }
  const own = ownStyle(el);
  if (own.display === "none" || own.visibility === "hidden") return [];
  const inh = inherit(up, own);
  const m = mul(m0, parseTransform(el.attrs.transform));
  const opacity = opacityOf(own.opacity);
  if (own.mask) ctx.warnings.add("A mask was left out.");
  const decorate = (n: NodeInput): NodeInput => {
    if (opacity < 1) n.opacity = r3(((n.opacity as number | undefined) ?? 1) * opacity);
    return n;
  };

  if (el.name === "g" && el.attrs["data-type"]) {
    const hinted = fromHints(ctx, el, m, inh, base, own);
    if (hinted) return hinted.map(decorate);
  }
  switch (el.name) {
    case "g":
    case "a":
    case "switch": {
      const kids = el.name === "switch" ? el.children.slice(0, 1) : el.children;
      const clip = clipRect(ctx, own["clip-path"]);
      const effects = effectsOf(ctx, own.filter, decompose(m).sx || 1);
      if (clip) {
        const cm = mul(m, clip.m);
        const box = placeBox(cm, clip, base);
        if (!box.rotation && !box.skew) {
          const origin = { x: box.x + base.x, y: box.y + base.y };
          const children = kids.flatMap((c) => walk(ctx, c, m, inh, origin));
          return [decorate(frameFrom(nameOf(el, "Frame"), box, clip.rx * box.scale, children, effects))];
        }
        ctx.warnings.add("A turned clip was left out.");
      } else if (own["clip-path"]) ctx.warnings.add("A clip that is not a rectangle was left out.");
      const children = kids.flatMap((c) => walk(ctx, c, m, inh, base));
      if (!children.length) return [];
      const box = el.attrs["data-box"]?.split(/[\s,]+/).map(Number);
      if (el.attrs["data-type"] === "frame" && box?.length === 4 && box.every(Number.isFinite)) {
        // A frame written by this editor's export (no clip): its box comes along as data.
        const b = placeBox(m, { x: box[0], y: box[1], w: box[2], h: box[3] }, base);
        const origin = { x: b.x + base.x, y: b.y + base.y };
        return [decorate(frameFrom(nameOf(el, "Frame"), { ...b, clip: false }, 0, kids.flatMap((c) => walk(ctx, c, m, inh, origin)), effects))];
      }
      if (effects.length) {
        // Groups carry no effects: a frame that fits the layers carries them.
        const b = boundsOfInputs(children);
        const shifted = children.map((c) => ({ ...c, x: (c.x as number) - b.x, y: (c.y as number) - b.y }));
        return [decorate(frameFrom(nameOf(el, "Frame"), { ...b, clip: false }, 0, shifted, effects))];
      }
      if (children.length === 1 && opacity >= 1 && !el.attrs["data-name"] && !el.attrs.id) return children;
      return [decorate({ type: "group", name: nameOf(el, "Group"), children })];
    }
    case "svg": {
      const x = len(el.attrs.x);
      const y = len(el.attrs.y);
      const vb = (el.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
      const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
      const w = len(el.attrs.width, hasVb ? vb[2] : 0);
      const h = len(el.attrs.height, hasVb ? vb[3] : 0);
      if (w <= 0 || h <= 0) return [];
      const box = placeBox(m, { x, y, w, h }, base);
      const inner = mul(mul(m, [1, 0, 0, 1, x, y]), hasVb ? viewBoxMatrix(vb as [number, number, number, number], w, h, el.attrs.preserveAspectRatio) : IDENTITY);
      const origin = { x: box.x + base.x, y: box.y + base.y };
      const children = el.children.flatMap((c) => walk(ctx, c, inner, inh, origin));
      return [decorate(frameFrom(nameOf(el, "Frame"), { ...box, clip: true }, 0, children, []))];
    }
    case "use": {
      const target = ctx.ids.get(hrefOf(el).replace(/^#/, ""));
      if (!target) return [];
      const at = mul(m, [1, 0, 0, 1, len(el.attrs.x), len(el.attrs.y)]);
      const t = target.name === "symbol" ? { ...target, name: "g" } : target;
      return walk(ctx, { ...t, attrs: { ...t.attrs, transform: undefined as unknown as string } }, mul(at, parseTransform(target.attrs.transform)), inh, base).map(decorate);
    }
    case "rect":
    case "circle":
    case "ellipse": {
      const a = el.attrs;
      const box =
        el.name === "rect"
          ? { x: len(a.x), y: len(a.y), w: len(a.width), h: len(a.height) }
          : (() => {
              const rx = el.name === "circle" ? len(a.r) : len(a.rx, len(a.ry));
              const ry = el.name === "circle" ? len(a.r) : len(a.ry, len(a.rx));
              return { x: len(a.cx) - rx, y: len(a.cy) - ry, w: rx * 2, h: ry * 2 };
            })();
      if (box.w <= 0 || box.h <= 0) return [];
      const p = placeBox(m, box, base);
      const effects = effectsOf(ctx, own.filter, p.scale);
      if (p.skew) return shapeAsVector(ctx, el, m, inh, base).map(decorate);
      const node: NodeInput = {
        type: el.name === "rect" ? "rect" : "ellipse",
        name: nameOf(el, el.name === "rect" ? "Rectangle" : "Ellipse"),
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        rotation: p.rotation,
        fills: fillsOf(ctx, inh, { x: box.x, y: box.y, w: box.w, h: box.h }),
        stroke: strokeOf(ctx, inh, p.scale),
        effects,
      };
      if (p.flipY) node.flipY = true;
      if (el.name === "rect") {
        const rx = Math.min(len(a.rx, len(a.ry)), box.w / 2, box.h / 2);
        if (rx > 0) node.radius = r2(rx * p.scale);
      }
      return [decorate(node)];
    }
    case "line": {
      const a = el.attrs;
      const p1 = apply(m, { x: len(a.x1), y: len(a.y1) });
      const p2 = apply(m, { x: len(a.x2), y: len(a.y2) });
      const w = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (!w) return [];
      const stroke = strokeOf(ctx, inh, decompose(m).sx || 1);
      if (!stroke) return [];
      const rotation = Math.atan2(p2.y - p1.y, p2.x - p1.x) / RAD;
      return [decorate({ type: "line", name: nameOf(el, "Line"), x: r2((p1.x + p2.x) / 2 - w / 2 - base.x), y: r2((p1.y + p2.y) / 2 - base.y), w: r2(w), rotation: r2(rotation), stroke })];
    }
    case "path":
    case "polygon":
    case "polyline":
      return shapeAsVector(ctx, el, m, inh, base).map(decorate);
    case "text":
      return textFrom(ctx, el, m, inh, base, own).map(decorate);
    case "image": {
      const href = hrefOf(el);
      const a = el.attrs;
      const box = { x: len(a.x), y: len(a.y), w: len(a.width), h: len(a.height) };
      if (!href.startsWith("data:image/")) {
        ctx.warnings.add("A picture linked from outside the file was left out.");
        return [];
      }
      if (box.w <= 0 || box.h <= 0) return [];
      const p = placeBox(m, box, base);
      const par = a.preserveAspectRatio ?? "";
      const fit = par.startsWith("none") ? "fill" : par.includes("slice") ? "cover" : "contain";
      const node: NodeInput = { type: "image", name: nameOf(el, "Picture"), x: p.x, y: p.y, w: p.w, h: p.h, rotation: p.rotation, asset: `$img:${imageKey(ctx, href)}`, fit };
      if (p.flipY) node.flipY = true;
      return [decorate(node)];
    }
    default:
      ctx.warnings.add(`<${el.name}> was left out.`);
      return [];
  }
}

function viewBoxMatrix(vb: [number, number, number, number], w: number, h: number, par: string | undefined): Mat {
  const [vx, vy, vw, vh] = vb;
  if ((par ?? "").trim().startsWith("none")) return [w / vw, 0, 0, h / vh, -vx * (w / vw), -vy * (h / vh)];
  const slice = (par ?? "").includes("slice");
  const s = slice ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh);
  const align = (par ?? "xMidYMid").trim().split(/\s+/)[0];
  const ax = align.includes("xMin") ? 0 : align.includes("xMax") ? 1 : 0.5;
  const ay = align.includes("YMin") ? 0 : align.includes("YMax") ? 1 : 0.5;
  return [s, 0, 0, s, (w - vw * s) * ax - vx * s, (h - vh * s) * ay - vy * s];
}

function frameFrom(name: string, b: { x: number; y: number; w: number; h: number; rotation?: number; clip?: boolean }, radius: number, children: NodeInput[], effects: Effect[]): NodeInput {
  const frame: NodeInput = { type: "frame", name, x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h), fills: [], clip: b.clip !== false, children, effects };
  if (radius > 0) frame.radius = r2(radius);
  // A rectangle that exactly covers the frame first thing is its background (how Figma writes frames).
  const bg = children[0];
  if (
    bg &&
    bg.type === "rect" &&
    Math.abs((bg.x as number) ?? 0) < 0.01 &&
    Math.abs((bg.y as number) ?? 0) < 0.01 &&
    Math.abs((bg.w as number) - b.w) < 0.01 &&
    Math.abs((bg.h as number) - b.h) < 0.01 &&
    !bg.rotation &&
    !bg.stroke &&
    !(bg.effects as Effect[] | undefined)?.length &&
    bg.opacity === undefined
  ) {
    frame.fills = bg.fills;
    if (bg.radius) frame.radius = bg.radius;
    frame.children = children.slice(1);
  }
  return frame;
}

function boundsOfInputs(list: NodeInput[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of list) {
    const x = (n.x as number) ?? 0;
    const y = (n.y as number) ?? 0;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + ((n.w as number) ?? 0));
    y1 = Math.max(y1, y + ((n.h as number) ?? 0));
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

function shapeD(el: El): string | null {
  const a = el.attrs;
  if (el.name === "path") return a.d ?? null;
  const pts = (a.points ?? "").trim().split(/[\s,]+/).map(Number);
  if (pts.length < 4 || pts.some((p) => !Number.isFinite(p))) return null;
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 2; i + 1 < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
  if (el.name === "polygon") d += "Z";
  if (el.name === "rect" || el.name === "circle" || el.name === "ellipse") return null;
  return d;
}

/** Basic shapes as path data (for skewed rectangles and ellipses). */
function basicD(el: El): string | null {
  const a = el.attrs;
  if (el.name === "rect") {
    const x = len(a.x);
    const y = len(a.y);
    return `M${x} ${y}H${x + len(a.width)}V${y + len(a.height)}H${x}Z`;
  }
  if (el.name === "circle" || el.name === "ellipse") {
    const cx = len(a.cx);
    const cy = len(a.cy);
    const rx = el.name === "circle" ? len(a.r) : len(a.rx);
    const ry = el.name === "circle" ? len(a.r) : len(a.ry);
    return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
  }
  return shapeD(el);
}

function flatColor(ctx: Ctx, value: string | undefined, opacity: number, inh: Inh): string {
  if (value === undefined) return "#000000";
  const p = paintOf(ctx, value, opacity, inh, { x: 0, y: 0, w: 1, h: 1 });
  if (!p || p === "none") return "none";
  if (p.type === "solid") return hexA(p.color, p.opacity);
  if (p.type === "image") {
    ctx.warnings.add("A picture fill on a vector was left out.");
    return "none";
  }
  ctx.warnings.add("A gradient on a vector became a flat colour.");
  return p.stops[0].color;
}

function shapeAsVector(ctx: Ctx, el: El, m: Mat, inh: Inh, base: Point): NodeInput[] {
  const d = el.name === "path" || el.name === "polygon" || el.name === "polyline" ? shapeD(el) : basicD(el);
  if (!d) return [];
  const segs = normalizePath(d);
  if (!segs || !segs.length) {
    ctx.warnings.add("A path that could not be read was left out.");
    return [];
  }
  const moved = transformSegs(segs, m);
  const b = segsBounds(moved);
  if (!b) return [];
  const w = Math.max(b.w, 0.01);
  const h = Math.max(b.h, 0.01);
  const out = segsToD(moved);
  if (out.length > 20000) {
    ctx.warnings.add("A path too long for one layer was left out.");
    return [];
  }
  const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const fill = el.name === "polyline" ? "none" : flatColor(ctx, inh.fill ?? "#000000", opacityOf(inh["fill-opacity"]), inh);
  const strokeC = inh.stroke && inh.stroke !== "none" ? flatColor(ctx, inh.stroke, opacityOf(inh["stroke-opacity"]), inh) : "none";
  const cap = (["butt", "round", "square"] as const).find((c) => c === inh["stroke-linecap"]) ?? "butt";
  const join = (["miter", "round", "bevel"] as const).find((c) => c === inh["stroke-linejoin"]) ?? "miter";
  if (fill === "none" && strokeC === "none") return [];
  return [
    {
      type: "vector",
      name: nameOf(el, "Vector"),
      x: r2(b.x - base.x),
      y: r2(b.y - base.y),
      w: r2(w),
      h: r2(h),
      viewBox: [r3(b.x), r3(b.y), r3(w), r3(h)],
      color: "#000000",
      paths: [{ d: out, fill, stroke: strokeC, strokeWidth: strokeC === "none" ? 0 : r2(len(inh["stroke-width"], 1) * scale), cap, join, fillRule: inh["fill-rule"] === "evenodd" ? "evenodd" : "nonzero" }],
      effects: effectsOf(ctx, ownStyle(el).filter, scale),
    },
  ];
}

const decodeText = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

function textFrom(ctx: Ctx, el: El, m: Mat, inh: Inh, base: Point, own: Record<string, string>): NodeInput[] {
  type Line = { x: number; y: number; text: string };
  const lines: Line[] = [];
  const pre = own["white-space"] === "pre" || el.attrs["xml:space"] === "preserve";
  const clean = (t: string) => decodeText(pre ? t.replace(/\n/g, "") : t.replace(/\s+/g, " "));
  let x = len(el.attrs.x);
  let y = len(el.attrs.y);
  const spans = el.children.filter((c) => c.name === "tspan");
  if (!spans.length) lines.push({ x, y, text: clean(el.text).trim() });
  for (const s of spans) {
    const sx = s.attrs.x !== undefined ? len(s.attrs.x) : x;
    const sy = s.attrs.y !== undefined ? len(s.attrs.y) : y + len(s.attrs.dy);
    const t = clean(s.text + s.children.map((c) => c.text).join(""));
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - sy) < 0.5 && s.attrs.x === undefined) last.text += t;
    else lines.push({ x: sx, y: sy, text: t });
    x = sx;
    y = sy;
  }
  const words = lines.map((l) => l.text).join("\n");
  if (!words.trim()) return [];
  const st = inherit(inh, {});
  const size = len(st["font-size"], 16);
  const weightRaw = st["font-weight"] ?? "400";
  const weight = weightRaw === "bold" ? 700 : weightRaw === "normal" ? 400 : Math.max(100, Math.min(900, Math.round(len(weightRaw, 400) / 100) * 100));
  const lineHeight = lines.length > 1 ? Math.abs(lines[1].y - lines[0].y) : 0;
  const L = lineHeight || size * TEXT_CONTENT;
  const top = lines[0].y - (L - size * TEXT_CONTENT) / 2 - size * TEXT_ASCENT;
  const anchor = st["text-anchor"] ?? "start";
  const left = Math.min(...lines.map((l) => l.x));
  const ls = st["letter-spacing"];
  const letterSpacing = ls && ls !== "normal" ? (ls.endsWith("em") ? parseFloat(ls) * size : len(ls)) : 0;
  const d = decompose(m);
  if (d.skew) ctx.warnings.add("Slanted text was set upright.");
  const color = readColor(st.fill ?? "#000000", st);
  const fills: Paint[] = color && color !== "none" ? [{ type: "solid", color: color.hex, opacity: r3(color.a * opacityOf(st["fill-opacity"])), visible: true }] : [];
  const node: NodeInput = {
    type: "text",
    name: nameOf(el, words.split("\n")[0].trim().slice(0, 40) || "Text"),
    text: words,
    font: knownFont(st["font-family"]),
    size: r2(size * (d.sx || 1)),
    weight,
    italic: st["font-style"] === "italic",
    lineHeight: r2(lineHeight * (d.sx || 1)),
    letterSpacing: r2(letterSpacing * (d.sx || 1)),
    fills,
    rotation: r2(d.rotation),
  };
  if ((st["text-decoration"] ?? "").includes("underline")) node.decoration = "underline";
  else if ((st["text-decoration"] ?? "").includes("line-through")) node.decoration = "strike";
  const hint = numList(el.attrs["data-box"]);
  if (hint.length === 4 && hint.every(Number.isFinite)) {
    // Written by this editor: the exact box, alignment and sizing.
    const pb = placeBox(m, { x: hint[0], y: hint[1], w: hint[2], h: hint[3] }, base);
    const resize = el.attrs["data-resize"];
    const align = el.attrs["data-align"];
    const valign = el.attrs["data-valign"];
    Object.assign(node, {
      x: pb.x,
      y: pb.y,
      w: pb.w,
      h: pb.h,
      rotation: pb.rotation,
      lineHeight: el.attrs["data-line-height"] ? r2(len(el.attrs["data-line-height"]) * pb.scale) : 0,
      sizing: resize === "auto-width" ? { h: "hug", v: "hug" } : resize === "auto-height" ? { h: "fixed", v: "hug" } : { h: "fixed", v: "fixed" },
    });
    if (pb.flipY) node.flipY = true;
    if (align === "center" || align === "right" || align === "justify") node.align = align;
    if (valign === "middle" || valign === "bottom") node.valign = valign;
    // Lines the export broke by wrapping join back into one paragraph.
    if (resize !== "auto-width") node.text = (el.attrs["data-text"] ?? words);
    return [node];
  }
  // The box before turning (its width estimated when the words hug), turned about its centre.
  const wEst = Math.max(...lines.map((l) => l.text.length)) * size * 0.6;
  let left0 = left;
  if (anchor !== "start") {
    // The width is not known here: a fixed box wide enough, aligned like the anchor.
    node.align = anchor === "middle" ? "center" : "right";
    node.w = r2(wEst * (d.sx || 1));
    node.sizing = { h: "fixed", v: "hug" };
    left0 = anchor === "middle" ? lines[0].x - wEst / 2 : lines[0].x - wEst;
  }
  if (d.rotation) {
    const hEst = L * lines.length;
    const c = apply(m, { x: left0 + wEst / 2, y: top + hEst / 2 });
    node.x = r2(c.x - (wEst * (d.sx || 1)) / 2 - base.x);
    node.y = r2(c.y - (hEst * (d.sx || 1)) / 2 - base.y);
  } else {
    const p = apply(m, { x: left0, y: top });
    node.x = r2(p.x - base.x);
    node.y = r2(p.y - base.y);
  }
  return [node];
}

// --- Layers written by this editor's export (data-* hints) ---------------------------------------

const numList = (v: string | undefined) => (v ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number);

function radiusHint(v: string | undefined, scale: number): number | [number, number, number, number] | undefined {
  const r = numList(v);
  if (r.length === 4 && r.every(Number.isFinite)) return r.map((x) => r2(x * scale)) as [number, number, number, number];
  if (r.length === 1 && Number.isFinite(r[0])) return r2(r[0] * scale);
  return undefined;
}

/** The fills and stroke of a hinted shape: its `data-role` children, or its one plain element. */
function shapeParts(ctx: Ctx, kids: El[], inh: Inh, box: { x: number; y: number; w: number; h: number }, scale: number) {
  const fills: Paint[] = [];
  let stroke: Stroke | null = null;
  const roles = kids.some((k) => k.attrs["data-role"]);
  for (const k of kids) {
    const st = inherit(inh, ownStyle(k));
    const role = k.attrs["data-role"];
    if (role === "stroke" || (!roles && st.stroke && st.stroke !== "none")) {
      const s = strokeOf(ctx, st, scale);
      if (s) {
        const align = k.attrs["data-align"];
        stroke = { ...s, align: align === "inside" || align === "outside" ? align : "center", width: k.attrs["data-width"] ? r2(len(k.attrs["data-width"]) * scale) : s.width };
      }
    }
    if (role === "fill" || (!roles && st.fill !== "none")) {
      const p = paintOf(ctx, st.fill ?? "#000000", opacityOf(st["fill-opacity"]), st, box);
      if (p && p !== "none") fills.push(p);
    }
  }
  return { fills, stroke };
}

function fromHints(ctx: Ctx, el: El, m: Mat, inh: Inh, base: Point, own: Record<string, string>): NodeInput[] | null {
  const type = el.attrs["data-type"];
  const name = nameOf(el, "Layer");
  const bx = numList(el.attrs["data-box"]);
  const hasBox = bx.length === 4 && bx.every(Number.isFinite);
  const box = hasBox ? { x: bx[0], y: bx[1], w: bx[2], h: bx[3] } : { x: 0, y: 0, w: 0, h: 0 };
  const p = placeBox(m, box, base);
  const effects = effectsOf(ctx, own.filter, p.scale);
  const flip = (n: NodeInput) => {
    if (p.flipY) n.flipY = true;
    return n;
  };
  if (type === "frame" && hasBox) {
    const bg = el.children.find((c) => c.attrs["data-role"] === "bg");
    const content = el.children.find((c) => c.attrs["data-role"] === "content");
    const origin = { x: p.x + base.x, y: p.y + base.y };
    const parts = bg ? shapeParts(ctx, bg.children, inherit(inh, ownStyle(bg)), box, p.scale) : { fills: [], stroke: null };
    const children = content ? content.children.flatMap((c) => walk(ctx, c, m, inherit(inh, ownStyle(content)), origin)) : [];
    const frame: NodeInput = { type: "frame", name, x: p.x, y: p.y, w: p.w, h: p.h, rotation: p.rotation, clip: el.attrs["data-clip"] === "1", fills: parts.fills, stroke: parts.stroke, effects: bg ? effectsOf(ctx, ownStyle(bg).filter, p.scale) : [], children };
    const r = radiusHint(el.attrs["data-radius"], p.scale);
    if (r !== undefined) frame.radius = r;
    return [flip(frame)];
  }
  if ((type === "rect" || type === "ellipse") && hasBox) {
    const parts = shapeParts(ctx, el.children, inh, box, p.scale);
    const node: NodeInput = { type, name, x: p.x, y: p.y, w: p.w, h: p.h, rotation: p.rotation, fills: parts.fills, stroke: parts.stroke, effects };
    const r = type === "rect" ? radiusHint(el.attrs["data-radius"], p.scale) : undefined;
    if (r !== undefined) node.radius = r;
    return [flip(node)];
  }
  if (type === "image" && hasBox) {
    const img = el.children.find((c) => c.name === "image");
    const href = img ? hrefOf(img) : "";
    if (!href.startsWith("data:image/")) return [];
    const fit = el.attrs["data-fit"];
    const node: NodeInput = { type: "image", name, x: p.x, y: p.y, w: p.w, h: p.h, rotation: p.rotation, asset: `$img:${imageKey(ctx, href)}`, fit: fit === "contain" || fit === "fill" ? fit : "cover", effects };
    const r = radiusHint(el.attrs["data-radius"], p.scale);
    if (r !== undefined) node.radius = r;
    const s = el.children.find((c) => c.attrs["data-role"] === "stroke");
    if (s) node.stroke = shapeParts(ctx, [s], inh, box, p.scale).stroke;
    return [flip(node)];
  }
  if (type === "line") {
    const line = el.children.find((c) => c.name === "line");
    if (!line) return null;
    const out = walk(ctx, line, m, inh, base);
    const [start, end] = (el.attrs["data-arrows"] ?? "none none").split(" ");
    return out.map((n) => ({ ...n, name, effects, arrowStart: start === "arrow" ? "arrow" : "none", arrowEnd: end === "arrow" ? "arrow" : "none", ...(n.stroke ? { stroke: { ...(n.stroke as Stroke), dashed: el.attrs["data-dashed"] === "1" } } : {}) }));
  }
  if (type === "vector" && hasBox) {
    const vb = numList(el.attrs["data-viewbox"]);
    const inner = el.children.find((c) => c.name === "g");
    if (vb.length !== 4 || !inner) return null;
    const paths = inner.children
      .filter((c) => c.name === "path" && c.attrs.d)
      .map((c) => {
        const st = inherit(inh, ownStyle(c));
        const fill = st.fill === undefined || st.fill === "none" ? "none" : flatColor(ctx, st.fill, opacityOf(st["fill-opacity"]), st);
        const stroke = !st.stroke || st.stroke === "none" ? "none" : flatColor(ctx, st.stroke, opacityOf(st["stroke-opacity"]), st);
        return {
          d: c.attrs.d,
          fill,
          stroke,
          strokeWidth: stroke === "none" ? 0 : len(st["stroke-width"], 1),
          cap: (["butt", "round", "square"] as const).find((x) => x === st["stroke-linecap"]) ?? "butt",
          join: (["miter", "round", "bevel"] as const).find((x) => x === st["stroke-linejoin"]) ?? "miter",
          fillRule: st["fill-rule"] === "evenodd" ? ("evenodd" as const) : ("nonzero" as const),
        };
      });
    if (!paths.length) return [];
    const color = el.attrs["data-color"] ?? "#000000";
    return [flip({ type: "vector", name, x: p.x, y: p.y, w: p.w, h: p.h, rotation: p.rotation, viewBox: vb as [number, number, number, number], paths, color: /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "#000000", effects })];
  }
  return null;
}

// --- Entry ------------------------------------------------------------------------------------------

/** An SVG as editable layers: one frame (or one layer when the SVG holds just one). */
export function svgToLayers(src: string, name = "SVG"): SvgResult {
  if (src.length > 8_000_000) return { fail: "it is too large" };
  const root = parseXml(src.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"));
  if (!root || root.name !== "svg") return { fail: "it is not readable SVG" };
  const ctx: Ctx = { ids: new Map(), warnings: new Set(), images: [], fatal: null };
  collectIds(root, ctx.ids);
  const vb = (root.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const pct = (v: string | undefined) => !v || v.trim().endsWith("%");
  const w = pct(root.attrs.width) ? (hasVb ? vb[2] : 0) : len(root.attrs.width, hasVb ? vb[2] : 0);
  const h = pct(root.attrs.height) ? (hasVb ? vb[3] : 0) : len(root.attrs.height, hasVb ? vb[3] : 0);
  if (w <= 0 || h <= 0) return { fail: "it has no size" };
  const m = hasVb ? viewBoxMatrix(vb as [number, number, number, number], w, h, root.attrs.preserveAspectRatio) : IDENTITY;
  const own = ownStyle(root);
  const inh = inherit({}, own);
  const children = root.children.flatMap((c) => walk(ctx, c, m, inh, { x: 0, y: 0 }));
  if (ctx.fatal) return { fail: ctx.fatal };
  if (!children.length) return { fail: "nothing in it could become a layer" };
  let node: NodeInput;
  if (children.length === 1 && (children[0].type === "frame" || children[0].type === "vector") && Math.abs((children[0].x as number) ?? 0) < 0.5 && Math.abs((children[0].y as number) ?? 0) < 0.5) {
    // Figma writes a frame as the whole SVG: no extra frame around it.
    node = children[0];
    if (node.type === "frame" && (node.name === "Frame" || !node.name)) node.name = root.attrs["data-name"] ?? name;
  } else node = frameFrom(root.attrs["data-name"] ?? name, { x: 0, y: 0, w, h, clip: false }, 0, children, []);
  return { node, images: ctx.images, warnings: [...ctx.warnings] };
}

/** Gives every picture placeholder its uploaded asset name (and drops layers whose upload failed). */
export function withAssets(node: NodeInput, assets: Record<string, string>): NodeInput | null {
  const fix = (asset: unknown) => (typeof asset === "string" && asset.startsWith("$img:") ? (assets[asset.slice(5)] ?? null) : asset);
  const out: NodeInput = { ...node };
  if (node.type === "image") {
    const a = fix(node.asset);
    if (!a) return null;
    out.asset = a as string;
  }
  if (Array.isArray(node.fills)) out.fills = (node.fills as Paint[]).flatMap((p): Paint[] => (p.type === "image" ? (fix(p.asset) ? [{ ...p, asset: fix(p.asset) as string }] : []) : [p]));
  if (node.children) out.children = node.children.map((c) => withAssets(c, assets)).filter((c): c is NodeInput => !!c);
  return out;
}
