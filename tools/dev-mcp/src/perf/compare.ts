// Two saved perf reports side by side (requirement 7.4). Pure: the tool reads the files.
//
// Every saved report carries `metrics`, a flat map of name to number (see metricsOfSample and
// metricsOfBenchmark), so a perf sample and a benchmark compare the same way.

import type { BudgetCheck, PerfSample } from "./budgets.ts";

export type Metrics = Record<string, number>;
export type Row = { metric: string; a: number | null; b: number | null; delta: number | null; pct: number | null };

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function metricsOfSample(s: PerfSample, c: BudgetCheck): Metrics {
  return {
    "drawCalls.median": s.drawCalls.median,
    "drawCalls.p95": s.drawCalls.p95,
    "drawCalls.max": s.drawCalls.max,
    "triangles.median": s.triangles.median,
    "triangles.max": s.triangles.max,
    "frameMs.median": s.frameMs.median,
    "frameMs.p95": s.frameMs.p95,
    "frameMs.max": s.frameMs.max,
    fps: s.fps,
    longFrames: s.longFrames,
    programs: s.programs,
    newPrograms: c.newPrograms.value,
    textures: s.textures,
    textureMemoryMB: s.textureMemoryMB,
    displayRate: s.displayRate,
  };
}

type Segment = { id: string } & Record<string, unknown>;

/** perf/report.ts BenchmarkReport: each segment's numbers as `<segment id>.<field>`. */
export function metricsOfBenchmark(report: unknown): Metrics {
  const out: Metrics = {};
  const segs = (report as { segments?: Segment[] } | null)?.segments;
  if (!Array.isArray(segs)) return out;
  for (const seg of segs)
    for (const [k, v] of Object.entries(seg)) if (typeof v === "number" && Number.isFinite(v)) out[`${seg.id}.${k}`] = v;
  return out;
}

/** Rows in a's order, then b's extra metrics. delta = b - a; pct against a (null when a is 0). */
export function compareMetrics(a: Metrics, b: Metrics): Row[] {
  const names = [...Object.keys(a), ...Object.keys(b).filter((k) => !(k in a))];
  return names.map((metric) => {
    const va = metric in a ? a[metric] : null;
    const vb = metric in b ? b[metric] : null;
    const delta = va !== null && vb !== null ? round(vb - va) : null;
    const pct = delta !== null && va ? round((delta / Math.abs(va)) * 100, 1) : null;
    return { metric, a: va, b: vb, delta, pct };
  });
}

const cell = (n: number | null) => (n === null ? "-" : String(n));
const signed = (n: number | null, suffix = "") => (n === null ? "-" : `${n > 0 ? "+" : ""}${n}${suffix}`);

/** A markdown table of the rows. */
export function compareTable(rows: Row[], labels: { a: string; b: string }): string {
  const lines = [`| metric | ${labels.a} | ${labels.b} | delta | % |`, "| --- | --- | --- | --- | --- |"];
  for (const r of rows) lines.push(`| ${r.metric} | ${cell(r.a)} | ${cell(r.b)} | ${signed(r.delta)} | ${signed(r.pct, "%")} |`);
  return lines.join("\n");
}
