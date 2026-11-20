// Agents at work in a design file, as the user sees them: a colour per agent, where each agent's
// cursor goes when it changes layers, how it glides there, the order new layers appear in when an
// agent adds many at once, and which screens an agent is working on now. Pure.

import type { DesignDoc } from "../../shared/design/types";
import type { Box, Point } from "./geom";

/**
 * Rich colours that read on the light canvas, none of them the selection's purple
 * and none pink. An agent keeps its colour for good (picked from its id).
 */
export const AGENT_COLORS = ["#2f80ed", "#0f9f8f", "#ea6a1f", "#2f9e44", "#d19a00", "#e5484d", "#0891b2", "#b2552f"] as const;

export function agentColor(id: string): string {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return AGENT_COLORS[h % AGENT_COLORS.length];
}

/** First name only (an agent named "Mira Chen" shows as Mira). */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Where an agent's cursor goes for the layers it just touched: just inside the top-left of a new
 * section, or the middle of a small layer.
 */
export function cursorTarget(boxes: readonly Box[]): Point | null {
  const list = boxes.filter((b) => Number.isFinite(b.x) && Number.isFinite(b.y));
  if (!list.length) return null;
  const x0 = Math.min(...list.map((b) => b.x));
  const y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w));
  const y1 = Math.max(...list.map((b) => b.y + b.h));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 120 && h <= 120) return { x: x0 + w / 2, y: y0 + h / 2 };
  return { x: x0 + Math.min(28, w * 0.15), y: y0 + Math.min(24, h * 0.15) };
}

/** Ease in and out (cubic). */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** How long a glide over `distance` screen pixels takes (350 to 700 ms). */
export const glideMs = (distance: number) => Math.round(Math.min(700, Math.max(350, 300 + distance * 0.6)));

/**
 * A point along a glide from `a` to `b` at time `t` (0..1): eased, on a gentle curve to one side.
 * With reduced motion the cursor is simply at `b`.
 */
export function glidePoint(a: Point, b: Point, t: number, reduced: boolean): Point {
  if (reduced || t >= 1) return b;
  const k = easeInOut(Math.max(0, t));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // A bow of 12% of the distance, perpendicular to the path.
  const bow = Math.sin(Math.PI * k) * 0.12;
  return { x: a.x + dx * k - dy * bow, y: a.y + dy * k + dx * bow };
}

/** A small idle drift (in screen pixels) while an agent works and its cursor rests. */
export function drift(ms: number, seed: number, reduced: boolean): Point {
  if (reduced) return { x: 0, y: 0 };
  const t = ms / 1000;
  return { x: Math.sin(t * 1.3 + seed) * 3 + Math.sin(t * 0.7 + seed * 2) * 2, y: Math.cos(t * 1.1 + seed) * 2.5 };
}

export const CURSOR_FADE_MS = 6000;
export const WORK_MS = 4000;

/** How visible a cursor is `sinceMs` after its agent's last event (fades out over the last second). */
export function cursorOpacity(sinceMs: number): number {
  if (sinceMs <= CURSOR_FADE_MS - 1000) return 1;
  if (sinceMs >= CURSOR_FADE_MS) return 0;
  return (CURSOR_FADE_MS - sinceMs) / 1000;
}

export type RevealStep = { id: string; at: number };

/**
 * The order new layers appear in when an agent adds many at once: the new sections first (in the
 * file's order), then everything inside them, a level at a time. Delays are spread evenly and the
 * whole reveal takes at most `capMs`. Fewer than `min` new layers show at once (no reveal).
 */
export function revealPlan(doc: DesignDoc, created: readonly string[], opts: { stepMs?: number; capMs?: number; min?: number } = {}): RevealStep[] {
  const stepMs = opts.stepMs ?? 90;
  const capMs = opts.capMs ?? 2200;
  const min = opts.min ?? 3;
  const set = new Set(created.filter((id) => doc.nodes[id]));
  if (set.size < min) return [];
  // The file's order: a walk of every page, back to front, parents before children.
  const order = new Map<string, number>();
  let n = 0;
  const walk = (id: string) => {
    order.set(id, n++);
    const node = doc.nodes[id];
    if (node && (node.type === "frame" || node.type === "group")) node.children.forEach(walk);
  };
  doc.pages.forEach((p) => p.children.forEach(walk));
  // Depth among the new layers: a new layer whose parent is not new is a section (depth 0).
  const depth = (id: string) => {
    let d = 0;
    for (let at = doc.nodes[id]?.parent; at && set.has(at); at = doc.nodes[at].parent) d++;
    return d;
  };
  const ids = [...set].sort((a, b) => depth(a) - depth(b) || (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const step = ids.length > 1 ? Math.min(stepMs, capMs / (ids.length - 1)) : 0;
  return ids.map((id, i) => ({ id, at: Math.round(i * step) }));
}

/** The top-level layer a layer is in (itself when it is top-level). */
export function screenOf(doc: DesignDoc, id: string): string | null {
  let at: string | undefined = id;
  let top: string | null = null;
  for (let guard = 0; at && doc.nodes[at] && guard < 10000; guard++) {
    top = at;
    at = doc.nodes[at].parent;
  }
  return top;
}

export type WorkMark = { agentId: string; at: number };

/**
 * The screens agents are working on now: each top-level frame an agent touched in the last
 * `WORK_MS`, or one its presence line names; latest agent wins per frame.
 */
export function workingFrames(doc: DesignDoc, marks: Record<string, WorkMark>, presence: Record<string, { text: string; at: number }>, now: number): Map<string, string> {
  const out = new Map<string, string>();
  const at = new Map<string, number>();
  for (const [frame, m] of Object.entries(marks)) {
    if (doc.nodes[frame]?.type !== "frame" || now - m.at > WORK_MS) continue;
    out.set(frame, m.agentId);
    at.set(frame, m.at);
  }
  for (const [agentId, p] of Object.entries(presence)) {
    if (!p.text) continue;
    const said = p.text.toLowerCase();
    for (const page of doc.pages)
      for (const id of page.children) {
        const n = doc.nodes[id];
        if (n?.type !== "frame" || n.name.length < 3 || !said.includes(n.name.toLowerCase())) continue;
        if ((at.get(id) ?? -Infinity) <= p.at) {
          out.set(id, agentId);
          at.set(id, p.at);
        }
      }
  }
  return out;
}
