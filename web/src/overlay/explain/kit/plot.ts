// The lesson kit's 2D pane: a coordinate plane in SVG with clean ticks, and the shapes the brain
// draws on it (functions, parametric curves, points, vectors, segments, areas, polygons, circles,
// text and labelled points). Every shape takes a step and returns a handle whose `set` takes the same
// first arguments again, to animate it or follow a slider. Wheel zooms about the pointer, drag pans.

import { colour, PALETTE } from "./palette";
import { stepOf, type Core } from "./core";

type P = [number, number];
type Opts = { step?: unknown; color?: unknown; [k: string]: unknown };
const SVG = "http://www.w3.org/2000/svg";
const PAD = { l: 52, r: 20, t: 34, b: 44 };

/** About `count` round tick values across [lo, hi]. */
export function ticks(lo: number, hi: number, count = 6): number[] {
  if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  const raw = (hi - lo) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return out;
}

const fmt = (v: number) => (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(1) : String(+v.toPrecision(4)));

type Shape = { el: SVGElement; draw(): void; step: number };

export class Plot {
  private svg: SVGSVGElement;
  private gGrid: SVGGElement;
  private gShapes: SVGGElement;
  private x0: number;
  private x1: number;
  private y0: number;
  private y1: number;
  private home: [number, number, number, number];
  private shapes: Shape[] = [];
  private w = 1;
  private h = 1;
  private dirty = true;

  constructor(readonly core: Core, readonly pane: HTMLElement, private o: Opts = {}) {
    const xr = Array.isArray(o.x) ? (o.x as number[]) : [-5, 5];
    const yr = Array.isArray(o.y) ? (o.y as number[]) : [-5, 5];
    [this.x0, this.x1] = [Number(xr[0]) || 0, Number(xr[1]) || 1];
    [this.y0, this.y1] = [Number(yr[0]) || 0, Number(yr[1]) || 1];
    if (this.x1 <= this.x0) this.x1 = this.x0 + 1;
    if (this.y1 <= this.y0) this.y1 = this.y0 + 1;
    this.home = [this.x0, this.x1, this.y0, this.y1];
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("class", "plot");
    this.gGrid = document.createElementNS(SVG, "g");
    this.gShapes = document.createElementNS(SVG, "g");
    this.svg.append(this.gGrid, this.gShapes);
    pane.append(this.svg);
    new ResizeObserver(() => this.resize()).observe(pane);
    this.resize();
    this.interact();
    core.addRenderer(() => {
      if (!this.dirty) return;
      this.dirty = false;
      this.drawGrid();
      for (const s of this.shapes) core.safely(() => s.draw());
    });
  }

  resize(): void {
    const r = this.pane.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.svg.setAttribute("width", String(this.w));
    this.svg.setAttribute("height", String(this.h));
    this.svg.setAttribute("viewBox", `0 0 ${this.w} ${this.h}`);
    if (this.o.equal === true) this.equalise();
    this.dirty = true;
  }

  /** One unit is as long across as up (a circle looks round). */
  private equalise(): void {
    const iw = this.w - PAD.l - PAD.r;
    const ih = this.h - PAD.t - PAD.b;
    const sx = (this.x1 - this.x0) / iw;
    const sy = (this.y1 - this.y0) / ih;
    if (sx > sy) {
      const mid = (this.y0 + this.y1) / 2;
      const half = (sx * ih) / 2;
      [this.y0, this.y1] = [mid - half, mid + half];
    } else {
      const mid = (this.x0 + this.x1) / 2;
      const half = (sy * iw) / 2;
      [this.x0, this.x1] = [mid - half, mid + half];
    }
  }

  px(x: number): number {
    return PAD.l + ((x - this.x0) / (this.x1 - this.x0)) * (this.w - PAD.l - PAD.r);
  }
  py(y: number): number {
    return this.h - PAD.b - ((y - this.y0) / (this.y1 - this.y0)) * (this.h - PAD.t - PAD.b);
  }
  /** A plot point on the whole stage (for labels). */
  stagePoint(p: P): { x: number; y: number } {
    const pane = this.pane.getBoundingClientRect();
    const stage = this.core.root.getBoundingClientRect();
    return { x: pane.left - stage.left + this.px(p[0]), y: pane.top - stage.top + this.py(p[1]) };
  }

  private interact(): void {
    let drag: { x: number; y: number; v: [number, number, number, number] } | null = null;
    this.svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = this.svg.getBoundingClientRect();
      const fx = (e.clientX - r.left - PAD.l) / (this.w - PAD.l - PAD.r);
      const fy = 1 - (e.clientY - r.top - PAD.t) / (this.h - PAD.t - PAD.b);
      this.zoomAt(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), fx, fy);
    }, { passive: false });
    this.svg.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, v: [this.x0, this.x1, this.y0, this.y1] };
      this.svg.setPointerCapture(e.pointerId);
    });
    this.svg.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = ((e.clientX - drag.x) / (this.w - PAD.l - PAD.r)) * (drag.v[1] - drag.v[0]);
      const dy = ((e.clientY - drag.y) / (this.h - PAD.t - PAD.b)) * (drag.v[3] - drag.v[2]);
      [this.x0, this.x1, this.y0, this.y1] = [drag.v[0] - dx, drag.v[1] - dx, drag.v[2] + dy, drag.v[3] + dy];
      this.dirty = true;
    });
    // A trackpad pinch in Safari's engine (the Mac app): gesture events, zooming about the middle.
    let last = 1;
    const gesture = (type: string, fn: (scale: number) => void) =>
      this.svg.addEventListener(type, (e: Event) => {
        e.preventDefault();
        fn(Number((e as Event & { scale?: number }).scale) || 1);
      });
    gesture("gesturestart", () => (last = 1));
    gesture("gesturechange", (scale) => {
      this.zoomAt(last / Math.max(0.05, scale));
      last = scale;
    });
    const end = () => (drag = null);
    this.svg.addEventListener("pointerup", end);
    this.svg.addEventListener("pointercancel", end);
  }

  private zoomAt(k: number, fx = 0.5, fy = 0.5): void {
    const cx = this.x0 + fx * (this.x1 - this.x0);
    const cy = this.y0 + fy * (this.y1 - this.y0);
    [this.x0, this.x1] = [cx - (cx - this.x0) * k, cx + (this.x1 - cx) * k];
    [this.y0, this.y1] = [cy - (cy - this.y0) * k, cy + (this.y1 - cy) * k];
    this.dirty = true;
  }

  /** Zooms about the middle by a factor of the range (above 1 shows more). */
  zoomBy(factor: number): void {
    this.zoomAt(factor);
  }

  zoom(dir: number): void {
    if (dir === 0) {
      [this.x0, this.x1, this.y0, this.y1] = this.home;
      if (this.o.equal === true) this.equalise();
      this.dirty = true;
    } else this.zoomAt(dir > 0 ? 0.8 : 1.25);
  }

  private drawGrid(): void {
    const xs = ticks(this.x0, this.x1, Math.max(3, Math.round(this.w / 110)));
    const ys = ticks(this.y0, this.y1, Math.max(3, Math.round(this.h / 80)));
    const L = PAD.l, R = this.w - PAD.r, T = PAD.t, B = this.h - PAD.b;
    let s = "";
    if (this.o.grid !== false) {
      for (const x of xs) s += `<line x1="${this.px(x)}" y1="${T}" x2="${this.px(x)}" y2="${B}" stroke="#e7e3fb" stroke-width="1"/>`;
      for (const y of ys) s += `<line x1="${L}" y1="${this.py(y)}" x2="${R}" y2="${this.py(y)}" stroke="#e7e3fb" stroke-width="1"/>`;
    }
    // The axes through zero when zero is in view, else along the edges.
    const ax = this.y0 <= 0 && this.y1 >= 0 ? this.py(0) : B;
    const ay = this.x0 <= 0 && this.x1 >= 0 ? this.px(0) : L;
    s += `<line x1="${L}" y1="${ax}" x2="${R}" y2="${ax}" stroke="${PALETTE.ink}" stroke-opacity=".7" stroke-width="1.4"/>`;
    s += `<line x1="${ay}" y1="${T}" x2="${ay}" y2="${B}" stroke="${PALETTE.ink}" stroke-opacity=".7" stroke-width="1.4"/>`;
    const font = `font-family="-apple-system, system-ui, sans-serif" font-size="11" fill="#6c6979"`;
    for (const x of xs) if (x !== 0 || ay === L) s += `<text x="${this.px(x)}" y="${Math.min(B, ax) + 15}" text-anchor="middle" ${font}>${fmt(x)}</text>`;
    for (const y of ys) if (y !== 0 || ax === B) s += `<text x="${ay - 7}" y="${this.py(y) + 4}" text-anchor="end" ${font}>${fmt(y)}</text>`;
    const big = `font-family="-apple-system, system-ui, sans-serif" font-size="12.5" font-weight="600" fill="${PALETTE.ink}"`;
    if (typeof this.o.xLabel === "string") s += `<text x="${(L + R) / 2}" y="${this.h - 9}" text-anchor="middle" ${big}>${esc(this.o.xLabel)}</text>`;
    // Up the left side, so it never meets the title.
    if (typeof this.o.yLabel === "string") s += `<text x="0" y="0" transform="translate(14 ${(T + B) / 2}) rotate(-90)" text-anchor="middle" ${big}>${esc(this.o.yLabel)}</text>`;
    if (typeof this.o.title === "string") s += `<text x="${(L + R) / 2}" y="${T - 14}" text-anchor="middle" ${big}>${esc(this.o.title)}</text>`;
    this.gGrid.innerHTML = s;
  }

  // --- Shapes --------------------------------------------------------------------------------

  private shape<T extends object>(tag: string, opts: Opts, draw: (el: SVGElement) => void, handle: T, draws = true): T & { el: SVGElement } {
    const el = document.createElementNS(SVG, tag) as SVGElement;
    const c = colour(opts.color ?? "purple");
    el.setAttribute("stroke", c);
    el.setAttribute("stroke-width", String(typeof opts.width === "number" ? opts.width : 2.6));
    el.setAttribute("stroke-linecap", "round");
    el.setAttribute("stroke-linejoin", "round");
    el.setAttribute("fill", "none");
    if (opts.dashed === true) el.setAttribute("stroke-dasharray", "7 6");
    this.gShapes.append(el);
    const s: Shape = { el, step: stepOf(opts), draw: () => draw(el) };
    this.shapes.push(s);
    this.core.reveal({
      step: s.step,
      show: (on, animate) => {
        el.style.display = on ? "" : "none";
        if (on && animate && draws && el instanceof SVGPathElement) {
          // A curve draws itself in.
          el.style.transition = "none";
          el.setAttribute("pathLength", "1");
          el.style.strokeDasharray = "1";
          el.style.strokeDashoffset = "1";
          requestAnimationFrame(() => {
            el.style.transition = "stroke-dashoffset 900ms cubic-bezier(.3,.7,.2,1)";
            el.style.strokeDashoffset = "0";
          });
          setTimeout(() => {
            el.removeAttribute("pathLength");
            el.style.strokeDasharray = opts.dashed === true ? "7 6" : "";
            el.style.strokeDashoffset = "";
            el.style.transition = "";
          }, 950);
        } else if (on && animate) {
          el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 380 });
        }
      },
    });
    this.dirty = true;
    return Object.assign(handle, { el });
  }

  private pathOf(points: P[]): string {
    let d = "";
    let pen = false;
    const limit = (this.h + this.w) * 4;
    for (const [x, y] of points) {
      const X = this.px(x);
      const Y = this.py(y);
      if (!Number.isFinite(X) || !Number.isFinite(Y) || Math.abs(Y) > limit) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${X.toFixed(2)} ${Y.toFixed(2)}`;
      pen = true;
    }
    return d;
  }

  private sample(f: (x: number) => number, a: number, b: number): P[] {
    const n = Math.max(80, Math.min(1600, Math.round(this.w * 1.5)));
    const out: P[] = [];
    let last: number | null = null;
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n;
      const y = f(x);
      // A jump through the edge of the view (tan, 1/x) is a break, not a line.
      if (last !== null && Number.isFinite(y) && Math.abs(y - last) > (this.y1 - this.y0) * 3) out.push([x, NaN]);
      out.push([x, y]);
      last = Number.isFinite(y) ? y : null;
    }
    return out;
  }

  fn(f: (x: number) => number, opts: Opts = {}) {
    let fun = f;
    const dom = Array.isArray(opts.domain) ? (opts.domain as number[]) : null;
    const h = this.shape("path", opts, (el) => {
      const a = dom ? Math.max(this.x0, dom[0]) : this.x0;
      const b = dom ? Math.min(this.x1, dom[1]) : this.x1;
      el.setAttribute("d", b > a ? this.pathOf(this.sample(fun, a, b)) : "");
    }, { set: (g: (x: number) => number) => { fun = g; this.dirty = true; } });
    if (typeof opts.label === "string") {
      const lx = dom ? dom[0] + (dom[1] - dom[0]) * 0.72 : this.x0 + (this.x1 - this.x0) * 0.72;
      this.core.label(opts.label, () => { const y = fun(lx); return Number.isFinite(y) && y >= this.y0 && y <= this.y1 ? this.stagePoint([lx, y]) : null; }, { step: opts.step, color: opts.color ?? "purple" });
    }
    return h;
  }

  curve(f: (t: number) => P, range: number[] = [0, 1], opts: Opts = {}) {
    let fun = f;
    let [t0, t1] = [Number(range[0]) || 0, Number(range[1]) || 1];
    const pts = () => Array.from({ length: 600 }, (_, i) => fun(t0 + ((t1 - t0) * i) / 599));
    const h = this.shape("path", opts, (el) => el.setAttribute("d", this.pathOf(pts())), {
      set: (g: (t: number) => P, r?: number[]) => {
        fun = g;
        if (r) [t0, t1] = [Number(r[0]) || 0, Number(r[1]) || 1];
        this.dirty = true;
      },
    });
    if (typeof opts.label === "string") this.core.label(opts.label, () => this.stagePoint(fun(t0 + (t1 - t0) * 0.6)), { step: opts.step, color: opts.color ?? "purple" });
    return h;
  }

  points(list: P[], opts: Opts = {}) {
    let pts = list;
    const r = typeof opts.size === "number" ? opts.size : 4.5;
    const c = colour(opts.color ?? "purple");
    const h = this.shape("g", { ...opts, width: 0 }, (el) => {
      el.innerHTML = pts.map(([x, y]) => `<circle cx="${this.px(x)}" cy="${this.py(y)}" r="${r}" fill="${c}" stroke="#fff" stroke-width="1.5"/>`).join("");
    }, { set: (p: P[]) => { pts = p; this.dirty = true; } });
    if (Array.isArray(opts.labels)) (opts.labels as unknown[]).forEach((t, i) => t && this.core.label(String(t), () => (pts[i] ? this.stagePoint(pts[i]) : null), { step: opts.step, color: opts.color }));
    return h;
  }

  dot(p: P, opts: Opts = {}) {
    let at = p;
    const r = typeof opts.size === "number" ? opts.size : 7;
    const c = colour(opts.color ?? "orange");
    const h = this.shape("circle", { ...opts, width: 2 }, (el) => {
      el.setAttribute("cx", String(this.px(at[0])));
      el.setAttribute("cy", String(this.py(at[1])));
      el.setAttribute("r", String(r));
      el.setAttribute("fill", c);
      el.setAttribute("stroke", "#fff");
    }, { set: (q: P) => { at = q; this.dirty = true; } }, false);
    if (typeof opts.label === "string") this.core.label(opts.label, () => this.stagePoint(at), { step: opts.step, color: opts.color ?? "orange" });
    return h;
  }

  vector(a: P, b: P, opts: Opts = {}) {
    let [p, q] = [a, b];
    const c = colour(opts.color ?? "ink");
    const h = this.shape("g", opts, (el) => {
      const [x0, y0, x1, y1] = [this.px(p[0]), this.py(p[1]), this.px(q[0]), this.py(q[1])];
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const hl = 11;
      const w = typeof opts.width === "number" ? opts.width : 2.6;
      el.innerHTML = `<line x1="${x0}" y1="${y0}" x2="${x1 - Math.cos(ang) * hl * 0.6}" y2="${y1 - Math.sin(ang) * hl * 0.6}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>` +
        `<path d="M${x1} ${y1} L${x1 - hl * Math.cos(ang - 0.42)} ${y1 - hl * Math.sin(ang - 0.42)} L${x1 - hl * Math.cos(ang + 0.42)} ${y1 - hl * Math.sin(ang + 0.42)} Z" fill="${c}" stroke="none"/>`;
    }, { set: (a2: P, b2: P) => { p = a2; q = b2; this.dirty = true; } }, false);
    if (typeof opts.label === "string") this.core.label(opts.label, () => this.stagePoint([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]), { step: opts.step, color: opts.color ?? "ink" });
    return h;
  }

  segment(a: P, b: P, opts: Opts = {}) {
    let [p, q] = [a, b];
    return this.shape("path", opts, (el) => el.setAttribute("d", this.pathOf([p, q])), { set: (a2: P, b2: P) => { p = a2; q = b2; this.dirty = true; } });
  }

  vline(x: number, opts: Opts = {}) {
    let v = x;
    return this.shape("path", { dashed: true, width: 1.6, ...opts }, (el) => el.setAttribute("d", this.pathOf([[v, this.y0], [v, this.y1]])), { set: (x2: number) => { v = x2; this.dirty = true; } });
  }

  hline(y: number, opts: Opts = {}) {
    let v = y;
    return this.shape("path", { dashed: true, width: 1.6, ...opts }, (el) => el.setAttribute("d", this.pathOf([[this.x0, v], [this.x1, v]])), { set: (y2: number) => { v = y2; this.dirty = true; } });
  }

  area(f: (x: number) => number, g: ((x: number) => number) | number = 0, range: number[] = [0, 1], opts: Opts = {}) {
    let [ff, gg] = [f, typeof g === "function" ? g : () => Number(g) || 0];
    const [a, b] = [Number(range[0]) || 0, Number(range[1]) || 1];
    const c = colour(opts.color ?? "purple");
    const h = this.shape("path", { ...opts, width: 0 }, (el) => {
      const top = this.sample(ff, a, b).filter(([, y]) => Number.isFinite(y));
      const bottom = this.sample(gg, a, b).filter(([, y]) => Number.isFinite(y)).reverse();
      el.setAttribute("d", this.pathOf([...top, ...bottom]).replace(/M/g, (_m, i) => (i === 0 ? "M" : "L")) + "Z");
      el.setAttribute("fill", c);
      el.setAttribute("fill-opacity", String(typeof opts.opacity === "number" ? opts.opacity : 0.18));
      el.setAttribute("stroke", "none");
    }, { set: (f2: (x: number) => number, g2?: (x: number) => number) => { ff = f2; if (g2) gg = g2; this.dirty = true; } }, false);
    return h;
  }

  polygon(list: P[], opts: Opts = {}) {
    let pts = list;
    const c = colour(opts.color ?? "purple");
    return this.shape("path", opts, (el) => {
      el.setAttribute("d", this.pathOf(pts) + "Z");
      if (opts.fill !== false) {
        el.setAttribute("fill", typeof opts.fill === "string" ? colour(opts.fill) : c);
        el.setAttribute("fill-opacity", String(typeof opts.opacity === "number" ? opts.opacity : 0.16));
      }
    }, { set: (p: P[]) => { pts = p; this.dirty = true; } }, false);
  }

  circle(center: P, r: number, opts: Opts = {}) {
    let [cc, rr] = [center, r];
    const c = colour(opts.color ?? "purple");
    return this.shape("ellipse", opts, (el) => {
      el.setAttribute("cx", String(this.px(cc[0])));
      el.setAttribute("cy", String(this.py(cc[1])));
      el.setAttribute("rx", String(Math.abs(this.px(cc[0] + rr) - this.px(cc[0]))));
      el.setAttribute("ry", String(Math.abs(this.py(cc[1] + rr) - this.py(cc[1]))));
      if (opts.fill) {
        el.setAttribute("fill", typeof opts.fill === "string" ? colour(opts.fill) : c);
        el.setAttribute("fill-opacity", String(typeof opts.opacity === "number" ? opts.opacity : 0.16));
      }
    }, { set: (c2: P, r2?: number) => { cc = c2; if (typeof r2 === "number") rr = r2; this.dirty = true; } }, false);
  }

  text(p: P, text: string, opts: Opts = {}) {
    let [at, t] = [p, String(text)];
    const size = typeof opts.size === "number" ? opts.size : 13;
    return this.shape("text", { ...opts, width: 0 }, (el) => {
      el.setAttribute("x", String(this.px(at[0])));
      el.setAttribute("y", String(this.py(at[1])));
      el.setAttribute("fill", colour(opts.color ?? "ink"));
      el.setAttribute("stroke", "none");
      el.setAttribute("font-family", "-apple-system, system-ui, sans-serif");
      el.setAttribute("font-size", String(size));
      el.setAttribute("font-weight", "600");
      el.setAttribute("text-anchor", opts.align === "left" ? "start" : opts.align === "right" ? "end" : "middle");
      el.textContent = t;
    }, { set: (q: P, s?: string) => { at = q; if (typeof s === "string") t = s; this.dirty = true; } }, false);
  }

  label(p: P, text: string, opts: Opts = {}) {
    let at = p;
    const l = this.core.label(text, () => this.stagePoint(at), opts);
    return { set: (q: P) => (at = q), el: l.el };
  }

  /** A shape's handle changed outside a set (rare): draw again. */
  redraw(): void {
    this.dirty = true;
  }

  /** The plane as an image (for the snapshot). */
  image(): Promise<HTMLImageElement | null> {
    const xml = new XMLSerializer().serializeToString(this.svg);
    const img = new Image();
    return new Promise((done) => {
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    });
  }

  get empty(): boolean {
    return this.shapes.length === 0;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
