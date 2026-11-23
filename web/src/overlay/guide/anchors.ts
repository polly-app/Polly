// Anchor maths: where a shape's targets are on the page right now.
//
// The app sends `companion.anchors` about ten times a second while a guide shows: the current frame
// of each element id the guide uses, the focused window's frame, the front app, and the page's
// origin. All frames are global points, top-left origin; the page subtracts `origin`.
//  - An element target (`{el}`) is tied to the accessibility tree: it follows the element when the
//    window moves, and is gone (fades, with a note) when the element is.
//  - A position target (`{x, y}`) is tied to the picture of the last look or locate, mapped through
//    that picture's frame. A picture does not follow a window, so when the window moves the shape
//    is gone (fades, with a note) instead of pointing at the wrong place.

import { parseRect, SCALE, type Pt, type Rect, type Shape, type Step, type Target } from "./guards";

export type Anchors = {
  origin: Pt;
  frames: Record<string, Rect | null>;
  window: Rect | null;
  app: string;
};

export function parseAnchors(msg: Record<string, unknown>): Anchors | null {
  const o = msg.origin;
  if (!Array.isArray(o) || o.length !== 2 || !o.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const frames: Record<string, Rect | null> = {};
  if (typeof msg.frames === "object" && msg.frames !== null) {
    for (const [id, f] of Object.entries(msg.frames)) frames[id] = parseRect(f);
  }
  return { origin: { x: o[0], y: o[1] }, frames, window: parseRect(msg.window), app: typeof msg.app === "string" ? msg.app : "" };
}

export type Resolved =
  | { gone: false; tie: "ax" | "image"; at: Pt; to?: Pt; rect?: Rect }
  | { gone: true; tie: "ax" | "image"; reason: "lost" | "moved" };

export const WINDOW_TOLERANCE = 2;
/** Radius of the click area around a position target (`locate` gives a point, not a box). */
export const POINT_RADIUS = 28;

const sub = (p: Pt, o: Pt): Pt => ({ x: p.x - o.x, y: p.y - o.y });
export const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export function windowMoved(start: Rect | null, now: Rect | null, tol = WINDOW_TOLERANCE): boolean {
  if (!start || !now) return false;
  return [Math.abs(start.x - now.x), Math.abs(start.y - now.y), Math.abs(start.w - now.w), Math.abs(start.h - now.h)].some((d) => d > tol);
}

function point(t: Target, a: Anchors, frame: Rect | undefined): { p: Pt; rect?: Rect } | "lost" {
  if ("el" in t) {
    const f = a.frames[t.el];
    return f ? { p: sub(center(f), a.origin), rect: { ...f, ...sub(f, a.origin) } } : "lost";
  }
  if (!frame) return "lost";
  return { p: sub({ x: frame.x + (t.x / SCALE) * frame.w, y: frame.y + (t.y / SCALE) * frame.h }, a.origin) };
}

/** `startWindow` is the window's frame when the guide began; a position target is gone once it moves. */
export function resolveShape(shape: Shape, a: Anchors, frame: Rect | undefined, startWindow: Rect | null): Resolved {
  const tie = "el" in shape.at ? "ax" : "image";
  if (tie === "image" && windowMoved(startWindow, a.window)) return { gone: true, tie, reason: "moved" };
  const at = point(shape.at, a, frame);
  const to = shape.to ? point(shape.to, a, frame) : undefined;
  if (at === "lost" || to === "lost") return { gone: true, tie, reason: "lost" };
  return { gone: false, tie, at: at.p, to: to?.p, rect: at.rect };
}

/** Where a click proves the user did the step: inside the element, or near a located point. */
export function targetArea(r: Resolved): Rect | null {
  if (r.gone) return null;
  if (r.rect) return r.rect;
  return { x: r.at.x - POINT_RADIUS, y: r.at.y - POINT_RADIUS, w: POINT_RADIUS * 2, h: POINT_RADIUS * 2 };
}

export function inside(p: Pt, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** The shape the user is asked to act on in a step: the first that is not a label or a badge. */
export function stepTarget(step: Step): Shape | null {
  return step.shapes.find((s) => s.kind !== "label" && s.kind !== "badge") ?? null;
}
