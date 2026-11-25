// The cases behind `fixtures/ops.json` and `fixtures/style.json`. The fixtures are what both the
// web and the backend check against; `UPDATE_DESIGN_FIXTURES=1 pnpm test design` rewrites them
// from these cases after a deliberate change.

import { emptyDoc } from "../ops";
import type { DesignDoc, Op } from "../types";

export type OpsCase = { name: string; doc: DesignDoc; ops: Op[] };

const doc0 = () => emptyDoc("Case");

/** A page with a frame `f` (auto layout off) holding a rect `r`, and a group `g` of two rects. */
function base(): DesignDoc {
  const d = doc0();
  d.pages[0].children = ["f", "g"];
  d.nodes = {
    f: {
      id: "f",
      type: "frame",
      name: "Home",
      parent: "page-1",
      x: 0,
      y: 0,
      w: 393,
      h: 852,
      rotation: 0,
      flipX: false,
      flipY: false,
      visible: true,
      locked: false,
      opacity: 1,
      sizing: { h: "fixed", v: "fixed" },
      absolute: false,
      effects: [],
      children: ["r"],
      fills: [{ type: "solid", color: "#ffffff", opacity: 1, visible: true }],
      stroke: null,
      radius: 0,
      clip: true,
      layout: { mode: "none", gap: 0, padding: [0, 0, 0, 0], align: "start", justify: "start", wrap: false },
    },
    r: {
      id: "r",
      type: "rect",
      name: "Card",
      parent: "f",
      x: 16,
      y: 16,
      w: 100,
      h: 50,
      rotation: 0,
      flipX: false,
      flipY: false,
      visible: true,
      locked: false,
      opacity: 1,
      sizing: { h: "fixed", v: "fixed" },
      absolute: false,
      effects: [],
      fills: [{ type: "solid", color: "#d9d9d9", opacity: 1, visible: true }],
      stroke: null,
      radius: 0,
    },
    g: { id: "g", type: "group", name: "Group", parent: "page-1", x: 500, y: 100, w: 60, h: 60, rotation: 0, visible: true, locked: false, opacity: 1, sizing: { h: "fixed", v: "fixed" }, absolute: false, children: ["g1", "g2"] },
    g1: {
      id: "g1",
      type: "rect",
      name: "A",
      parent: "g",
      x: 0,
      y: 0,
      w: 20,
      h: 20,
      rotation: 0,
      flipX: false,
      flipY: false,
      visible: true,
      locked: false,
      opacity: 1,
      sizing: { h: "fixed", v: "fixed" },
      absolute: false,
      effects: [],
      fills: [],
      stroke: null,
      radius: 0,
    },
    g2: {
      id: "g2",
      type: "rect",
      name: "B",
      parent: "g",
      x: 40,
      y: 40,
      w: 20,
      h: 20,
      rotation: 0,
      flipX: false,
      flipY: false,
      visible: true,
      locked: false,
      opacity: 1,
      sizing: { h: "fixed", v: "fixed" },
      absolute: false,
      effects: [],
      fills: [],
      stroke: null,
      radius: 0,
    },
  };
  return d;
}

export const OPS_CASES: OpsCase[] = [
  { name: "create a rectangle with defaults", doc: doc0(), ops: [{ op: "create", parent: "page-1", node: { type: "rect", x: 10, y: 20 } }] },
  {
    name: "create a frame with nested children and temporary ids",
    doc: doc0(),
    ops: [
      {
        op: "create",
        parent: "page-1",
        node: {
          id: "$screen",
          type: "frame",
          name: "Sign in",
          w: 393,
          h: 852,
          layout: { mode: "column", gap: 12, padding: 24 },
          children: [
            { id: "$title", type: "text", text: "Welcome back", size: 28, weight: 700, sizing: { h: "fill", v: "hug" } },
            { type: "rect", h: 48, sizing: { h: "fill", v: "fixed" }, radius: 12 },
          ],
        },
      },
      { op: "update", id: "$title", set: { fills: [{ type: "solid", color: "#17151F" }] } },
    ],
  },
  {
    name: "update merges layout, sizing and stroke; replaces fills",
    doc: base(),
    ops: [
      { op: "update", id: "f", set: { layout: { mode: "row", gap: 8 }, sizing: { v: "hug" }, stroke: { width: 2 } } },
      { op: "update", id: "r", set: { fills: [{ type: "linear", angle: 90, stops: [{ at: 0, color: "#000" }, { at: 1, color: "#ffffff80" }] }], stroke: { color: "#ff0000", align: "center" } } },
    ],
  },
  {
    name: "values are normalised",
    doc: base(),
    ops: [{ op: "update", id: "r", set: { rotation: 270, opacity: 1.5, w: -5, fills: [{ type: "solid", color: "#ABC" }, { type: "solid", color: "#112233ff", opacity: 0.5 }], name: "  Card\u0001 name  " } }],
  },
  { name: "text weight rounds to a hundred and names itself", doc: doc0(), ops: [{ op: "create", parent: "page-1", node: { type: "text", text: "  Hello there  ", weight: 450, lineHeight: 24 } }] },
  { name: "delete removes the subtree", doc: base(), ops: [{ op: "delete", id: "f" }] },
  { name: "move into a frame at an index", doc: base(), ops: [{ op: "move", id: "g", parent: "f", index: 0 }] },
  { name: "move into itself is refused", doc: base(), ops: [{ op: "move", id: "f", parent: "f" }] },
  { name: "reorder a page", doc: base(), ops: [{ op: "reorder", parent: "page-1", children: ["g", "f"] }] },
  { name: "reorder with other layers is refused", doc: base(), ops: [{ op: "reorder", parent: "page-1", children: ["g", "r"] }] },
  { name: "a group refits to its children", doc: base(), ops: [{ op: "update", id: "g1", set: { x: -10, y: 5 } }] },
  { name: "a rotated child refits its group by its rotated box", doc: base(), ops: [{ op: "update", id: "g2", set: { rotation: 45 } }] },
  { name: "an emptied group goes away", doc: base(), ops: [{ op: "move", id: "g1", parent: "page-1" }, { op: "delete", id: "g2" }] },
  {
    name: "pages: create, rename, move, delete",
    doc: base(),
    ops: [
      { op: "page.create", page: { id: "$p2", name: "Flows" } },
      { op: "page.update", id: "$p2", set: { background: "#1E1E1E" } },
      { op: "page.move", id: "$p2", index: 0 },
      { op: "create", parent: "$p2", node: { type: "ellipse", w: 40, h: 40 } },
      { op: "page.delete", id: "page-1" },
    ],
  },
  { name: "the last page cannot be deleted", doc: doc0(), ops: [{ op: "page.delete", id: "page-1" }] },
  {
    name: "references",
    doc: base(),
    ops: [
      { op: "ref.add", ref: { id: "$a", kind: "link", url: "https://example.com/pricing", title: "Pricing page", note: "Calm, lots of white" } },
      { op: "ref.add", ref: { kind: "design", itemId: "item-1234", title: "Old app" }, index: 0 },
      { op: "ref.update", id: "$a", set: { note: "Only the header" } },
    ],
  },
  { name: "an image reference needs an asset", doc: base(), ops: [{ op: "ref.add", ref: { kind: "image", title: "Mood" } }] },
  { name: "unknown properties are refused", doc: base(), ops: [{ op: "update", id: "r", set: { colour: "#fff" } }] },
  { name: "a line has no fills", doc: doc0(), ops: [{ op: "create", parent: "page-1", node: { type: "line", fills: [] } }] },
  { name: "the id cannot be set", doc: base(), ops: [{ op: "update", id: "r", set: { id: "x" } }] },
  { name: "groups do not rotate", doc: base(), ops: [{ op: "update", id: "g", set: { rotation: 10 } }] },
  { name: "a layer flips", doc: base(), ops: [{ op: "update", id: "r", set: { flipX: true, flipY: false } }, { op: "create", parent: "f", node: { type: "text", text: "Mirror", flipY: true } }] },
  { name: "groups do not flip", doc: base(), ops: [{ op: "update", id: "g", set: { flipX: true } }] },
  { name: "path data is checked", doc: doc0(), ops: [{ op: "create", parent: "page-1", node: { type: "vector", paths: [{ d: "M0 0 L10 10 <script>" }] } }] },
  {
    name: "a vector with an icon",
    doc: doc0(),
    ops: [{ op: "create", parent: "page-1", node: { type: "vector", name: "Check", color: "#16A34A", paths: [{ d: "M20 6 9 17l-5-5", fill: "none", stroke: "current", strokeWidth: 2, cap: "round", join: "round" }] } }],
  },
  { name: "a batch is all or nothing", doc: base(), ops: [{ op: "update", id: "r", set: { x: 99 } }, { op: "delete", id: "nope" }] },
  { name: "a taken id is refused", doc: base(), ops: [{ op: "create", parent: "page-1", node: { id: "r", type: "rect" } }] },
  { name: "the file is renamed", doc: base(), ops: [{ op: "doc.update", set: { name: "Checkout" } }] },
  { name: "a rectangle cannot hold layers", doc: base(), ops: [{ op: "create", parent: "r", node: { type: "rect" } }] },
  {
    name: "effects and corner radii",
    doc: base(),
    ops: [{ op: "update", id: "r", set: { radius: [8, 8, 0, 0], effects: [{ type: "drop-shadow" }, { type: "background-blur", blur: 20 }] } }],
  },
];

/** A document with one of everything, for the style cases. */
export function styleDoc(): DesignDoc {
  const d = base();
  d.pages[0].children.push("ui");
  const asset = "a".repeat(64) + ".png";
  const add = (id: string, parent: string, node: Record<string, unknown>) => {
    d.nodes[id] = { ...node, id, parent } as never;
  };
  const common = { x: 0, y: 0, w: 100, h: 40, rotation: 0, flipX: false, flipY: false, visible: true, locked: false, opacity: 1, sizing: { h: "fixed", v: "fixed" }, absolute: false, effects: [] };
  add("ui", "page-1", {
    ...common,
    type: "frame",
    name: "Settings",
    x: 900,
    w: 393,
    h: 852,
    children: ["row", "title", "body", "badge", "avatar", "hero", "divider", "icon", "pill", "hidden"],
    fills: [
      { type: "solid", color: "#f7f7f9", opacity: 1, visible: true },
      { type: "image", asset, fit: "tile", visible: true },
    ],
    stroke: { color: "#17151f17", width: 1, align: "inside", dashed: false },
    radius: 24,
    clip: true,
    layout: { mode: "column", gap: 16, padding: [24, 20, 32, 20], align: "stretch", justify: "start", wrap: false },
    effects: [{ type: "drop-shadow", x: 0, y: 8, blur: 24, spread: -4, color: "#00000026", visible: true }],
  });
  add("row", "ui", {
    ...common,
    type: "frame",
    name: "Row",
    sizing: { h: "fill", v: "hug" },
    children: ["label", "toggle"],
    fills: [],
    stroke: null,
    radius: [12, 12, 12, 12],
    clip: false,
    layout: { mode: "row", gap: 0, padding: [12, 16, 12, 16], align: "center", justify: "space-between", wrap: false },
  });
  add("label", "row", {
    ...common,
    type: "text",
    name: "Label",
    sizing: { h: "fill", v: "hug" },
    text: "Notifications",
    // Two colours: the top one (last) shows.
    fills: [
      { type: "solid", color: "#8a8796", opacity: 1, visible: true },
      { type: "solid", color: "#17151f", opacity: 1, visible: true },
    ],
    font: "SF Pro",
    size: 15,
    weight: 600,
    italic: false,
    lineHeight: 20,
    letterSpacing: -0.2,
    align: "left",
    valign: "top",
    decoration: "none",
    case: "none",
  });
  add("toggle", "row", { ...common, type: "rect", name: "Toggle", w: 51, h: 31, fills: [{ type: "solid", color: "#34c759", opacity: 1, visible: true }], stroke: null, radius: 15.5 });
  add("title", "ui", {
    ...common,
    type: "text",
    name: "Title",
    sizing: { h: "hug", v: "hug" },
    text: "Settings",
    fills: [{ type: "solid", color: "#17151f", opacity: 0.9, visible: true }],
    font: "New York",
    size: 34,
    weight: 700,
    italic: true,
    lineHeight: 0,
    letterSpacing: 0,
    align: "center",
    valign: "middle",
    decoration: "underline",
    case: "upper",
    effects: [{ type: "drop-shadow", x: 0, y: 1, blur: 2, spread: 0, color: "#00000033", visible: true }],
  });
  add("body", "ui", {
    ...common,
    type: "text",
    name: "Body",
    w: 300,
    sizing: { h: "fixed", v: "hug" },
    text: "Choose what we tell you about.\nYou can change it later.",
    fills: [],
    font: "Nope",
    size: 13,
    weight: 400,
    italic: false,
    lineHeight: 18,
    letterSpacing: 0,
    align: "justify",
    valign: "bottom",
    decoration: "strike",
    case: "title",
  });
  add("badge", "ui", {
    ...common,
    type: "ellipse",
    name: "Badge",
    absolute: true,
    x: 360,
    y: 12,
    w: 20,
    h: 20,
    opacity: 0.5,
    rotation: -30,
    flipY: true,
    fills: [{ type: "radial", stops: [{ at: 0, color: "#ff3b30" }, { at: 1, color: "#ff3b3000" }], opacity: 0.8, visible: true }],
    stroke: { color: "#ffffff", width: 2, align: "center", dashed: true },
  });
  add("avatar", "ui", { ...common, flipX: true, type: "image", name: "Avatar", w: 64, h: 64, asset, fit: "contain", stroke: { color: "#ffffff", width: 3, align: "outside", dashed: false }, radius: 32 });
  add("hero", "ui", {
    ...common,
    type: "rect",
    name: "Hero",
    sizing: { h: "fill", v: "fixed" },
    h: 160,
    fills: [
      { type: "linear", angle: 135, stops: [{ at: 0, color: "#5b4bff" }, { at: 0.5, color: "#4da7e2" }, { at: 1, color: "#feeb30" }], opacity: 1, visible: true },
      { type: "solid", color: "#000000", opacity: 0.2, visible: true },
      { type: "solid", color: "#ff0000", opacity: 1, visible: false },
    ],
    stroke: null,
    radius: [16, 16, 0, 0],
    effects: [
      { type: "inner-shadow", x: 0, y: -1, blur: 0, spread: 0, color: "#ffffff40", visible: true },
      { type: "layer-blur", blur: 2, visible: true },
      { type: "background-blur", blur: 30, visible: true },
      { type: "drop-shadow", x: 9, y: 9, blur: 9, spread: 9, color: "#000000", visible: false },
    ],
  });
  add("divider", "ui", { ...common, type: "line", name: "Divider", h: 0, w: 353, stroke: { color: "#17151f", width: 1.5, align: "center", dashed: true }, arrowStart: "arrow", arrowEnd: "arrow", effects: [{ type: "drop-shadow", x: 0, y: 2, blur: 4, spread: 0, color: "#0000001a", visible: true }] });
  add("icon", "ui", {
    ...common,
    type: "vector",
    name: "Chevron",
    w: 20,
    h: 20,
    viewBox: [0, 0, 24, 24],
    color: "#6c6979",
    paths: [
      { d: "M9 18l6-6-6-6", fill: "none", stroke: "current", strokeWidth: 2, cap: "round", join: "round", fillRule: "nonzero" },
      { d: "M0 0h24v24H0z", fill: "#ff000033", stroke: "none", strokeWidth: 0, cap: "butt", join: "miter", fillRule: "evenodd" },
    ],
  });
  add("pill", "ui", {
    ...common,
    type: "frame",
    name: "Pill",
    sizing: { h: "hug", v: "hug" },
    children: [],
    fills: [{ type: "solid", color: "#5b4bff", opacity: 1, visible: true }],
    stroke: null,
    radius: 999,
    clip: false,
    layout: { mode: "row", gap: 6, padding: [6, 12, 6, 12], align: "center", justify: "center", wrap: true },
  });
  add("hidden", "ui", { ...common, type: "rect", name: "Hidden", visible: false, fills: [], stroke: { color: "#000000", width: 0, align: "inside", dashed: false }, radius: 0 });
  return d;
}

/** The asset address the style cases use. */
export const caseAssetUrl = (asset: string) => `assets/${asset}`;
