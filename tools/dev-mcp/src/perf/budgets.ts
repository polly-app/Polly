// The budgets of `#3d-performance` (.kiro/steering/3d-performance.md, "Budgets") as data, and the
// check of one perf sample against them. Pure: no page, no files.

export type Where = "outdoors" | "indoors";
export type Verdict = "within" | "over" | "n/a";

/** One number with its budget. `budget` is the most it may be (inclusive). */
export type Checked = { value: number; budget: number | null; verdict: Verdict; note?: string };

export const BUDGETS = {
  outdoors: { drawCalls: 150, triangles: 1_500_000 },
  /** "~100 to 200 calls, up to ~2.8M triangles": the top of the range is the budget. */
  indoors: { drawCalls: 200, triangles: 2_800_000 },
  /** Frame P95 in ms by display rate, snapped as perf/frameStats.ts frameBudget does. */
  frameP95: { hz120: 8.3, hz60: 16.6 },
  longFrameMs: 50,
  longFrames: 0,
  newProgramsAfterLoad: 0,
  characterTextureMB: 325,
} as const;

/** perf/frameStats.ts frameBudget: 8.3 ms at 90 Hz or more, else 16.6 ms. */
export const frameBudgetFor = (rateHz: number): number => (rateHz >= 90 ? BUDGETS.frameP95.hz120 : BUDGETS.frameP95.hz60);

/** Over when strictly above the budget, as the perf overlay marks it. */
export function check(value: number, budget: number | null, note?: string): Checked {
  const verdict: Verdict = budget === null || !Number.isFinite(value) ? "n/a" : value > budget ? "over" : "within";
  return { value, budget, verdict, ...(note ? { note } : {}) };
}

/** What the page hook's perf.sample returns (web/src/office/dev/perfBridge.ts PerfSample). */
export type PerfSample = {
  seconds: number;
  frames: number;
  fps: number;
  frameMs: { median: number; p95: number; max: number };
  longFrames: number;
  displayRate: number;
  frameBudget: number;
  drawCalls: { median: number; p95: number; max: number };
  triangles: { median: number; max: number };
  textures: number;
  textureMemoryMB: number;
  programs: number;
  dpr: number;
  size: { width: number; height: number };
};

export type BudgetCheck = {
  where: Where;
  drawCalls: Checked;
  triangles: Checked;
  frameP95Ms: Checked;
  longFrames: Checked;
  newPrograms: Checked;
  textureMemoryMB: Checked;
  over: string[];
};

/**
 * A sample against the budgets. Draw calls and triangles are judged on the median frame (every
 * pass counted); the peaks are in the sample. `programsBefore` is the program count when the
 * measuring began, so new programs are the ones compiled during it.
 */
export function checkSample(s: PerfSample, where: Where, programsBefore: number): BudgetCheck {
  const b = BUDGETS[where];
  const out = {
    where,
    drawCalls: check(s.drawCalls.median, b.drawCalls, `median frame; p95 ${s.drawCalls.p95}, max ${s.drawCalls.max}`),
    triangles: check(s.triangles.median, b.triangles, `median frame; max ${s.triangles.max}`),
    frameP95Ms: check(s.frameMs.p95, frameBudgetFor(s.displayRate), `display ${Math.round(s.displayRate)} Hz`),
    longFrames: check(s.longFrames, BUDGETS.longFrames, `frames over ${BUDGETS.longFrameMs} ms; max ${s.frameMs.max} ms`),
    newPrograms: check(s.programs - programsBefore, BUDGETS.newProgramsAfterLoad, `${s.programs} programs in all`),
    // The hook measures the whole scene's textures; the budget is for character textures only.
    textureMemoryMB: check(s.textureMemoryMB, null, `whole scene (${s.textures} textures); the ${BUDGETS.characterTextureMB} MB budget is character textures only, not measured here`),
  };
  const over = (Object.entries(out) as Array<[string, unknown]>)
    .filter(([, v]) => typeof v === "object" && v !== null && (v as Checked).verdict === "over")
    .map(([k]) => k);
  return { ...out, over };
}
