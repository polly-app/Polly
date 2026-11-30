// The lesson kit: what runs inside the sandboxed frame of a lesson. It is bundled into one script
// (with three.js) by the `lesson-kit` Vite plugin and put in the frame's document with the lesson's
// own code (lessonDoc.ts). It gives the code two globals, THREE and kit, runs it, fits the view,
// takes a picture of the last step for the brain, and then follows the window's steps and zoom.
//
// The frame has no network (its policy blocks every fetch) and an opaque origin: it cannot reach
// Polly's page, the bridge or the backend. It only posts messages to the window, which checks them.

import { Core, errorText, loopGuard, loopsFrom, post, stepOf, type Mode } from "./core";
import { colour, PAPER } from "./palette";
import { Plot } from "./plot";
import { Stage3D, THREE } from "./three3d";
import STYLE from "./style";

declare global {
  interface Window {
    __lp?: () => void;
    __lesson?: { mode?: Mode; id?: string };
    __runLesson?: (fn: (three: typeof THREE, kit: unknown) => unknown) => void;
    THREE?: typeof THREE;
    kit?: unknown;
  }
}

let reported = false;
let ready = false;
let wanted = 1;
const started = performance.now();

function report(ok: boolean, error = "", warnings: string[] = [], picture: string | null = null): void {
  if (reported) return;
  reported = true;
  post({ type: "report", ok, error, warnings, picture, ms: Math.round(performance.now() - started) });
}

/** The line in the frame's document where the lesson's code starts (lessonDoc.ts puts it there). */
const CODE_LINE = Number(document.documentElement.dataset.codeLine || 0);

// A syntax error in the lesson's code, or one thrown before it awaits: the code never ran.
addEventListener("error", (e) => {
  const where = e.lineno && e.lineno > CODE_LINE ? ` (line ${e.lineno - CODE_LINE})` : "";
  if (!ready) report(false, `${e.message || "The code could not run"}${where}`);
});
addEventListener("unhandledrejection", (e) => {
  if (!ready) report(false, errorText(e.reason));
});

const style = document.createElement("style");
style.textContent = STYLE;
document.head.append(style);

const info = window.__lesson ?? {};
const mode: Mode = info.mode === "2d" || info.mode === "3d+2d" ? info.mode : "3d";
const core = new Core(mode);
let stage3d: Stage3D | null = null;
try {
  stage3d = core.pane3d ? new Stage3D(core, core.pane3d) : null;
} catch (e) {
  report(false, `3D is not available here (${errorText(e)}). Use mode "2d".`);
}
let plot: Plot | null = null;

const need3d = (what: string): Stage3D => {
  if (!stage3d) throw new Error(`kit.${what} needs a 3D pane: use mode "3d" or "3d+2d".`);
  return stage3d;
};

type Opts = Record<string, unknown>;

const kit = {
  get scene() {
    return need3d("scene").scene;
  },
  get camera() {
    return need3d("camera").camera;
  },
  get renderer() {
    return need3d("renderer").renderer;
  },
  get controls() {
    return need3d("controls").controls;
  },
  get step() {
    return core.step;
  },
  color: colour,
  add: (o: THREE.Object3D, opts?: Opts) => need3d("add").add(o, opts),
  mat: (c?: unknown, opts?: Opts) => need3d("mat").mat(c, opts),
  roundedBox: (w?: number, h?: number, d?: number, r?: number) => need3d("roundedBox").roundedBox(w, h, d, r),
  lathe: (profile: number[][], segments?: number) => need3d("lathe").lathe(profile, segments),
  extrude: (outline: number[][], depth?: number, opts?: Opts) => need3d("extrude").extrude(outline, depth, opts),
  surface: (f: (u: number, v: number) => number[], segments?: number) => need3d("surface").surface(f, segments),
  around: (o: THREE.Object3D, count: number, opts?: Opts) => need3d("around").around(o, count, opts),
  row: (o: THREE.Object3D, count: number, offset?: number[]) => need3d("row").row(o, count, offset),
  cutaway: (o: THREE.Object3D, opts?: Opts) => need3d("cutaway").cutaway(o, opts),
  label(target: unknown, text: string, opts: Opts = {}) {
    // A 2D point goes on the plane when there is no 3D pane (or the plane is all there is).
    if (Array.isArray(target) && target.length === 2 && (!stage3d || opts.plot === true)) {
      if (!plot) throw new Error("kit.label([x, y], …) needs kit.plot(...) first.");
      return plot.label(target as [number, number], text, opts);
    }
    return need3d("label").label(target as THREE.Object3D, text, opts);
  },
  arrow: (a: unknown, b: unknown, opts?: Opts) => need3d("arrow").arrow(a as number[], b as number[], opts),
  line: (pts: unknown[], opts?: Opts) => need3d("line").line(pts as number[][], opts),
  tube: (pts: unknown[], opts?: Opts) => need3d("tube").tube(pts as number[][], opts),
  flow: (pts: unknown[], opts?: Opts) => need3d("flow").flow(pts as number[][], opts),
  grid: (opts?: Opts) => need3d("grid").grid(opts),
  axes: (opts?: Opts) => need3d("axes").axes(opts),
  highlight: (o: THREE.Object3D, opts?: Opts) => need3d("highlight").highlight(o, opts),
  focus: (t: unknown, opts?: Opts) => need3d("focus").focus(t === "all" ? "all" : (t as THREE.Object3D), opts),
  plot(opts: Opts = {}) {
    if (!core.pane2d) throw new Error('kit.plot needs a 2D pane: use mode "2d" or "3d+2d".');
    plot ??= new Plot(core, core.pane2d, opts);
    return plot;
  },
  onFrame: (fn: (t: number, dt: number) => void) => core.onFrame(fn),
  onStep: (fn: (n: number) => void) => core.onStep(fn),
  slider(o: Opts) {
    const min = Number(o.min ?? 0);
    const max = Number(o.max ?? 1);
    const box = document.createElement("label");
    box.className = "ctl";
    const name = document.createElement("span");
    name.textContent = String(o.label ?? "");
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(o.step ?? (max - min) / 200);
    input.value = String(o.value ?? min);
    const out = document.createElement("b");
    const show = () => (out.textContent = String(+Number(input.value).toPrecision(3)));
    show();
    input.addEventListener("input", () => {
      show();
      if (typeof o.onChange === "function") core.safely(() => (o.onChange as (v: number) => void)(Number(input.value)));
    });
    box.append(name, input, out);
    core.controlsBar.append(box);
    if (typeof o.onChange === "function") core.safely(() => (o.onChange as (v: number) => void)(Number(input.value)));
    return { get value() { return Number(input.value); } };
  },
  toggle(o: Opts) {
    let on = o.value === true;
    const btn = document.createElement("button");
    btn.className = "ctl ctl-toggle";
    const draw = () => {
      btn.textContent = `${String(o.label ?? "")}: ${on ? "on" : "off"}`;
      btn.dataset.on = on ? "1" : "";
    };
    draw();
    btn.addEventListener("click", () => {
      on = !on;
      draw();
      if (typeof o.onChange === "function") core.safely(() => (o.onChange as (v: boolean) => void)(on));
    });
    core.controlsBar.append(btn);
    if (typeof o.onChange === "function") core.safely(() => (o.onChange as (v: boolean) => void)(on));
    return { get value() { return on; } };
  },
};

window.THREE = THREE;
window.kit = kit;
window.__lp = loopGuard;


async function snapshot(): Promise<string | null> {
  try {
    const r = core.root.getBoundingClientRect();
    const scale = Math.min(1.6, 1400 / Math.max(1, r.width));
    const c = document.createElement("canvas");
    c.width = Math.round(r.width * scale);
    c.height = Math.round(r.height * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, c.width, c.height);
    const at = (el: Element) => {
      const p = el.getBoundingClientRect();
      return [(p.left - r.left) * scale, (p.top - r.top) * scale, p.width * scale, p.height * scale] as const;
    };
    if (stage3d && core.pane3d) ctx.drawImage(stage3d.renderer.domElement, ...at(core.pane3d));
    if (plot && core.pane2d) {
      const img = await plot.image();
      if (img) ctx.drawImage(img, ...at(core.pane2d));
    }
    core.drawLabels(ctx, scale);
    return c.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  }
}

/** After the code ran: fit the view, show the last step, take its picture, then go to the step the
 *  window wants. */
async function finish(): Promise<void> {
  ready = true;
  stage3d?.fit();
  core.setStep(core.maxStep, false);
  await core.frames(6);
  const warnings: string[] = [];
  if ((!stage3d || stage3d.empty) && (!plot || plot.empty)) warnings.push("Nothing was drawn: add parts with kit.add or shapes on kit.plot.");
  if (core.pane2d && !plot && mode !== "3d") warnings.push('Mode is "' + mode + '" but kit.plot(...) was never called: the 2D pane is empty.');
  if (stage3d && stage3d.empty && mode !== "2d") warnings.push('Mode is "' + mode + '" but nothing was added to the 3D scene.');
  // The picture is of this very frame, drawn now, of the whole scene at the pane's size now.
  stage3d?.homeNow();
  plot?.resize();
  core.tick();
  warnings.push(...core.labelWarnings());
  if (core.firstError) warnings.unshift(`Code in kit.onFrame, kit.onStep or a control failed and was stopped: ${core.firstError}`);
  const picture = await snapshot();
  report(true, "", warnings, picture);
  core.setStep(wanted, false);
  post({ type: "steps", max: core.maxStep });
}

window.__runLesson = (fn) => {
  core.run();
  Promise.resolve()
    .then(() => {
      loopsFrom();
      return fn(THREE, kit);
    })
    .then(finish, (e) => {
      ready = true;
      report(false, errorText(e));
    });
};

// When the page itself got a pinch or a scroll last: the app's copy of it is then ignored.
const LOCAL_WINS_MS = 400;
let lastLocalZoom = -Infinity;
for (const type of ["wheel", "gesturestart", "gesturechange"]) addEventListener(type, () => (lastLocalZoom = performance.now()), { capture: true, passive: true });

addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const m = e.data as { type?: string; n?: unknown; dir?: unknown };
  if (m?.type === "step") {
    wanted = stepOf({ step: m.n });
    if (reported) core.setStep(wanted, true);
  } else if (m?.type === "nativeZoom") {
    // The app's copy of a pinch or scroll: only when this page did not get it itself.
    if (performance.now() - lastLocalZoom < LOCAL_WINS_MS) return;
    const n = m as { pinch?: unknown; dy?: unknown };
    // NSEvent: a pinch's magnification (+ in); a scroll's dy is the opposite sign of the DOM's deltaY.
    const factor = typeof n.pinch === "number" ? 1 / Math.max(0.2, 1 + n.pinch) : typeof n.dy === "number" ? Math.exp(-n.dy * 0.0025) : 1;
    if (factor === 1) return;
    if (stage3d) stage3d.dollyBy(factor);
    plot?.zoomBy(factor);
  } else if (m?.type === "zoom") {
    const dir = Number(m.dir) || 0;
    stage3d?.zoom(dir);
    plot?.zoom(dir);
  }
});
