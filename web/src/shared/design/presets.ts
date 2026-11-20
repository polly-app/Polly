// Ready-made values of the design document: device sizes for new frames, the fonts a design may
// use, and the defaults a new node of each type starts with. Pure. The backend reads the same
// values from `fixtures/presets.json` (a test keeps that file equal to these).

import type { NodeType, NodeWithout } from "./types";

export type Device = { id: string; name: string; group: "Phone" | "Tablet" | "Desktop"; w: number; h: number };

export const DEVICES: readonly Device[] = [
  { id: "iphone-16", name: "iPhone 16", group: "Phone", w: 393, h: 852 },
  { id: "iphone-16-pro-max", name: "iPhone 16 Pro Max", group: "Phone", w: 440, h: 956 },
  { id: "android", name: "Android", group: "Phone", w: 412, h: 917 },
  { id: "ipad", name: "iPad", group: "Tablet", w: 820, h: 1180 },
  { id: "desktop", name: "Desktop", group: "Desktop", w: 1440, h: 1024 },
  { id: "laptop", name: "Laptop", group: "Desktop", w: 1280, h: 832 },
  { id: "wide", name: "Wide", group: "Desktop", w: 1920, h: 1080 },
];

export const deviceById = (id: string): Device | undefined => DEVICES.find((d) => d.id === id);

/**
 * Mac system families only: the editor (WebKit) and the backend's headless Chrome on the same Mac
 * draw the same type, and nothing is downloaded. `css` is the font-family value.
 */
export type Font = { name: string; css: string; kind: "sans" | "serif" | "mono" | "display" };

export const FONTS: readonly Font[] = [
  { name: "SF Pro", css: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif`, kind: "sans" },
  { name: "SF Pro Rounded", css: `ui-rounded, "SF Pro Rounded", -apple-system, sans-serif`, kind: "sans" },
  { name: "New York", css: `ui-serif, "New York", Georgia, serif`, kind: "serif" },
  { name: "SF Mono", css: `ui-monospace, "SF Mono", Menlo, monospace`, kind: "mono" },
  { name: "Helvetica Neue", css: `"Helvetica Neue", Helvetica, Arial, sans-serif`, kind: "sans" },
  { name: "Avenir Next", css: `"Avenir Next", Avenir, sans-serif`, kind: "sans" },
  { name: "Futura", css: `Futura, "Avenir Next", sans-serif`, kind: "display" },
  { name: "Gill Sans", css: `"Gill Sans", "Gill Sans MT", sans-serif`, kind: "sans" },
  { name: "Optima", css: `Optima, "Avenir Next", sans-serif`, kind: "sans" },
  { name: "Georgia", css: `Georgia, serif`, kind: "serif" },
  { name: "Palatino", css: `Palatino, "Palatino Linotype", serif`, kind: "serif" },
  { name: "Times New Roman", css: `"Times New Roman", Times, serif`, kind: "serif" },
  { name: "Baskerville", css: `Baskerville, Georgia, serif`, kind: "serif" },
  { name: "Didot", css: `Didot, "Bodoni 72", serif`, kind: "display" },
  { name: "Charter", css: `Charter, Georgia, serif`, kind: "serif" },
  { name: "American Typewriter", css: `"American Typewriter", Courier, monospace`, kind: "display" },
  { name: "Menlo", css: `Menlo, monospace`, kind: "mono" },
];

export const DEFAULT_FONT = "SF Pro";
export const fontCss = (name: string): string => (FONTS.find((f) => f.name === name) ?? FONTS[0]).css;

/** The name a new node gets when it is given none. */
export const TYPE_NAME: Record<NodeType, string> = {
  frame: "Frame",
  group: "Group",
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  text: "Text",
  image: "Image",
  vector: "Vector",
};

const BASE = {
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  flipX: false,
  flipY: false,
  visible: true,
  locked: false,
  opacity: 1,
  sizing: { h: "fixed", v: "fixed" },
  absolute: false,
  effects: [],
} as const;

const GREY = "#d9d9d9";

/** Every field a node of `type` starts with, except id, name and parent. Fresh objects each call. */
export function defaults(type: NodeType): NodeWithout<"id" | "name" | "parent"> {
  const base = { ...BASE, sizing: { ...BASE.sizing }, effects: [] };
  switch (type) {
    case "frame":
      return {
        ...base,
        type,
        children: [],
        fills: [{ type: "solid", color: "#ffffff", opacity: 1, visible: true }],
        stroke: null,
        radius: 0,
        clip: true,
        layout: { mode: "none", gap: 0, padding: [0, 0, 0, 0], align: "start", justify: "start", wrap: false },
      };
    case "group": {
      const { effects: _effects, flipX: _flipX, flipY: _flipY, ...rest } = base;
      return { ...rest, type, children: [] };
    }
    case "rect":
      return { ...base, type, fills: [{ type: "solid", color: GREY, opacity: 1, visible: true }], stroke: null, radius: 0 };
    case "ellipse":
      return { ...base, type, fills: [{ type: "solid", color: GREY, opacity: 1, visible: true }], stroke: null };
    case "line":
      return { ...base, h: 0, type, stroke: { color: "#000000", width: 1, align: "center", dashed: false }, arrowStart: "none", arrowEnd: "none" };
    case "text":
      return {
        ...base,
        w: 0,
        h: 0,
        sizing: { h: "hug", v: "hug" },
        type,
        text: "",
        fills: [{ type: "solid", color: "#000000", opacity: 1, visible: true }],
        font: DEFAULT_FONT,
        size: 16,
        weight: 400,
        italic: false,
        lineHeight: 0,
        letterSpacing: 0,
        align: "left",
        valign: "top",
        decoration: "none",
        case: "none",
      };
    case "image":
      return { ...base, type, asset: "", fit: "cover", stroke: null, radius: 0 };
    case "vector":
      return { ...base, w: 24, h: 24, type, viewBox: [0, 0, 24, 24], paths: [], color: "#000000" };
  }
}

/** The values `presets.json` holds, for the backend. */
export function presetsJson() {
  const types: NodeType[] = ["frame", "group", "rect", "ellipse", "line", "text", "image", "vector"];
  return {
    devices: DEVICES,
    fonts: FONTS,
    defaultFont: DEFAULT_FONT,
    typeNames: TYPE_NAME,
    defaults: Object.fromEntries(types.map((t) => [t, defaults(t)])),
  };
}
