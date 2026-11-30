// What the page accepts of a guide. The backend cleans it (companion/guide.py) and this checks it
// again, so a guide that comes from anywhere else is still only data of known kinds with clamped
// numbers. Nothing here, or anywhere in this folder, runs model-written HTML or script.

export const KINDS = ["pointer", "arrow", "box", "circle", "ring", "underline", "label", "badge"] as const;
export type Kind = (typeof KINDS)[number];

export type Rect = { x: number; y: number; w: number; h: number };
export type Pt = { x: number; y: number };

/** `{el}` is an id from the screen text; `{x, y}` is 0 to 1000, x first, on the last picture. */
export type Target = { el: string } | { x: number; y: number };
export type Shape = { kind: Kind; at: Target; to?: Target; text?: string; n?: number };
export type Step = { say: string; shapes: Shape[] };
/** What an element is (from the brain's last look): the app finds it again by this. */
export type TargetInfo = { role: string; label: string; frame: [number, number, number, number] | null };

export type Guide = {
  steps: Step[];
  mode: "show" | "walk";
  frame?: Rect;
  /** A walkthrough step (one step, waited on by the brain): its id, for the report. */
  stepId?: string;
  /** The page has Polly say the step's line itself. */
  narrate?: boolean;
  targets?: Record<string, TargetInfo>;
};

export const MAX_STEPS = 8;
export const MAX_SHAPES = 6;
export const MAX_TEXT = 40;
export const MAX_SAY = 300;
export const SCALE = 1000;

const EL = /^[em][1-9]\d{0,2}$/;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseRect(v: unknown): Rect | null {
  if (Array.isArray(v) && v.length === 4 && v.every(num)) return v[2] > 0 && v[3] > 0 ? { x: v[0], y: v[1], w: v[2], h: v[3] } : null;
  if (obj(v) && num(v.x) && num(v.y) && num(v.w) && num(v.h)) return v.w > 0 && v.h > 0 ? { x: v.x, y: v.y, w: v.w, h: v.h } : null;
  return null;
}

export function parseTarget(v: unknown): Target | null {
  if (!obj(v)) return null;
  if (v.el !== undefined) return typeof v.el === "string" && EL.test(v.el) ? { el: v.el } : null;
  return num(v.x) && num(v.y) ? { x: clamp(v.x, 0, SCALE), y: clamp(v.y, 0, SCALE) } : null;
}

const flat = (v: unknown, limit: number) => (typeof v === "string" ? v.split(/\s+/).filter(Boolean).join(" ").slice(0, limit) : "");

export function parseShape(v: unknown): Shape | null {
  if (!obj(v) || !KINDS.includes(v.kind as Kind)) return null;
  const kind = v.kind as Kind;
  const at = parseTarget(v.at);
  if (!at) return null;
  const shape: Shape = { kind, at };
  const to = v.to === undefined ? null : parseTarget(v.to);
  if (kind === "arrow" && !to) return null;
  if (to && (kind === "arrow" || kind === "box" || kind === "underline")) shape.to = to;
  const text = flat(v.text, MAX_TEXT);
  if (kind === "label" && !text) return null;
  if (text) shape.text = text;
  if (kind === "badge") {
    if (!num(v.n)) return null;
    shape.n = clamp(Math.round(v.n), 1, 99);
  }
  return shape;
}

/** The guide, or null when nothing in it can be drawn. */
export function parseGuide(v: unknown): Guide | null {
  if (!obj(v) || !Array.isArray(v.steps)) return null;
  const steps: Step[] = [];
  for (const item of v.steps.slice(0, MAX_STEPS)) {
    if (!obj(item)) continue;
    const shapes = (Array.isArray(item.shapes) ? item.shapes : []).slice(0, MAX_SHAPES).map(parseShape).filter((s): s is Shape => s !== null);
    const say = flat(item.say, MAX_SAY);
    if (shapes.length || say) steps.push({ say, shapes });
  }
  if (!steps.some((s) => s.shapes.length)) return null;
  const guide: Guide = { steps, mode: v.mode === "walk" ? "walk" : "show" };
  const frame = parseRect(v.frame);
  if (frame) guide.frame = frame;
  if (typeof v.stepId === "string" && /^gs_[0-9a-f]{1,16}$/.test(v.stepId)) guide.stepId = v.stepId;
  if (v.narrate === true) guide.narrate = true;
  if (obj(v.targets)) {
    const targets: Record<string, TargetInfo> = {};
    for (const [id, t] of Object.entries(v.targets).slice(0, 64)) {
      if (!EL.test(id) || !obj(t)) continue;
      const f = Array.isArray(t.frame) && t.frame.length === 4 && t.frame.every(num) ? (t.frame as [number, number, number, number]) : null;
      targets[id] = { role: flat(t.role, 60), label: flat(t.label, 120), frame: f };
    }
    guide.targets = targets;
  }
  return guide;
}

/** What the app is told to follow: each element id with what it is. */
export function watchTargets(guide: Guide): { id: string; role?: string; label?: string; frame?: number[] }[] {
  return elementIds(guide).map((id) => {
    const t = guide.targets?.[id];
    return t ? { id, role: t.role, label: t.label, ...(t.frame ? { frame: t.frame } : {}) } : { id };
  });
}

export function usesImage(guide: Guide): boolean {
  return guide.steps.some((s) => s.shapes.some((sh) => [sh.at, sh.to].some((t) => t && "x" in t)));
}

export function elementIds(guide: Guide): string[] {
  const ids = new Set<string>();
  for (const s of guide.steps) for (const sh of s.shapes) for (const t of [sh.at, sh.to]) if (t && "el" in t) ids.add(t.el);
  return [...ids];
}
