// Pure maths for the 2D infographic kinds: chart scales, pie arcs and the flow layout.

import type { ChartLine, FlowLine } from "./guards";

/** A round top for an axis: 120 gives 150, 7 gives 8. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  const f = max / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

export type Bar = { label: string; value: number; x: number; y: number; w: number; h: number };

/** Bars in a `w` by `h` plot. Negative values are drawn as zero (the guard keeps them readable). */
export function bars(data: ChartLine["data"], w: number, h: number): { bars: Bar[]; top: number } {
  const top = niceMax(Math.max(...data.map((d) => d[1]), 0));
  const slot = w / data.length;
  return {
    top,
    bars: data.map(([label, value], i) => {
      const bh = (Math.max(0, value) / top) * h;
      return { label, value, x: i * slot + slot * 0.15, y: h - bh, w: slot * 0.7, h: bh };
    }),
  };
}

export function linePoints(data: ChartLine["data"], w: number, h: number): { top: number; points: [number, number][] } {
  const top = niceMax(Math.max(...data.map((d) => d[1]), 0));
  const lo = Math.min(0, ...data.map((d) => d[1]));
  const span = top - lo || 1;
  return { top, points: data.map(([, v], i) => [data.length === 1 ? w / 2 : (i / (data.length - 1)) * w, h - ((v - lo) / span) * h]) };
}

export type Arc = { label: string; value: number; share: number; from: number; to: number };

/** Pie slices as angles in radians from the top, clockwise. Zero slices are kept (share 0). */
export function pie(data: ChartLine["data"]): Arc[] {
  const total = data.reduce((s, d) => s + Math.max(0, d[1]), 0) || 1;
  let a = 0;
  return data.map(([label, value]) => {
    const share = Math.max(0, value) / total;
    const arc = { label, value, share, from: a, to: a + share * Math.PI * 2 };
    a = arc.to;
    return arc;
  });
}

/** An SVG path for one slice of a circle of radius `r` around (cx, cy). */
export function slicePath(cx: number, cy: number, r: number, from: number, to: number): string {
  if (to - from >= Math.PI * 2 - 1e-6) return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.001} ${cy - r} Z`;
  const p = (a: number) => `${cx + r * Math.sin(a)} ${cy - r * Math.cos(a)}`;
  return `M ${cx} ${cy} L ${p(from)} A ${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)} Z`;
}

export type Placed = { id: string; text: string; x: number; y: number; level: number };

/**
 * Lays nodes out in columns by their longest distance from a start (a node nothing points at).
 * A cycle cannot loop forever: a node's level is capped by the node count. x and y are 0 to 100.
 */
export function layoutFlow(f: Pick<FlowLine, "nodes" | "edges">): Placed[] {
  const level = new Map(f.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < f.nodes.length; pass++) {
    let moved = false;
    for (const [a, b] of f.edges) {
      const next = Math.min((level.get(a) ?? 0) + 1, f.nodes.length - 1);
      if (a !== b && next > (level.get(b) ?? 0)) {
        level.set(b, next);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const columns = Math.max(0, ...level.values()) + 1;
  const rows = new Map<number, number>();
  const per = new Map<number, number>();
  f.nodes.forEach((n) => per.set(level.get(n.id)!, (per.get(level.get(n.id)!) ?? 0) + 1));
  return f.nodes.map((n) => {
    const l = level.get(n.id)!;
    const row = rows.get(l) ?? 0;
    rows.set(l, row + 1);
    const count = per.get(l)!;
    return { id: n.id, text: n.text, level: l, x: columns === 1 ? 50 : 10 + (l / (columns - 1)) * 80, y: ((row + 0.5) / count) * 100 };
  });
}
