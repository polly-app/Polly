// Where each label of a lesson goes: a chip beside its point, joined to it by a leader line, so
// that no two chips overlap, no chip covers another label's point, and chips stay on the stage.
// Pure: points and sizes in, boxes out, so it is tested without a page. It runs every frame while
// the view moves; a label keeps last frame's spot while that spot is still clear, so chips do not
// jump about as the model turns.

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

export type LabelIn = {
  key: string;
  /** The labelled point on the stage, in pixels; null when it is behind the camera. */
  at: Point | null;
  w: number;
  h: number;
  /** Higher goes first and gets the best spot (the step being shown). */
  priority: number;
};

export type LabelOut = { key: string; box: Box; at: Point; slot: number };

/** Directions to try, in order of preference: up-right first, as a hand-drawn callout would. */
const ANGLES = [-40, -140, 0, 180, 40, 140, -90, 90, -65, -115, 65, 115];
const DISTANCES = [30, 52, 80, 116, 160];
export const SLOTS = ANGLES.length * DISTANCES.length;
const MARGIN = 6;
const GAP = 4;

/** The box for slot `slot` around `at`: its nearest edge sits `d` pixels out along the angle. */
export function slotBox(at: Point, w: number, h: number, slot: number): Box {
  const angle = (ANGLES[slot % ANGLES.length] * Math.PI) / 180;
  const d = DISTANCES[Math.floor(slot / ANGLES.length)];
  const cx = at.x + Math.cos(angle) * (d + w / 2);
  const cy = at.y + Math.sin(angle) * (d + h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

export function overlap(a: Box, b: Box, gap = 0): number {
  const x = Math.min(a.x + a.w + gap, b.x + b.w + gap) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.h + gap, b.y + b.h + gap) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? x * y : 0;
}

const pointIn = (p: Point, b: Box, pad = 6) => p.x > b.x - pad && p.x < b.x + b.w + pad && p.y > b.y - pad && p.y < b.y + b.h + pad;

/** How far a box sticks out of the stage (0 inside). */
function outside(b: Box, stage: { w: number; h: number }): number {
  return Math.max(0, MARGIN - b.x) + Math.max(0, b.x + b.w - (stage.w - MARGIN)) + Math.max(0, MARGIN - b.y) + Math.max(0, b.y + b.h - (stage.h - MARGIN));
}

/** Places the labels. `previous` holds each label's slot from the last frame. */
export function layoutLabels(labels: LabelIn[], stage: { w: number; h: number }, previous: Map<string, number> = new Map(), avoid: Box[] = []): LabelOut[] {
  const live = labels.filter((l): l is LabelIn & { at: Point } => l.at !== null && Number.isFinite(l.at.x) && Number.isFinite(l.at.y));
  const order = [...live].sort((a, b) => b.priority - a.priority || a.at.x - b.at.x || a.key.localeCompare(b.key));
  const points = live.map((l) => l.at);
  const placed: LabelOut[] = [];
  for (const l of order) {
    // What is wrong with a spot (0: nothing), apart from how far it is.
    const penalty = (box: Box) => {
      let p = 0;
      for (const q of placed) p += overlap(box, q.box, GAP) * 12;
      for (const a of avoid) p += overlap(box, a, GAP) * 6;
      for (const pt of points) if (pt !== l.at && pointIn(pt, box)) p += 400;
      if (pointIn(l.at, box, 2)) p += 2000;
      return p + outside(box, stage) * 40;
    };
    // Last frame's spot, while it is still clear: chips do not jump as the view turns.
    const last = previous.get(l.key);
    if (last !== undefined && last >= 0 && last < SLOTS) {
      const box = slotBox(l.at, l.w, l.h, last);
      if (penalty(box) === 0) {
        placed.push({ key: l.key, box, at: l.at, slot: last });
        continue;
      }
    }
    let best: { box: Box; slot: number; score: number } | null = null;
    for (let slot = 0; slot < SLOTS; slot++) {
      const box = slotBox(l.at, l.w, l.h, slot);
      const bad = penalty(box);
      const score = bad + Math.floor(slot / ANGLES.length) * 6 + (slot % ANGLES.length) * 0.6;
      if (!best || score < best.score) best = { box, slot, score };
      if (bad === 0) break; // the first clear spot in order of preference
    }
    if (best) placed.push({ key: l.key, box: best.box, at: l.at, slot: best.slot });
  }
  return placed;
}

/** Where a leader line meets its chip: the point of the box nearest to the label's point. */
export function leaderEnd(at: Point, box: Box): Point {
  return { x: Math.min(Math.max(at.x, box.x), box.x + box.w), y: Math.min(Math.max(at.y, box.y), box.y + box.h) };
}

/** The pairs of chips that still overlap after layout (for the lesson's warnings). */
export function overlapping(out: LabelOut[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (overlap(out[i].box, out[j].box) > 4) pairs.push([out[i].key, out[j].key]);
  return pairs;
}
