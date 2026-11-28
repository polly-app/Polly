// The user's ink: while Control + Fn is held the pointer draws on the screen, so "this" and "here"
// can be shown, not described. The app tracks the pointer (InkTrail.swift) and sends
// `companion.ink`: `start`, `points` ({x, y, s}: page coordinates and the stroke's number), `end`
// ({marked}) and `clear`. The marks stay while the keys are held, then fade. The app draws the same
// marks into the turn's picture, since Polly's own windows are never in a capture.

import type { BridgeMessage } from "../../shared/bridge";

export type Pt = { x: number; y: number };
export type InkPhase = "off" | "live" | "fading";
export type InkView = { phase: InkPhase; strokes: Pt[][]; length: number };

/** How long the marks stay after the keys are let go, then how long they take to fade. */
export const HOLD_MS = 1400;
export const FADE_MS = 900;
/** Less than this many pixels of movement is a still hand: nothing is drawn. */
export const MIN_PX = 10;

const EMPTY: InkView = { phase: "off", strokes: [], length: 0 };

export function strokeLength(strokes: readonly (readonly Pt[])[]): number {
  let n = 0;
  for (const s of strokes) for (let i = 1; i < s.length; i++) n += Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
  return n;
}

/** Pure: the next view after one message (null: not an ink message). */
export function reduceInk(view: InkView, msg: BridgeMessage): InkView | null {
  if (msg.type === "companion.stopAll") return view.phase === "off" ? view : EMPTY;
  if (msg.type !== "companion.ink") return null;
  switch (msg.action) {
    case "start":
      return { phase: "live", strokes: [], length: 0 };
    case "points": {
      if (view.phase !== "live" || !Array.isArray(msg.points)) return view;
      const strokes = view.strokes.map((s) => s.slice());
      for (const raw of msg.points as unknown[]) {
        const p = raw as { x?: unknown; y?: unknown; s?: unknown };
        if (typeof p.x !== "number" || typeof p.y !== "number" || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        const at = typeof p.s === "number" && p.s >= 0 ? Math.min(Math.floor(p.s), 200) : Math.max(0, strokes.length - 1);
        while (strokes.length <= at) strokes.push([]);
        strokes[at].push({ x: p.x, y: p.y });
      }
      return { ...view, strokes, length: strokeLength(strokes) };
    }
    case "end":
      return msg.marked === true && view.length >= MIN_PX ? { ...view, phase: "fading" } : EMPTY;
    case "clear":
      return EMPTY;
    default:
      return view;
  }
}

/** A smooth path through the points: quadratic curves through their midpoints. */
export function smoothPath(pts: readonly Pt[]): string {
  if (pts.length === 0) return "";
  const f = (n: number) => n.toFixed(1);
  if (pts.length < 3) return `M${f(pts[0].x)},${f(pts[0].y)}` + pts.slice(1).map((p) => ` L${f(p.x)},${f(p.y)}`).join("");
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q${f(pts[i].x)},${f(pts[i].y)} ${f(mx)},${f(my)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${f(last.x)},${f(last.y)}`;
}

export type InkStore = ReturnType<typeof createInkStore>;

export function createInkStore(timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout }) {
  let view: InkView = EMPTY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const emit = (next: InkView) => {
    view = next;
    listeners.forEach((l) => l());
  };
  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle(msg: BridgeMessage) {
      const next = reduceInk(view, msg);
      if (!next || next === view) return;
      if (timer && next.phase !== "fading") {
        timers.clear(timer);
        timer = null;
      }
      emit(next);
      if (next.phase === "fading" && !timer) {
        timer = timers.set(() => {
          timer = null;
          if (view.phase === "fading") emit(EMPTY);
        }, HOLD_MS + FADE_MS);
      }
    },
    dispose() {
      if (timer) timers.clear(timer);
      timer = null;
      view = EMPTY;
    },
  };
}
