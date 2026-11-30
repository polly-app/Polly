// The lesson kit's core inside the sandboxed frame: the stage (one or two panes), steps, labels with
// their leader lines, the frame loop, and the messages to and from the lesson window. The 3D and 2D
// parts (three3d.ts, plot.ts) build on it; index.ts puts it together.

import { colour, PALETTE } from "./palette";
import { layoutLabels, leaderEnd, overlapping, type Box, type LabelOut, type Point } from "./layout";

export type Mode = "3d" | "2d" | "3d+2d";

/** Anything that appears at a step and stays: shown when the lesson's step reaches it. */
export type Reveal = { step: number; show(on: boolean, animate: boolean): void };

export type Label = {
  key: string;
  text: string;
  step: number;
  color: string;
  /** Where the labelled point is on the stage now, or null (behind the camera, hidden). */
  at(): Point | null;
  el: HTMLDivElement;
  w: number;
  h: number;
  slot?: number;
};

type ToParent = { type: string; [k: string]: unknown };

export const post = (m: ToParent) => parent.postMessage({ source: "polly-lesson", ...m }, "*");

/** The longest a loop in the lesson's code may run in one go (lessonDoc.ts guards every loop). */
export const LOOP_LIMIT_MS = 2500;
let loopStart = performance.now();
/** A new stretch of the lesson's code starts (its run, a frame, a step, a slider). */
export const loopsFrom = () => void (loopStart = performance.now());
/** Called at the top of every loop body in the lesson's code. */
export function loopGuard(): void {
  if (performance.now() - loopStart > LOOP_LIMIT_MS) throw new Error(`A loop ran for more than ${LOOP_LIMIT_MS / 1000} seconds. Make it end sooner, or spread the work over frames with kit.onFrame.`);
}

const SVG = "http://www.w3.org/2000/svg";

export function stepOf(o: { step?: unknown } | undefined): number {
  const n = Number(o?.step ?? 1);
  return Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : 1;
}

export class Core {
  readonly root: HTMLElement;
  readonly pane3d: HTMLElement | null;
  readonly pane2d: HTMLElement | null;
  step = 1;
  maxStep = 1;
  private reveals: Reveal[] = [];
  private stepFns: ((n: number) => void)[] = [];
  private frameFns: ((t: number, dt: number) => void)[] = [];
  private labels: Label[] = [];
  private labelLayer: HTMLDivElement;
  private leaders: SVGSVGElement;
  private placed: LabelOut[] = [];
  private lastSlots = new Map<string, number>();
  private start = performance.now();
  private last = performance.now();
  private renderers: ((t: number) => void)[] = [];
  readonly controlsBar: HTMLDivElement;
  private failedFrame = false;
  /** The first error thrown by the lesson's frame, step or slider code (for the brain). */
  firstError = "";
  private animating = new Set<{ until: number }>();

  constructor(readonly mode: Mode) {
    this.root = document.getElementById("stage")!;
    this.root.dataset.mode = mode;
    this.pane3d = mode !== "2d" ? this.pane("pane-3d") : null;
    this.pane2d = mode !== "3d" ? this.pane("pane-2d") : null;
    this.leaders = document.createElementNS(SVG, "svg");
    this.leaders.setAttribute("class", "leaders");
    this.root.append(this.leaders);
    this.labelLayer = document.createElement("div");
    this.labelLayer.className = "labels";
    this.root.append(this.labelLayer);
    this.controlsBar = document.createElement("div");
    this.controlsBar.className = "controls";
    this.root.append(this.controlsBar);
  }

  private pane(cls: string): HTMLElement {
    const el = document.createElement("div");
    el.className = `pane ${cls}`;
    this.root.append(el);
    return el;
  }

  // --- Steps ---------------------------------------------------------------------------------

  reveal(r: Reveal): void {
    this.reveals.push(r);
    this.maxStep = Math.max(this.maxStep, r.step);
    r.show(r.step <= this.step, false);
  }

  onStep(fn: (n: number) => void): void {
    this.stepFns.push(fn);
  }

  onFrame(fn: (t: number, dt: number) => void): void {
    this.frameFns.push(fn);
  }

  addRenderer(fn: (t: number) => void): void {
    this.renderers.push(fn);
  }

  setStep(n: number, animate = true): void {
    const was = this.step;
    this.step = Math.max(1, Math.min(30, Math.round(n)));
    for (const r of this.reveals) {
      const on = r.step <= this.step;
      const wasOn = r.step <= was;
      if (on !== wasOn) r.show(on, animate && on);
    }
    for (const l of this.labels) this.styleLabel(l);
    for (const fn of this.stepFns) this.safely(() => fn(this.step));
  }

  // --- Labels --------------------------------------------------------------------------------

  label(text: string, at: () => Point | null, opts: { step?: unknown; color?: unknown } = {}): Label {
    const el = document.createElement("div");
    el.className = "chip";
    const dot = document.createElement("i");
    const span = document.createElement("span");
    span.textContent = String(text).slice(0, 80);
    el.append(dot, span);
    const color = colour(opts.color ?? "ink");
    el.style.setProperty("--c", color);
    this.labelLayer.append(el);
    const l: Label = { key: `l${this.labels.length}`, text: span.textContent, step: stepOf(opts), color, at, el, w: 0, h: 0 };
    this.labels.push(l);
    this.maxStep = Math.max(this.maxStep, l.step);
    this.styleLabel(l);
    return l;
  }

  private styleLabel(l: Label): void {
    const on = l.step <= this.step;
    l.el.dataset.on = on ? "1" : "";
    l.el.dataset.now = l.step === this.step ? "1" : "";
  }

  /** Lays the chips out for this frame and draws their leader lines. */
  private layout(): void {
    const stage = this.root.getBoundingClientRect();
    const items = this.labels
      .filter((l) => l.step <= this.step)
      .map((l) => {
        if (!l.w) {
          const r = l.el.getBoundingClientRect();
          l.w = Math.ceil(r.width);
          l.h = Math.ceil(r.height);
        }
        return { key: l.key, at: l.at(), w: l.w, h: l.h, priority: (l.step === this.step ? 100 : 0) + l.step };
      });
    const avoid: Box[] = [];
    const bar = this.controlsBar.getBoundingClientRect();
    if (bar.width > 0) avoid.push({ x: bar.left - stage.left, y: bar.top - stage.top, w: bar.width, h: bar.height });
    this.placed = layoutLabels(items, { w: stage.width, h: stage.height }, this.lastSlots, avoid);
    const byKey = new Map(this.placed.map((p) => [p.key, p]));
    this.lastSlots = new Map(this.placed.map((p) => [p.key, p.slot]));
    let paths = "";
    for (const l of this.labels) {
      const p = byKey.get(l.key);
      if (!p) {
        l.el.style.visibility = "hidden";
        continue;
      }
      l.el.style.visibility = "";
      l.el.style.transform = `translate(${Math.round(p.box.x)}px, ${Math.round(p.box.y)}px)`;
      const end = leaderEnd(p.at, p.box);
      const now = l.step === this.step;
      paths += `<line x1="${p.at.x.toFixed(1)}" y1="${p.at.y.toFixed(1)}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="${l.color}" stroke-opacity="${now ? 0.95 : 0.55}" stroke-width="1.6"/>`;
      paths += `<circle cx="${p.at.x.toFixed(1)}" cy="${p.at.y.toFixed(1)}" r="3.2" fill="#fff" stroke="${l.color}" stroke-width="1.8"/>`;
    }
    this.leaders.innerHTML = paths;
  }

  /** Label warnings for the brain: chips that overlap, points off the stage. */
  labelWarnings(): string[] {
    const out: string[] = [];
    const text = new Map(this.labels.map((l) => [l.key, l.text]));
    for (const [a, b] of overlapping(this.placed).slice(0, 6)) out.push(`Labels overlap: "${text.get(a)}" and "${text.get(b)}". Shorten them or move their points apart.`);
    const stage = this.root.getBoundingClientRect();
    for (const l of this.labels) {
      if (l.step > this.step) continue;
      const at = l.at();
      if (!at) out.push(`Label "${l.text}" points at something not in view.`);
      else if (at.x < 0 || at.y < 0 || at.x > stage.width || at.y > stage.height) out.push(`Label "${l.text}" points off the stage.`);
    }
    return out.slice(0, 12);
  }

  /** The chips and leader lines as they are now, for the snapshot. */
  drawLabels(ctx: CanvasRenderingContext2D, scale: number): void {
    const byKey = new Map(this.labels.map((l) => [l.key, l]));
    ctx.save();
    ctx.scale(scale, scale);
    for (const p of this.placed) {
      const l = byKey.get(p.key)!;
      const end = leaderEnd(p.at, p.box);
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.at.x, p.at.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(p.at.x, p.at.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const { x, y, w, h } = p.box;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "rgba(26,20,70,0.16)";
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.arc(x + 10, y + h / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.ink;
      ctx.font = "600 12.5px -apple-system, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(l.text, x + 19, y + h / 2 + 0.5);
    }
    ctx.restore();
  }

  // --- The loop ------------------------------------------------------------------------------

  /** A short animation is running: the loop keeps drawing until it ends. */
  hold(ms: number): void {
    const a = { until: performance.now() + ms };
    this.animating.add(a);
  }

  /** Runs a piece of the lesson's code; false when it threw (said once to the window). */
  safely(fn: () => void): boolean {
    loopsFrom();
    try {
      fn();
      return true;
    } catch (e) {
      if (!this.failedFrame) {
        this.failedFrame = true;
        this.firstError = errorText(e);
        post({ type: "runtime-error", message: this.firstError });
      }
      return false;
    }
  }

  /** One frame: the lesson's frame functions, the panes, the labels. */
  tick(now = performance.now()): void {
    const t = (now - this.start) / 1000;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    // A frame function that throws is dropped: one that loops for ever would cost every frame.
    this.frameFns = this.frameFns.filter((fn) => this.safely(() => fn(t, dt)));
    for (const r of this.renderers) this.safely(() => r(t));
    this.layout();
    for (const a of this.animating) if (a.until < now) this.animating.delete(a);
  }

  run(): void {
    const loop = (now: number) => {
      this.tick(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Waits about `n` frames. A frame that is not painted (a hidden window gives no animation
   *  frames) still gets there: each frame is drawn by hand after 50 ms at most. */
  frames(n: number): Promise<void> {
    return new Promise((done) => {
      const next = (left: number) => {
        if (left <= 0) return done();
        let went = false;
        const go = () => {
          if (went) return;
          went = true;
          next(left - 1);
        };
        requestAnimationFrame(go);
        setTimeout(() => {
          if (!went) this.tick();
          go();
        }, 50);
      };
      next(n);
    });
  }

  /** The SVG of the leader lines (drawn on the snapshot too). */
  get leaderLayer(): SVGSVGElement {
    return this.leaders;
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`.slice(0, 500);
  return String(e).slice(0, 500);
}
