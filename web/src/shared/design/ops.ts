// Operations on the design document: validate and apply a batch (all or nothing), and the
// inverse of an applied batch (for undo). Pure; never mutates its input: nodes that do not change
// keep their object, so callers can compare by reference.
//
// The backend's `design/ops.py` applies batches the same way; both pass `fixtures/ops.json`.
// Rules both sides keep:
//   - Ops run in order against the result of the ones before. Any refusal refuses the batch.
//   - `create` may name its node with a temporary id ("$hero"); later ops in the batch use it and
//     the result maps it to the real id. A real id given to `create` must be unused.
//   - `update` replaces each key it sets; `layout`, `sizing` and a non-null `stroke` merge into
//     the current value; arrays (fills, effects, padding, paths, a radius list) are replaced.
//   - After the batch: groups left with no children are removed (deepest first), then every group
//     is refitted to its children's box (deepest first), children keeping their place on screen.

import { defaults, TYPE_NAME } from "./presets";
import type { DesignDoc, DesignNode, NodeInput, NodeType, Op, Page, ParentNode, Reference } from "./types";

export class OpError extends Error {}

export type IdGen = () => string;

/** A random id: "n" and ten base-36 characters. */
export const randomId: IdGen = () => {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return "n" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
};

export type Applied = { doc: DesignDoc; ids: Record<string, string> };

export const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const TEMP_ID = /^\$[A-Za-z0-9_-]{1,40}$/;
export const ASSET = /^[a-f0-9]{64}\.(png|jpg|webp|gif|svg)$/;
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const LIMITS = { batch: 5000, nodes: 20000, pages: 50, refs: 200, name: 120, text: 20000, paints: 8, effects: 8, paths: 64, d: 20000, coord: 1_000_000, size: 100_000 };

const NODE_TYPES: readonly NodeType[] = ["frame", "group", "rect", "ellipse", "line", "text", "image", "vector"];
const isParentType = (t: NodeType) => t === "frame" || t === "group";

// --- Values -------------------------------------------------------------------------------------

const fail = (msg: string): never => {
  throw new OpError(msg);
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function num(v: unknown, what: string, lo: number, hi: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(`${what} must be a number`);
  return clamp(v as number, lo, hi);
}

function bool(v: unknown, what: string): boolean {
  if (typeof v !== "boolean") fail(`${what} must be true or false`);
  return v as boolean;
}

function oneOf<T extends string>(v: unknown, what: string, options: readonly T[]): T {
  if (typeof v !== "string" || !options.includes(v as T)) fail(`${what} must be one of ${options.join(", ")}`);
  return v as T;
}

function str(v: unknown, what: string, max: number): string {
  if (typeof v !== "string") fail(`${what} must be text`);
  return (v as string).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, max);
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa`, as lowercase `#rrggbb` (or `#rrggbbaa` when not opaque). */
export function color(v: unknown, what = "color"): string {
  if (typeof v !== "string" || !HEX.test(v)) fail(`${what} must be a hex colour like #1a2b3c`);
  let hex = (v as string).toLowerCase();
  if (hex.length === 4) hex = "#" + [...hex.slice(1)].map((c) => c + c).join("");
  if (hex.length === 9 && hex.endsWith("ff")) hex = hex.slice(0, 7);
  return hex;
}

/** Degrees into (-180, 180]. */
export function normalAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a === 0 ? 0 : a;
}

const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(`${what} must be an object`);
  return v as Record<string, unknown>;
};
const arr = (v: unknown, what: string, max: number): unknown[] => {
  if (!Array.isArray(v)) fail(`${what} must be a list`);
  if ((v as unknown[]).length > max) fail(`${what} has more than ${max} entries`);
  return v as unknown[];
};

function only(o: Record<string, unknown>, what: string, keys: readonly string[]) {
  for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${what} has an unknown field "${k}"`);
}

function paint(v: unknown, what: string) {
  const p = obj(v, what);
  const type = oneOf(p.type, `${what}.type`, ["solid", "linear", "radial", "image"] as const);
  const visible = p.visible === undefined ? true : bool(p.visible, `${what}.visible`);
  const opacity = p.opacity === undefined ? 1 : num(p.opacity, `${what}.opacity`, 0, 1);
  const stops = () =>
    arr(p.stops, `${what}.stops`, 16).map((s, i) => {
      const o = obj(s, `${what}.stops[${i}]`);
      only(o, `${what}.stops[${i}]`, ["at", "color"]);
      return { at: num(o.at, `${what}.stops[${i}].at`, 0, 1), color: color(o.color, `${what}.stops[${i}].color`) };
    });
  switch (type) {
    case "solid":
      only(p, what, ["type", "color", "opacity", "visible"]);
      return { type, color: color(p.color, `${what}.color`), opacity, visible };
    case "linear": {
      only(p, what, ["type", "angle", "stops", "opacity", "visible"]);
      const s = stops();
      if (s.length < 2) fail(`${what}.stops needs at least two stops`);
      return { type, angle: normalAngle(p.angle === undefined ? 180 : num(p.angle, `${what}.angle`, -100000, 100000)), stops: s, opacity, visible };
    }
    case "radial": {
      only(p, what, ["type", "stops", "opacity", "visible"]);
      const s = stops();
      if (s.length < 2) fail(`${what}.stops needs at least two stops`);
      return { type, stops: s, opacity, visible };
    }
    case "image":
      only(p, what, ["type", "asset", "fit", "visible"]);
      return { type, asset: asset(p.asset, `${what}.asset`), fit: p.fit === undefined ? "cover" : oneOf(p.fit, `${what}.fit`, ["cover", "contain", "fill", "tile"] as const), visible };
  }
}

function asset(v: unknown, what: string): string {
  if (typeof v !== "string" || !ASSET.test(v)) fail(`${what} must be an asset name from an upload (sha256 and an extension)`);
  return v as string;
}

function stroke(v: unknown, current: unknown, what: string) {
  if (v === null) return null;
  const s = obj(v, what);
  only(s, what, ["color", "width", "align", "dashed"]);
  const base = (current as Record<string, unknown> | null) ?? { color: "#000000", width: 1, align: "inside", dashed: false };
  const m = { ...base, ...s };
  return {
    color: color(m.color, `${what}.color`),
    width: num(m.width, `${what}.width`, 0, 1000),
    align: oneOf(m.align, `${what}.align`, ["inside", "center", "outside"] as const),
    dashed: bool(m.dashed, `${what}.dashed`),
  };
}

function effect(v: unknown, what: string) {
  const e = obj(v, what);
  const type = oneOf(e.type, `${what}.type`, ["drop-shadow", "inner-shadow", "layer-blur", "background-blur"] as const);
  const visible = e.visible === undefined ? true : bool(e.visible, `${what}.visible`);
  if (type === "layer-blur" || type === "background-blur") {
    only(e, what, ["type", "blur", "visible"]);
    return { type, blur: num(e.blur ?? 4, `${what}.blur`, 0, 1000), visible };
  }
  only(e, what, ["type", "x", "y", "blur", "spread", "color", "visible"]);
  return {
    type,
    x: num(e.x ?? 0, `${what}.x`, -10000, 10000),
    y: num(e.y ?? 4, `${what}.y`, -10000, 10000),
    blur: num(e.blur ?? 8, `${what}.blur`, 0, 1000),
    spread: num(e.spread ?? 0, `${what}.spread`, -1000, 1000),
    color: color(e.color ?? "#00000040", `${what}.color`),
    visible,
  };
}

function radius(v: unknown, what: string) {
  if (Array.isArray(v)) {
    if (v.length !== 4) fail(`${what} must be one number or four`);
    return v.map((r, i) => num(r, `${what}[${i}]`, 0, LIMITS.size)) as [number, number, number, number];
  }
  return num(v, what, 0, LIMITS.size);
}

function layout(v: unknown, current: unknown, what: string) {
  const l = obj(v, what);
  only(l, what, ["mode", "gap", "padding", "align", "justify", "wrap"]);
  const m = { ...(current as Record<string, unknown>), ...l };
  const pad = m.padding;
  let padding: [number, number, number, number];
  if (typeof pad === "number") {
    const p = num(pad, `${what}.padding`, 0, LIMITS.size);
    padding = [p, p, p, p];
  } else {
    const list = arr(pad, `${what}.padding`, 4);
    if (list.length !== 4) fail(`${what}.padding must be one number or four (top, right, bottom, left)`);
    padding = list.map((p, i) => num(p, `${what}.padding[${i}]`, 0, LIMITS.size)) as [number, number, number, number];
  }
  return {
    mode: oneOf(m.mode, `${what}.mode`, ["none", "row", "column"] as const),
    gap: num(m.gap, `${what}.gap`, -LIMITS.size, LIMITS.size),
    padding,
    align: oneOf(m.align, `${what}.align`, ["start", "center", "end", "stretch"] as const),
    justify: oneOf(m.justify, `${what}.justify`, ["start", "center", "end", "space-between"] as const),
    wrap: bool(m.wrap, `${what}.wrap`),
  };
}

function sizing(v: unknown, current: unknown, what: string) {
  const s = obj(v, what);
  only(s, what, ["h", "v"]);
  const m = { ...(current as Record<string, unknown>), ...s };
  const modes = ["fixed", "hug", "fill"] as const;
  return { h: oneOf(m.h, `${what}.h`, modes), v: oneOf(m.v, `${what}.v`, modes) };
}

function path(v: unknown, what: string) {
  const p = obj(v, what);
  only(p, what, ["d", "fill", "stroke", "strokeWidth", "cap", "join", "fillRule"]);
  const d = typeof p.d === "string" ? p.d : fail(`${what}.d must be path data`);
  if (d.length > LIMITS.d || !PATH_D.test(d)) fail(`${what}.d must be SVG path data (letters MLHVCSQTAZ and numbers)`);
  const paintOf = (c: unknown, key: string, fallback: string) => {
    const value = c === undefined ? fallback : c;
    return value === "none" || value === "current" ? value : color(value, `${what}.${key}`);
  };
  return {
    d: d.trim(),
    fill: paintOf(p.fill, "fill", "current"),
    stroke: paintOf(p.stroke, "stroke", "none"),
    strokeWidth: num(p.strokeWidth ?? 0, `${what}.strokeWidth`, 0, 1000),
    cap: oneOf(p.cap ?? "butt", `${what}.cap`, ["butt", "round", "square"] as const),
    join: oneOf(p.join ?? "miter", `${what}.join`, ["miter", "round", "bevel"] as const),
    fillRule: oneOf(p.fillRule ?? "nonzero", `${what}.fillRule`, ["nonzero", "evenodd"] as const),
  };
}

type Check = (v: unknown, current: unknown, what: string) => unknown;

/** Every property a node may have set, which types have it, and how it is checked. */
const PROPS: Record<string, { types: readonly NodeType[] | "all"; check: Check }> = {
  name: { types: "all", check: (v, _c, w) => str(v, w, LIMITS.name).trim() },
  x: { types: "all", check: (v, _c, w) => num(v, w, -LIMITS.coord, LIMITS.coord) },
  y: { types: "all", check: (v, _c, w) => num(v, w, -LIMITS.coord, LIMITS.coord) },
  w: { types: "all", check: (v, _c, w) => num(v, w, 0, LIMITS.size) },
  h: { types: "all", check: (v, _c, w) => num(v, w, 0, LIMITS.size) },
  rotation: { types: "all", check: (v, _c, w) => normalAngle(num(v, w, -100000, 100000)) },
  flipX: { types: ["frame", "rect", "ellipse", "line", "text", "image", "vector"], check: (v, _c, w) => bool(v, w) },
  flipY: { types: ["frame", "rect", "ellipse", "line", "text", "image", "vector"], check: (v, _c, w) => bool(v, w) },
  visible: { types: "all", check: (v, _c, w) => bool(v, w) },
  locked: { types: "all", check: (v, _c, w) => bool(v, w) },
  opacity: { types: "all", check: (v, _c, w) => num(v, w, 0, 1) },
  sizing: { types: "all", check: sizing },
  absolute: { types: "all", check: (v, _c, w) => bool(v, w) },
  effects: { types: ["frame", "rect", "ellipse", "line", "text", "image", "vector"], check: (v, _c, w) => arr(v, w, LIMITS.effects).map((e, i) => effect(e, `${w}[${i}]`)) },
  fills: { types: ["frame", "rect", "ellipse", "text"], check: (v, _c, w) => arr(v, w, LIMITS.paints).map((p, i) => paint(p, `${w}[${i}]`)) },
  stroke: { types: ["frame", "rect", "ellipse", "line", "image"], check: stroke },
  radius: { types: ["frame", "rect", "image"], check: (v, _c, w) => radius(v, w) },
  clip: { types: ["frame"], check: (v, _c, w) => bool(v, w) },
  layout: { types: ["frame"], check: layout },
  arrowStart: { types: ["line"], check: (v, _c, w) => oneOf(v, w, ["none", "arrow"] as const) },
  arrowEnd: { types: ["line"], check: (v, _c, w) => oneOf(v, w, ["none", "arrow"] as const) },
  text: { types: ["text"], check: (v, _c, w) => str(v, w, LIMITS.text) },
  font: { types: ["text"], check: (v, _c, w) => str(v, w, 80).trim() },
  size: { types: ["text"], check: (v, _c, w) => num(v, w, 1, 1000) },
  weight: { types: ["text"], check: (v, _c, w) => clamp(Math.floor(num(v, w, 100, 900) / 100 + 0.5) * 100, 100, 900) },
  italic: { types: ["text"], check: (v, _c, w) => bool(v, w) },
  lineHeight: { types: ["text"], check: (v, _c, w) => num(v, w, 0, 2000) },
  letterSpacing: { types: ["text"], check: (v, _c, w) => num(v, w, -100, 100) },
  align: { types: ["text"], check: (v, _c, w) => oneOf(v, w, ["left", "center", "right", "justify"] as const) },
  valign: { types: ["text"], check: (v, _c, w) => oneOf(v, w, ["top", "middle", "bottom"] as const) },
  decoration: { types: ["text"], check: (v, _c, w) => oneOf(v, w, ["none", "underline", "strike"] as const) },
  case: { types: ["text"], check: (v, _c, w) => oneOf(v, w, ["none", "upper", "lower", "title"] as const) },
  asset: { types: ["image"], check: (v, _c, w) => (v === "" ? "" : asset(v, w)) },
  fit: { types: ["image"], check: (v, _c, w) => oneOf(v, w, ["cover", "contain", "fill"] as const) },
  viewBox: {
    types: ["vector"],
    check: (v, _c, w) => {
      const list = arr(v, w, 4);
      if (list.length !== 4) fail(`${w} must be four numbers (x, y, width, height)`);
      const box = list.map((n, i) => num(n, `${w}[${i}]`, -LIMITS.coord, LIMITS.coord));
      if (box[2] <= 0 || box[3] <= 0) fail(`${w} needs a width and height above 0`);
      return box;
    },
  },
  paths: { types: ["vector"], check: (v, _c, w) => arr(v, w, LIMITS.paths).map((p, i) => path(p, `${w}[${i}]`)) },
  color: { types: ["vector"], check: (v, _c, w) => color(v, w) },
};

/** The properties a node of `type` may carry (besides id, type, parent and children). */
export const propsOf = (type: NodeType): string[] => Object.keys(PROPS).filter((k) => PROPS[k].types === "all" || (PROPS[k].types as readonly NodeType[]).includes(type));

function setProps(node: DesignNode, set: Record<string, unknown>, what: string): DesignNode {
  const out: Record<string, unknown> = { ...node };
  for (const [key, value] of Object.entries(set)) {
    if (key === "id" || key === "type" || key === "parent" || key === "children") fail(`${what}: "${key}" cannot be set (use move or reorder)`);
    const prop = PROPS[key];
    if (!prop) fail(`${what}: unknown property "${key}"`);
    if (prop.types !== "all" && !prop.types.includes(node.type)) fail(`${what}: a ${node.type} has no "${key}"`);
    if (value === undefined) continue;
    out[key] = prop.check(value, out[key], `${what}: ${key}`);
  }
  if (out.type === "line") out.h = 0;
  if (out.type === "group" && out.rotation !== 0) fail(`${what}: groups do not rotate; rotate the layers inside`);
  return out as DesignNode;
}

// --- The document -------------------------------------------------------------------------------

/** A new empty document with one page. */
export function emptyDoc(name = "Untitled", pageId = "page-1"): DesignDoc {
  return { schema: 1, name, pages: [{ id: pageId, name: "Page 1", background: "#f5f5f5", children: [] }], nodes: {}, references: [] };
}

export const isPage = (doc: DesignDoc, id: string) => doc.pages.some((p) => p.id === id);

/** The children list of a page or a frame/group, or undefined. */
export function childrenOf(doc: DesignDoc, parent: string): string[] | undefined {
  const page = doc.pages.find((p) => p.id === parent);
  if (page) return page.children;
  const node = doc.nodes[parent];
  return node && isParentType(node.type) ? (node as ParentNode).children : undefined;
}

/** The page a node is on. */
export function pageOf(doc: DesignDoc, id: string): Page | undefined {
  let at: string | undefined = id;
  for (let guard = 0; at && guard < 10000; guard++) {
    const page = doc.pages.find((p) => p.id === at);
    if (page) return page;
    at = doc.nodes[at]?.parent;
  }
  return undefined;
}

/** The node and everything under it, parents before children. */
export function subtree(doc: DesignDoc, id: string): string[] {
  const out: string[] = [];
  const walk = (n: string) => {
    out.push(n);
    const node = doc.nodes[n];
    if (node && isParentType(node.type)) (node as ParentNode).children.forEach(walk);
  };
  walk(id);
  return out;
}

/** Whether `id` is `ancestor` or under it. */
export function isWithin(doc: DesignDoc, id: string, ancestor: string): boolean {
  let at: string | undefined = id;
  for (let guard = 0; at && guard < 10000; guard++) {
    if (at === ancestor) return true;
    at = doc.nodes[at]?.parent;
  }
  return false;
}

/** Depth below the page (top-level nodes are 0). */
export function depthOf(doc: DesignDoc, id: string): number {
  let d = 0;
  let at = doc.nodes[id]?.parent;
  while (at && doc.nodes[at]) {
    d++;
    at = doc.nodes[at].parent;
  }
  return d;
}

// --- Applying -----------------------------------------------------------------------------------

/** A working copy: copies a node, page or list once, on first write. */
class Draft {
  doc: DesignDoc;
  private nodesCopied = false;
  private touched = new Set<string>();
  private pagesCopied = false;
  private pageTouched = new Set<string>();
  ids: Record<string, string> = {};
  count: number;

  constructor(doc: DesignDoc) {
    this.doc = { ...doc };
    this.count = Object.keys(doc.nodes).length;
  }

  node(id: string): DesignNode | undefined {
    return this.doc.nodes[id];
  }

  /** The node, copied for writing (children copied too). */
  writable(id: string): DesignNode {
    if (!this.nodesCopied) {
      this.doc.nodes = { ...this.doc.nodes };
      this.nodesCopied = true;
    }
    const node = this.doc.nodes[id];
    if (!this.touched.has(id)) {
      const copy = { ...node } as DesignNode;
      if (isParentType(copy.type)) (copy as ParentNode).children = [...(copy as ParentNode).children];
      this.doc.nodes[id] = copy;
      this.touched.add(id);
    }
    return this.doc.nodes[id];
  }

  put(node: DesignNode) {
    if (!this.nodesCopied) {
      this.doc.nodes = { ...this.doc.nodes };
      this.nodesCopied = true;
    }
    this.doc.nodes[node.id] = node;
    this.touched.add(node.id);
  }

  remove(id: string) {
    if (!this.nodesCopied) {
      this.doc.nodes = { ...this.doc.nodes };
      this.nodesCopied = true;
    }
    delete this.doc.nodes[id];
    this.touched.delete(id);
  }

  page(id: string): Page {
    if (!this.pagesCopied) {
      this.doc.pages = [...this.doc.pages];
      this.pagesCopied = true;
    }
    const i = this.doc.pages.findIndex((p) => p.id === id);
    if (!this.pageTouched.has(id)) {
      this.doc.pages[i] = { ...this.doc.pages[i], children: [...this.doc.pages[i].children] };
      this.pageTouched.add(id);
    }
    return this.doc.pages[i];
  }

  pages(): Page[] {
    if (!this.pagesCopied) {
      this.doc.pages = [...this.doc.pages];
      this.pagesCopied = true;
    }
    return this.doc.pages;
  }

  /** A writable children list of a page or a frame/group. */
  kids(parent: string): string[] {
    if (this.doc.pages.some((p) => p.id === parent)) return this.page(parent).children;
    return (this.writable(parent) as ParentNode).children;
  }

  resolve(id: unknown, what: string): string {
    if (typeof id !== "string") fail(`${what} must be an id`);
    const s = id as string;
    if (s.startsWith("$")) return this.ids[s] ?? fail(`${what}: "${s}" was not created earlier in this batch`);
    return s;
  }
}

const insertAt = (list: string[], id: string, index: number | undefined) => {
  const i = index === undefined ? list.length : Math.max(0, Math.min(list.length, Math.trunc(index)));
  list.splice(i, 0, id);
};

function checkIndex(index: unknown, what: string) {
  if (index !== undefined && (typeof index !== "number" || !Number.isFinite(index))) fail(`${what}: index must be a number`);
}

function parentFor(d: Draft, parent: string, what: string) {
  if (d.doc.pages.some((p) => p.id === parent)) return;
  const node = d.node(parent);
  if (!node) fail(`${what}: there is no page or layer "${parent}"`);
  if (!isParentType(node!.type)) fail(`${what}: a ${node!.type} cannot hold layers; use a frame or a group`);
}

function create(d: Draft, input: unknown, parentId: string, index: unknown, gen: IdGen, what: string): string {
  const raw = obj(input, `${what}: node`);
  const type = oneOf(raw.type, `${what}: node.type`, NODE_TYPES);
  parentFor(d, parentId, what);
  checkIndex(index, what);
  if (d.count >= LIMITS.nodes) fail(`${what}: the file has the most layers it can hold (${LIMITS.nodes})`);

  let id: string;
  const given = raw.id;
  if (given === undefined) id = uniqueId(d, gen);
  else if (typeof given === "string" && TEMP_ID.test(given)) {
    if (d.ids[given]) fail(`${what}: "${given}" is used twice in this batch`);
    id = uniqueId(d, gen);
    d.ids[given] = id;
  } else if (typeof given === "string" && ID.test(given)) {
    if (d.node(given) || d.doc.pages.some((p) => p.id === given)) fail(`${what}: the id "${given}" is taken`);
    id = given;
  } else id = fail(`${what}: node.id must be letters, digits, - or _ (or a temporary $name)`);

  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (k !== "id" && k !== "type" && k !== "children") set[k] = v;
  if (set.parent !== undefined) fail(`${what}: give the parent on the op, not on the node`);
  const fresh = { ...defaults(type), id, type, name: "", parent: parentId } as DesignNode;
  let node = setProps(fresh, set, what);
  if (!node.name) node = { ...node, name: type === "text" && (node as { text: string }).text.trim() ? (node as { text: string }).text.trim().slice(0, 40) : TYPE_NAME[type] };
  d.put(node);
  d.count++;
  insertAt(d.kids(parentId), id, index as number | undefined);

  if (raw.children !== undefined) {
    if (!isParentType(type)) fail(`${what}: a ${type} cannot hold children`);
    arr(raw.children, `${what}: node.children`, LIMITS.batch).forEach((child, i) => create(d, child, id, undefined, gen, `${what} child ${i}`));
  }
  return id;
}

function uniqueId(d: Draft, gen: IdGen): string {
  for (let i = 0; i < 100; i++) {
    const id = gen();
    if (!d.node(id) && !d.doc.pages.some((p) => p.id === id) && !Object.values(d.ids).includes(id)) return id;
  }
  return fail("could not make a new id");
}

function removeFrom(d: Draft, parent: string, id: string) {
  const list = d.kids(parent);
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
}

function deleteNode(d: Draft, id: string) {
  const node = d.node(id)!;
  for (const n of subtree(d.doc, id)) {
    d.remove(n);
    d.count--;
  }
  removeFrom(d, node.parent, id);
}

function applyOne(d: Draft, op: Op, gen: IdGen, i: number) {
  const o = obj(op, `op ${i}`) as Op & Record<string, unknown>;
  const what = `op ${i} (${String(o.op)})`;
  switch (o.op) {
    case "create": {
      only(o, what, ["op", "parent", "index", "node"]);
      create(d, o.node, d.resolve(o.parent, `${what}: parent`), o.index, gen, what);
      return;
    }
    case "update": {
      only(o, what, ["op", "id", "set"]);
      const id = d.resolve(o.id, `${what}: id`);
      if (!d.node(id)) fail(`${what}: there is no layer "${id}"`);
      const set = obj(o.set, `${what}: set`);
      const node = d.writable(id);
      Object.assign(node, setProps(node, set, `${what} ${id}`));
      return;
    }
    case "delete": {
      only(o, what, ["op", "id"]);
      const id = d.resolve(o.id, `${what}: id`);
      if (!d.node(id)) fail(`${what}: there is no layer "${id}"`);
      deleteNode(d, id);
      return;
    }
    case "move": {
      only(o, what, ["op", "id", "parent", "index"]);
      const id = d.resolve(o.id, `${what}: id`);
      const parent = d.resolve(o.parent, `${what}: parent`);
      checkIndex(o.index, what);
      const node = d.node(id);
      if (!node) fail(`${what}: there is no layer "${id}"`);
      parentFor(d, parent, what);
      if (isWithin(d.doc, parent, id)) fail(`${what}: a layer cannot go inside itself`);
      removeFrom(d, node!.parent, id);
      d.writable(id).parent = parent;
      insertAt(d.kids(parent), id, o.index as number | undefined);
      return;
    }
    case "reorder": {
      only(o, what, ["op", "parent", "children"]);
      const parent = d.resolve(o.parent, `${what}: parent`);
      parentFor(d, parent, what);
      const want = arr(o.children, `${what}: children`, LIMITS.nodes).map((c, k) => d.resolve(c, `${what}: children[${k}]`));
      const have = childrenOf(d.doc, parent)!;
      if (want.length !== have.length || new Set(want).size !== want.length || want.some((c) => !have.includes(c))) fail(`${what}: children must be the same layers in a new order`);
      const list = d.kids(parent);
      list.splice(0, list.length, ...want);
      return;
    }
    case "page.create": {
      only(o, what, ["op", "page", "index"]);
      checkIndex(o.index, what);
      const p = obj(o.page, `${what}: page`);
      only(p, `${what}: page`, ["id", "name", "background"]);
      if (d.doc.pages.length >= LIMITS.pages) fail(`${what}: a file holds at most ${LIMITS.pages} pages`);
      let id: string;
      if (p.id === undefined) id = uniqueId(d, gen);
      else if (typeof p.id === "string" && TEMP_ID.test(p.id)) {
        if (d.ids[p.id]) fail(`${what}: "${p.id}" is used twice in this batch`);
        id = uniqueId(d, gen);
        d.ids[p.id] = id;
      } else if (typeof p.id === "string" && ID.test(p.id)) {
        if (d.node(p.id) || d.doc.pages.some((x) => x.id === p.id)) fail(`${what}: the id "${p.id}" is taken`);
        id = p.id;
      } else id = fail(`${what}: page.id must be letters, digits, - or _`);
      const page: Page = {
        id,
        name: p.name === undefined ? `Page ${d.doc.pages.length + 1}` : str(p.name, `${what}: name`, LIMITS.name).trim() || `Page ${d.doc.pages.length + 1}`,
        background: p.background === undefined ? "#f5f5f5" : color(p.background, `${what}: background`),
        children: [],
      };
      const pages = d.pages();
      const at = o.index === undefined ? pages.length : Math.max(0, Math.min(pages.length, Math.trunc(o.index as number)));
      pages.splice(at, 0, page);
      return;
    }
    case "page.update": {
      only(o, what, ["op", "id", "set"]);
      const id = d.resolve(o.id, `${what}: id`);
      if (!d.doc.pages.some((p) => p.id === id)) fail(`${what}: there is no page "${id}"`);
      const set = obj(o.set, `${what}: set`);
      only(set, `${what}: set`, ["name", "background"]);
      const page = d.page(id);
      if (set.name !== undefined) page.name = str(set.name, `${what}: name`, LIMITS.name).trim() || page.name;
      if (set.background !== undefined) page.background = color(set.background, `${what}: background`);
      return;
    }
    case "page.delete": {
      only(o, what, ["op", "id"]);
      const id = d.resolve(o.id, `${what}: id`);
      const page = d.doc.pages.find((p) => p.id === id);
      if (!page) fail(`${what}: there is no page "${id}"`);
      if (d.doc.pages.length === 1) fail(`${what}: a file keeps at least one page`);
      for (const child of [...page!.children]) deleteNode(d, child);
      const pages = d.pages();
      pages.splice(
        pages.findIndex((p) => p.id === id),
        1,
      );
      return;
    }
    case "page.move": {
      only(o, what, ["op", "id", "index"]);
      const id = d.resolve(o.id, `${what}: id`);
      checkIndex(o.index, what);
      const pages = d.pages();
      const from = pages.findIndex((p) => p.id === id);
      if (from < 0) fail(`${what}: there is no page "${id}"`);
      const [page] = pages.splice(from, 1);
      const at = Math.max(0, Math.min(pages.length, Math.trunc((o.index as number) ?? pages.length)));
      pages.splice(at, 0, page);
      return;
    }
    case "ref.add": {
      only(o, what, ["op", "ref", "index"]);
      checkIndex(o.index, what);
      if (d.doc.references.length >= LIMITS.refs) fail(`${what}: a file holds at most ${LIMITS.refs} references`);
      const r = obj(o.ref, `${what}: ref`);
      only(r, `${what}: ref`, ["id", "kind", "title", "note", "asset", "url", "itemId"]);
      const kind = oneOf(r.kind, `${what}: ref.kind`, ["image", "link", "design"] as const);
      let id: string;
      if (r.id === undefined) id = uniqueId(d, gen);
      else if (typeof r.id === "string" && TEMP_ID.test(r.id)) {
        id = uniqueId(d, gen);
        d.ids[r.id] = id;
      } else if (typeof r.id === "string" && ID.test(r.id) && !d.doc.references.some((x) => x.id === r.id)) id = r.id;
      else id = fail(`${what}: ref.id is taken or not valid`);
      const ref = refFields({ id, kind, title: "", note: "" }, r, what);
      const refs = [...d.doc.references];
      const at = o.index === undefined ? refs.length : Math.max(0, Math.min(refs.length, Math.trunc(o.index as number)));
      refs.splice(at, 0, ref);
      d.doc.references = refs;
      return;
    }
    case "ref.update": {
      only(o, what, ["op", "id", "set"]);
      const id = d.resolve(o.id, `${what}: id`);
      const at = d.doc.references.findIndex((r) => r.id === id);
      if (at < 0) fail(`${what}: there is no reference "${id}"`);
      const set = obj(o.set, `${what}: set`);
      only(set, `${what}: set`, ["title", "note", "asset", "url", "itemId"]);
      const refs = [...d.doc.references];
      refs[at] = refFields(refs[at], set, what);
      d.doc.references = refs;
      return;
    }
    case "ref.remove": {
      only(o, what, ["op", "id"]);
      const id = d.resolve(o.id, `${what}: id`);
      if (!d.doc.references.some((r) => r.id === id)) fail(`${what}: there is no reference "${id}"`);
      d.doc.references = d.doc.references.filter((r) => r.id !== id);
      return;
    }
    case "doc.update": {
      only(o, what, ["op", "set"]);
      const set = obj(o.set, `${what}: set`);
      only(set, `${what}: set`, ["name"]);
      if (set.name !== undefined) d.doc.name = str(set.name, `${what}: name`, LIMITS.name).trim() || d.doc.name;
      return;
    }
    default:
      fail(`op ${i}: unknown op "${String((o as { op?: unknown }).op)}"`);
  }
}

function refFields(base: Reference, set: Record<string, unknown>, what: string): Reference {
  const out: Reference = { ...base };
  if (set.title !== undefined) out.title = str(set.title, `${what}: title`, LIMITS.name).trim();
  if (set.note !== undefined) out.note = str(set.note, `${what}: note`, 2000);
  if (set.asset !== undefined) out.asset = asset(set.asset, `${what}: asset`);
  if (set.url !== undefined) out.url = str(set.url, `${what}: url`, 2000).trim();
  if (set.itemId !== undefined) out.itemId = str(set.itemId, `${what}: itemId`, 80).trim();
  if (out.kind === "image" && !out.asset) fail(`${what}: an image reference needs an asset`);
  if (out.kind === "link" && !out.url) fail(`${what}: a link reference needs a url`);
  if (out.kind === "design" && !out.itemId) fail(`${what}: a design reference needs an itemId`);
  return out;
}

// --- After a batch --------------------------------------------------------------------------------

/** The axis-aligned box of a node in its parent's space, rotation included. */
export function boundsInParent(n: Pick<DesignNode, "x" | "y" | "w" | "h" | "rotation">): { x: number; y: number; w: number; h: number } {
  if (!n.rotation) return { x: n.x, y: n.y, w: n.w, h: n.h };
  const r = (n.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  const w = n.w * c + n.h * s;
  const h = n.w * s + n.h * c;
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Rounds away float noise from refits (1e-6 px). */
const tidy = (v: number) => Math.round(v * 1e6) / 1e6;

function settle(d: Draft) {
  // Empty groups go, deepest first, repeatedly (a group may empty its parent group).
  for (;;) {
    const empty = Object.values(d.doc.nodes).filter((n) => n.type === "group" && n.children.length === 0);
    if (!empty.length) break;
    empty.sort((a, b) => depthOf(d.doc, b.id) - depthOf(d.doc, a.id) || (a.id < b.id ? -1 : 1));
    for (const g of empty) if (d.node(g.id)) deleteNode(d, g.id);
  }
  const groups = Object.values(d.doc.nodes)
    .filter((n) => n.type === "group")
    .map((n) => n.id)
    .sort((a, b) => depthOf(d.doc, b) - depthOf(d.doc, a) || (a < b ? -1 : 1));
  for (const gid of groups) {
    const g = d.node(gid) as ParentNode;
    const boxes = g.children.map((c) => boundsInParent(d.node(c)!));
    const x0 = Math.min(...boxes.map((b) => b.x));
    const y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w));
    const y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const dx = tidy(x0);
    const dy = tidy(y0);
    const w = tidy(x1 - x0);
    const h = tidy(y1 - y0);
    if (dx === 0 && dy === 0 && w === g.w && h === g.h) continue;
    if (dx !== 0 || dy !== 0) {
      for (const c of g.children) {
        const child = d.writable(c);
        child.x = tidy(child.x - dx);
        child.y = tidy(child.y - dy);
      }
    }
    const wg = d.writable(gid);
    wg.x = tidy(g.x + dx);
    wg.y = tidy(g.y + dy);
    wg.w = w;
    wg.h = h;
  }
}

/**
 * Applies a batch. Throws `OpError` with a plain reason (naming the op) and changes nothing when
 * any op is refused.
 */
export function applyOps(doc: DesignDoc, ops: readonly Op[], gen: IdGen = randomId): Applied {
  if (!Array.isArray(ops)) fail("ops must be a list");
  if (ops.length > LIMITS.batch) fail(`a batch holds at most ${LIMITS.batch} ops`);
  const d = new Draft(doc);
  ops.forEach((op, i) => applyOne(d, op, gen, i));
  settle(d);
  return { doc: d.doc, ids: d.ids };
}

// --- Inverse --------------------------------------------------------------------------------------

const PAGE_KEYS = ["name", "background"] as const;

/**
 * The ops that take `after` back to `before`, where `after` came from `before` by `applyOps`.
 * Works from the difference of the two, so it covers removed empty groups and refits too.
 */
export function inverseOps(before: DesignDoc, after: DesignDoc): Op[] {
  const out: Op[] = [];
  const pagesBefore = new Map(before.pages.map((p) => [p.id, p]));
  const pagesAfter = new Map(after.pages.map((p) => [p.id, p]));

  // Pages that went away come back (empty; their layers are recreated below).
  before.pages.forEach((p, i) => {
    if (!pagesAfter.has(p.id)) out.push({ op: "page.create", page: { id: p.id, name: p.name, background: p.background }, index: i });
  });

  // Layers that went away come back: each removed subtree as one create, nested, appended to its
  // old parent (the order is set back below). Children that had moved out are moved back below.
  const removed = new Set(Object.keys(before.nodes).filter((id) => !after.nodes[id]));
  const rebuild = (id: string): NodeInput => {
    const { children, parent: _p, ...rest } = before.nodes[id] as DesignNode & { children?: string[] };
    const node = clone(rest) as NodeInput;
    if (children) {
      const kids = children.filter((c) => removed.has(c)).map(rebuild);
      if (kids.length) node.children = kids;
    }
    return node;
  };
  const roots = [...removed].filter((id) => !removed.has(before.nodes[id].parent));
  roots.sort((a, b) => depthOf(before, a) - depthOf(before, b) || orderKey(before, a) - orderKey(before, b));
  for (const id of roots) out.push({ op: "create", parent: before.nodes[id].parent, node: rebuild(id) });

  // Layers that changed parent go back, in two passes (first to the top of their old page, then
  // into their old parent) so no move can put a layer inside itself.
  const moved = Object.keys(before.nodes).filter((id) => after.nodes[id] && after.nodes[id].parent !== before.nodes[id].parent);
  for (const id of moved) {
    const page = pageOf(before, id)!;
    if (before.nodes[id].parent !== page.id) out.push({ op: "move", id, parent: page.id });
  }
  for (const id of moved) out.push({ op: "move", id, parent: before.nodes[id].parent });

  // Layers that are new go, the top-most ones only.
  for (const id of Object.keys(after.nodes)) {
    if (before.nodes[id]) continue;
    const parent = after.nodes[id].parent;
    if (after.nodes[parent] && !before.nodes[parent]) continue;
    out.push({ op: "delete", id });
  }

  // Properties that changed get their old values.
  for (const id of Object.keys(before.nodes)) {
    const b = before.nodes[id];
    const a = after.nodes[id];
    if (!a || a === b) continue;
    const set: Record<string, unknown> = {};
    for (const key of propsOf(b.type)) {
      const bv = (b as Record<string, unknown>)[key];
      const av = (a as Record<string, unknown>)[key];
      // A field the old node did not have yet (an older file) goes back to its default.
      if (!same(bv, av)) set[key] = clone(bv === undefined ? (defaults(b.type) as Record<string, unknown>)[key] : bv);
    }
    if (Object.keys(set).length) out.push({ op: "update", id, set });
  }

  // Pages that are new go; changed pages get their old name and background.
  for (const p of after.pages) if (!pagesBefore.has(p.id)) out.push({ op: "page.delete", id: p.id });
  for (const p of before.pages) {
    const a = pagesAfter.get(p.id);
    if (!a) continue;
    const set: Record<string, string> = {};
    for (const k of PAGE_KEYS) if (a[k] !== p[k]) set[k] = p[k];
    if (Object.keys(set).length) out.push({ op: "page.update", id: p.id, set });
  }

  // Child orders and the page order.
  for (const p of before.pages) if (!same(p.children, childrenOf(after, p.id))) out.push({ op: "reorder", parent: p.id, children: [...p.children] });
  for (const n of Object.values(before.nodes)) {
    if (n.type !== "frame" && n.type !== "group") continue;
    if (!same(n.children, childrenOf(after, n.id))) out.push({ op: "reorder", parent: n.id, children: [...n.children] });
  }
  const order = (doc: DesignDoc) => doc.pages.map((p) => p.id).filter((id) => pagesBefore.has(id) && pagesAfter.has(id));
  if (!same(order(before), order(after))) before.pages.forEach((p, i) => out.push({ op: "page.move", id: p.id, index: i }));

  // References.
  const refsAfter = new Map(after.references.map((r) => [r.id, r]));
  const refsBefore = new Map(before.references.map((r) => [r.id, r]));
  for (const r of after.references) if (!refsBefore.has(r.id)) out.push({ op: "ref.remove", id: r.id });
  before.references.forEach((r, i) => {
    const a = refsAfter.get(r.id);
    if (!a) {
      const { ...ref } = r;
      out.push({ op: "ref.add", ref, index: i });
    } else if (!same(a, r)) {
      const { id: _id, kind: _kind, ...set } = r;
      out.push({ op: "ref.update", id: r.id, set });
    }
  });
  if (before.name !== after.name) out.push({ op: "doc.update", set: { name: before.name } });

  return out;
}

function orderKey(doc: DesignDoc, id: string): number {
  const parent = doc.nodes[id]?.parent;
  return parent ? (childrenOf(doc, parent)?.indexOf(id) ?? 0) : 0;
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || typeof a !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((v, i) => same(v, (b as unknown[])[i]));
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

// --- Checks ---------------------------------------------------------------------------------------

/**
 * Problems with a document's shape, as sentences (empty when sound): every child's parent lists
 * it once, every listed child exists and points back, no cycles, ids are unique across pages.
 */
export function problems(doc: DesignDoc): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  const visit = (parent: string, list: string[]) => {
    for (const id of list) {
      if (seen.has(id)) out.push(`${id} is listed under ${seen.get(id)} and ${parent}`);
      seen.set(id, parent);
      const node = doc.nodes[id];
      if (!node) {
        out.push(`${parent} lists ${id}, which does not exist`);
        continue;
      }
      if (node.parent !== parent) out.push(`${id} says its parent is ${node.parent} but is listed under ${parent}`);
      if (isParentType(node.type)) visit(id, (node as ParentNode).children);
    }
  };
  const pageIds = new Set<string>();
  for (const p of doc.pages) {
    if (pageIds.has(p.id) || doc.nodes[p.id]) out.push(`page id ${p.id} is used twice`);
    pageIds.add(p.id);
    visit(p.id, p.children);
  }
  for (const id of Object.keys(doc.nodes)) {
    if (!seen.has(id)) out.push(`${id} is not under any page`);
    if (doc.nodes[id].id !== id) out.push(`${id} is stored under the wrong key`);
    if (doc.nodes[id].type === "group" && (doc.nodes[id] as ParentNode).children.length === 0) out.push(`group ${id} is empty`);
  }
  if (!doc.pages.length) out.push("the file has no pages");
  return out;
}
