// Benchmark reports: building, serialising and parsing. Pure: no React, no three.js.
import { p95 } from "./frameStats";

export const LONG_FRAME_MS = 50;

export type SegmentKind = "outdoor" | "walk-in" | "ride";

export type Span = { count: number; totalMs: number; maxMs: number };

export type SegmentReport = {
  id: string;
  kind: SegmentKind;
  avgFps: number;
  frameP95: number;
  longestFrame: number;
  longFrames: number;
  peakDrawCalls: number;
  peakTriangles: number;
  textures: number;
  textureMemoryBytes: number;
  programsAtStart: number;
  programsAtEnd: number;
  /** CPU spans recorded during the segment (culling, labels), by name. */
  spans?: Record<string, Span>;
};

export type DprChange = { pathTime: number; from: number; to: number };

export type BenchmarkReport = {
  version: 1;
  seed: number;
  theme: "default" | "halloween";
  window: { width: number; height: number; dpr: number };
  displayRate: number;
  frameBudget: number;
  surface: "release" | "dev" | "browser";
  /** Set when the run went into a department's tower instead of the HQ: its name. */
  building?: string;
  segments: SegmentReport[];
  dprChanges: DprChange[];
};

/** What the runner collects for a segment while it plays. */
export type SegmentSamples = {
  id: string;
  kind: SegmentKind;
  frameTimes: readonly number[];
  peakDrawCalls: number;
  peakTriangles: number;
  textures: number;
  textureMemoryBytes: number;
  programsAtStart: number;
  programsAtEnd: number;
  spans?: Record<string, Span>;
};

export function segmentReport(s: SegmentSamples): SegmentReport {
  const ft = s.frameTimes;
  const total = ft.reduce((a, b) => a + b, 0);
  let longest = 0;
  let long = 0;
  for (const t of ft) {
    if (t > longest) longest = t;
    if (t > LONG_FRAME_MS) long++;
  }
  const out: SegmentReport = {
    id: s.id,
    kind: s.kind,
    avgFps: total > 0 ? (ft.length * 1000) / total : 0,
    frameP95: p95(ft),
    longestFrame: longest,
    longFrames: long,
    peakDrawCalls: s.peakDrawCalls,
    peakTriangles: s.peakTriangles,
    textures: s.textures,
    textureMemoryBytes: s.textureMemoryBytes,
    programsAtStart: s.programsAtStart,
    programsAtEnd: s.programsAtEnd,
  };
  if (s.spans && Object.keys(s.spans).length > 0) out.spans = s.spans;
  return out;
}

export function buildReport(header: Omit<BenchmarkReport, "version" | "segments">, segments: readonly SegmentSamples[]): BenchmarkReport {
  return { version: 1, ...header, segments: segments.map(segmentReport) };
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]));
  }
  return v;
}

/** JSON with sorted keys, so two equal reports serialise to the same text. */
export function serializeReport(r: BenchmarkReport): string {
  return JSON.stringify(sortKeys(r), null, 2);
}

export function parseReport(text: string): BenchmarkReport {
  const r = JSON.parse(text) as BenchmarkReport;
  if (!r || r.version !== 1 || !Array.isArray(r.segments) || !Array.isArray(r.dprChanges)) {
    throw new Error("parseReport: not a version 1 benchmark report");
  }
  return r;
}

// ---------------------------------------------------------------------------
// CPU spans. Other systems call `recordSpan`; it is a no-op unless a run is collecting.

let collector: Record<string, Span> | null = null;

/** Records `ms` under `name` while a benchmark segment is collecting. Cheap no-op otherwise. */
export function recordSpan(name: string, ms: number): void {
  const c = collector;
  if (!c) return;
  const s = c[name] ?? (c[name] = { count: 0, totalMs: 0, maxMs: 0 });
  s.count++;
  s.totalMs += ms;
  if (ms > s.maxMs) s.maxMs = ms;
}

/** True while a run is collecting spans, so callers can skip timing work otherwise. */
export const spansActive = (): boolean => collector !== null;

/** Starts collecting into a fresh map, returning the previous map (or null). */
export function beginSpans(): Record<string, Span> | null {
  const prev = collector;
  collector = {};
  return prev;
}

/** Stops collecting and returns what was collected. */
export function endSpans(): Record<string, Span> {
  const c = collector ?? {};
  collector = null;
  return c;
}
