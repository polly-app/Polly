// The explainer's line guard. The backend checks every line first (backend/.../companion/explain.py);
// the page checks again, because the page is what draws. A bad line is dropped and the build goes
// on. Data only: no line can carry code, a URL or a style.

export const MAX_PARTS = 600;
export const MAX_ANIMS = 20;
export const MAX_STEP = 30;

export const SHAPES = ["sphere", "box", "cylinder", "capsule", "cone", "torus", "tube", "lathe", "extrude"] as const;
export const MATERIALS = ["grey", "light", "dark", "lilac", "blue", "lime", "yellow", "ink"] as const;
export const ICONS = ["check", "cross", "arrow", "bolt", "cloud", "gear", "heart", "info", "lock", "star", "user", "warning"] as const;
export const PROPS = ["pos.x", "pos.y", "pos.z", "rot.x", "rot.y", "rot.z", "scale", "visible", "color"] as const;

export type Shape = (typeof SHAPES)[number];
export type MaterialKey = (typeof MATERIALS)[number];
export type IconName = (typeof ICONS)[number];
export type Prop = (typeof PROPS)[number];
export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export type SceneLine = { k: "scene"; title: string; kind: "2d" | "3d"; bg: "paper" };
export type PartLine = { k: "part"; id: string; shape: Shape; m: MaterialKey; pos: Vec3; size: Vec3; rot: Vec3; step: number; points?: number[][]; depth?: number };
export type LabelLine = { k: "label"; part: string; text: string; step: number };
export type ArrowLine = { k: "arrow"; from: number[]; to: number[]; text: string; step: number };
export type AnimLine =
  | { k: "anim"; type: "spin"; part: string; axis: "x" | "y" | "z"; speed: number; step: number }
  | { k: "anim"; type: "move-along"; part: string; path: Vec3[]; duration: number; loop: boolean; step: number }
  | { k: "anim"; type: "pulse"; part: string; min: number; max: number; period: number; step: number }
  | { k: "anim"; type: "flow"; path: Vec3[]; count: number; speed: number; m: MaterialKey; step: number };
export type StepLine = { k: "step"; n: number; say: string };
export type Bind = { parts: string[]; prop: Prop };
export type ControlValue = number | string | boolean;
export type ControlLine =
  | { k: "control"; id: string; type: "slider"; label: string; bind: Bind; min: number; max: number; value: number }
  | { k: "control"; id: string; type: "toggle"; label: string; bind: Bind; value: boolean }
  | { k: "control"; id: string; type: "choice"; label: string; bind: Bind; options: { label: string; value: ControlValue }[]; value: ControlValue };
export type ChartLine = { k: "chart"; type: "bar" | "line" | "pie"; title: string; data: [string, number][]; step: number };
export type TableLine = { k: "table"; title: string; head: string[]; rows: string[][]; step: number };
export type TimelineLine = { k: "timeline"; title: string; items: { at: string; text: string }[]; step: number };
export type FlowLine = { k: "flow"; title: string; nodes: { id: string; text: string }[]; edges: [string, string][]; step: number };
export type IconLine = { k: "icon"; name: IconName; pos: Vec2; text: string; step: number };
export type BoxLine = { k: "box"; pos: Vec2; size: Vec2; text: string; step: number };
export type TextLine = { k: "text"; pos: Vec2; text: string; step: number };
export type Line =
  | SceneLine | PartLine | LabelLine | ArrowLine | AnimLine | StepLine | ControlLine
  | ChartLine | TableLine | TimelineLine | FlowLine | IconLine | BoxLine | TextLine;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: unknown, lo: number, hi: number, d = 0) => (num(v) ? Math.min(hi, Math.max(lo, v)) : d);
const text = (v: unknown, n = 80) => (typeof v === "string" || num(v) ? String(v).replace(/\s+/g, " ").trim().slice(0, n) : "");
const ID = /^[A-Za-z0-9_-]{1,24}$/;
const id = (v: unknown): string | null => (typeof v === "string" && ID.test(v) ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const step = (v: unknown) => (num(v) ? Math.round(clamp(v, 0, MAX_STEP)) : 0);

function vec(v: unknown, lens: number[], lo: number, hi: number): number[] | null {
  if (!Array.isArray(v) || !lens.includes(v.length) || !v.every(num)) return null;
  return v.map((x) => clamp(x, lo, hi));
}
function points(v: unknown, lens: number[], lo: number, hi: number, least: number): number[][] | null {
  if (!Array.isArray(v) || v.length < least) return null;
  const out = v.slice(0, 32).map((p) => vec(p, lens, lo, hi)).filter((p): p is number[] => p !== null);
  return out.length >= least ? out : null;
}

function bind(raw: unknown): Bind | null {
  if (!isObj(raw) || !oneOf(PROPS, raw.prop)) return null;
  const parts = Array.isArray(raw.parts) ? raw.parts.slice(0, 24).map(id).filter((p): p is string => p !== null) : [];
  const one = id(raw.part);
  if (one) parts.unshift(one);
  return parts.length ? { parts, prop: raw.prop } : null;
}

function part(r: Obj): PartLine | null {
  const pid = id(r.id);
  if (!pid || !oneOf(SHAPES, r.shape)) return null;
  const out: PartLine = {
    k: "part", id: pid, shape: r.shape, m: oneOf(MATERIALS, r.m) ? r.m : "grey",
    pos: (vec(r.pos, [3], -50, 50) as Vec3) ?? [0, 0, 0], size: (vec(r.size, [3], 0.01, 50) as Vec3) ?? [1, 1, 1],
    rot: (vec(r.rot, [3], -360, 360) as Vec3) ?? [0, 0, 0], step: step(r.step),
  };
  if (r.shape === "tube" || r.shape === "lathe") {
    const p = points(r.points, [r.shape === "tube" ? 3 : 2], -50, 50, 2);
    if (!p) return null;
    out.points = p;
  }
  if (r.shape === "extrude") {
    const p = points(r.points, [2], -50, 50, 3);
    if (!p) return null;
    out.points = p;
    out.depth = clamp(r.depth, 0.01, 50, 1);
  }
  return out;
}

function anim(r: Obj): AnimLine | null {
  const s = step(r.step);
  const p = id(r.part);
  const path = () => points(r.path, [3], -50, 50, 2) as Vec3[] | null;
  switch (r.type) {
    case "spin":
      return p ? { k: "anim", type: "spin", part: p, axis: r.axis === "x" || r.axis === "z" ? r.axis : "y", speed: clamp(r.speed, -20, 20, 1), step: s } : null;
    case "move-along": {
      const pa = path();
      return p && pa ? { k: "anim", type: "move-along", part: p, path: pa, duration: clamp(r.duration, 0.2, 120, 4), loop: r.loop !== false, step: s } : null;
    }
    case "pulse": {
      const a = clamp(r.min, 0.1, 5, 0.9);
      const b = clamp(r.max, 0.1, 5, 1.2);
      return p ? { k: "anim", type: "pulse", part: p, min: Math.min(a, b), max: Math.max(a, b), period: clamp(r.period, 0.2, 30, 2), step: s } : null;
    }
    case "flow": {
      const pa = path();
      return pa ? { k: "anim", type: "flow", path: pa, count: Math.round(clamp(r.count, 1, 60, 12)), speed: clamp(r.speed, 0.05, 10, 1), m: oneOf(MATERIALS, r.m) ? r.m : "blue", step: s } : null;
    }
    default:
      return null;
  }
}

function control(r: Obj): ControlLine | null {
  const cid = id(r.id);
  const b = bind(r.bind);
  if (!cid || !b) return null;
  const label = text(r.label, 24);
  if (r.type === "slider") {
    const lo = clamp(r.min, -1000, 1000, 0);
    const hi = clamp(r.max, -1000, 1000, 1);
    return lo < hi ? { k: "control", id: cid, type: "slider", label, bind: b, min: lo, max: hi, value: clamp(r.value, lo, hi, lo) } : null;
  }
  if (r.type === "toggle") return { k: "control", id: cid, type: "toggle", label, bind: b, value: r.value !== false };
  if (r.type === "choice" && Array.isArray(r.options)) {
    const options = r.options
      .slice(0, 8)
      .filter((o): o is Obj => isObj(o) && (num(o.value) || typeof o.value === "string" || typeof o.value === "boolean"))
      .map((o) => ({ label: text(o.label, 24), value: typeof o.value === "string" ? text(o.value, 24) : (o.value as number | boolean) }));
    return options.length ? { k: "control", id: cid, type: "choice", label, bind: b, options, value: options[0].value } : null;
  }
  return null;
}

/** One checked, clamped line, or null (the line is dropped). */
export function cleanLine(raw: unknown): Line | null {
  if (!isObj(raw) || typeof raw.k !== "string") return null;
  const s = step(raw.step);
  switch (raw.k) {
    case "scene":
      return { k: "scene", title: text(raw.title, 60) || "Explainer", kind: raw.kind === "2d" ? "2d" : "3d", bg: "paper" };
    case "part":
      return part(raw);
    case "label": {
      const p = id(raw.part);
      const t = text(raw.text, 40);
      return p && t ? { k: "label", part: p, text: t, step: s } : null;
    }
    case "arrow": {
      const a = vec(raw.from, [2, 3], -50, 50);
      const b = vec(raw.to, [2, 3], -50, 50);
      return a && b && a.length === b.length ? { k: "arrow", from: a, to: b, text: text(raw.text, 40), step: s } : null;
    }
    case "anim":
      return anim(raw);
    case "step": {
      const say = text(raw.say, 240);
      return num(raw.n) && raw.n >= 1 && raw.n <= MAX_STEP && say ? { k: "step", n: Math.round(raw.n), say } : null;
    }
    case "control":
      return control(raw);
    case "chart": {
      if (!(raw.type === "bar" || raw.type === "line" || raw.type === "pie") || !Array.isArray(raw.data)) return null;
      const pie = raw.type === "pie";
      const data = raw.data
        .slice(0, 200)
        .filter((r): r is unknown[] => Array.isArray(r) && r.length === 2 && num(r[1]) && (!pie || r[1] >= 0))
        .slice(0, 24)
        .map((r) => [text(r[0], 24), r[1]] as [string, number]);
      return data.length && !(pie && !data.some((d) => d[1] > 0)) ? { k: "chart", type: raw.type, title: text(raw.title, 40), data, step: s } : null;
    }
    case "table": {
      if (!Array.isArray(raw.head) || !raw.head.length || !Array.isArray(raw.rows)) return null;
      const head = raw.head.slice(0, 6).map((h) => text(h, 24));
      const rows = raw.rows.slice(0, 20).filter(Array.isArray).map((r) => (r as unknown[]).slice(0, head.length).map((c) => text(c, 40)));
      return rows.length ? { k: "table", title: text(raw.title, 40), head, rows, step: s } : null;
    }
    case "timeline": {
      const items = Array.isArray(raw.items)
        ? raw.items.slice(0, 12).filter((i): i is Obj => isObj(i) && text(i.text, 60) !== "").map((i) => ({ at: text(i.at, 16), text: text(i.text, 60) }))
        : [];
      return items.length ? { k: "timeline", title: text(raw.title, 40), items, step: s } : null;
    }
    case "flow": {
      const nodes = Array.isArray(raw.nodes)
        ? raw.nodes.slice(0, 12).filter((n): n is Obj => isObj(n) && id(n.id) !== null).map((n) => ({ id: id(n.id)!, text: text(n.text, 32) }))
        : [];
      const ids = new Set(nodes.map((n) => n.id));
      const edges = Array.isArray(raw.edges)
        ? raw.edges.slice(0, 24).filter((e): e is [string, string] => Array.isArray(e) && e.length === 2 && ids.has(e[0]) && ids.has(e[1])).map((e) => [e[0], e[1]] as [string, string])
        : [];
      return nodes.length ? { k: "flow", title: text(raw.title, 40), nodes, edges, step: s } : null;
    }
    case "icon":
      return oneOf(ICONS, raw.name) ? { k: "icon", name: raw.name, pos: (vec(raw.pos, [2], 0, 100) as Vec2) ?? [50, 50], text: text(raw.text, 40), step: s } : null;
    case "box":
    case "text": {
      const pos = vec(raw.pos, [2], 0, 100) as Vec2 | null;
      const t = text(raw.text, 60);
      if (!pos || !t) return null;
      return raw.k === "box" ? { k: "box", pos, size: (vec(raw.size, [2], 1, 100) as Vec2) ?? [20, 10], text: t, step: s } : { k: "text", pos, text: t, step: s };
    }
    default:
      return null;
  }
}
