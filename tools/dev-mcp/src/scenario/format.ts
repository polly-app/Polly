// Scenario files (tools/dev-mcp/scenarios/*.json): parsing in words, choosing which run, saved
// values in later steps, and the JUnit report. Pure: no stack, no page, no server.
//
// {
//   "name": "lobby", "description": "…", "tags": ["perf"],
//   "stack": { "parts": ["web", "backend"], "fakes": { "off": [] }, "seed": "fresh", "webPort": 5183 },
//   "page": { "query": "perf", "join": false, "width": 1440, "height": 813, "engine": "chrome" },
//   "steps": [ …one of the step forms below… ]
// }
//
// Steps: any `do` step ({key}, {walkTo}, {wait}, {expect: {area, path, …}}…); {goTo: place};
// {screenshot: {name?, view?, element?}}; {state: area, save?}; {tool, args?, expect?, save?,
// allowFail?} for any registered tool; {expectLogs: {source?, level?, none?, contains?, ignore?}}
// (log lines since the scenario started; `ignore` is a regex for lines that do not count).
// A string "${key.path}" in args is a value saved earlier by `save` (or "${page}").

import { z } from "zod";
import { PART_NAMES } from "../stack/stack.ts";
import { getPath, Matcher, matchOf, parseStep, type Match } from "../page/steps.ts";

const LEVELS = ["debug", "info", "warn", "error"] as const;
const Name = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,79}$/, "letters, digits, spaces and _ . : -, up to 80");

const ResultExpect = Matcher.extend({ path: z.string().describe("Dotted path into the tool's JSON result; empty for the whole result.") }).strict();
const ToolStep = z
  .object({
    tool: z.string().min(1),
    args: z.record(z.string(), z.unknown()).optional(),
    expect: z.union([ResultExpect, z.array(ResultExpect).min(1)]).optional(),
    save: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional(),
    allowFail: z.boolean().optional(),
  })
  .strict();
const LogsStep = z
  .object({
    expectLogs: z
      .object({
        source: z.string().optional(),
        level: z.enum(LEVELS).optional(),
        none: z.literal(true).optional(),
        contains: z.string().optional(),
        ignore: z
          .string()
          .refine((r) => {
            try {
              new RegExp(r);
              return true;
            } catch {
              return false;
            }
          }, "not a valid regular expression")
          .optional(),
      })
      .strict()
      .refine((l) => l.none || l.contains !== undefined, "say none: true or contains: <text>"),
  })
  .strict();
const GoStep = z.object({ goTo: z.union([z.string().min(1), z.object({ agent: z.string().min(1) }).strict()]) }).strict();
const ShotStep = z.object({ screenshot: z.object({ name: z.string().optional(), view: z.unknown().optional(), element: z.string().optional() }).strict() }).strict();
const StateStep = z.object({ state: z.string().min(1), save: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional() }).strict();

const ScenarioFile = z
  .object({
    name: Name,
    description: z.string().optional(),
    tags: z.array(z.string().min(1)).optional(),
    stack: z
      .object({
        parts: z.array(z.enum(PART_NAMES)).min(1),
        fakes: z.object({ off: z.array(z.string()).optional() }).strict().optional(),
        seed: z.string().optional(),
        webPort: z.number().int().min(1024).max(65535).optional(),
      })
      .strict()
      .optional(),
    page: z
      .object({
        query: z.string().optional(),
        join: z.boolean().optional(),
        width: z.number().int().optional(),
        height: z.number().int().optional(),
        engine: z.enum(["chrome", "webkit"]).optional(),
        name: z.string().optional(),
        timeoutMs: z.number().int().optional(),
      })
      .strict()
      .optional(),
    steps: z.array(z.unknown()).min(1).max(200),
  })
  .strict();

export type ResultCheck = Match & { path: string };
export type ScenarioStep =
  | { kind: "tool"; label: string; tool: string; args: Record<string, unknown>; expect: ResultCheck[]; save?: string; saveFrom?: string; allowFail: boolean }
  | { kind: "logs"; label: string; source?: string; level: (typeof LEVELS)[number]; none: boolean; contains?: string; ignore?: string };

export type Scenario = {
  /** The file's base name: how scenario_run names it. */
  id: string;
  file: string;
  name: string;
  description: string | null;
  tags: string[];
  stack: z.infer<typeof ScenarioFile>["stack"] | null;
  page: z.infer<typeof ScenarioFile>["page"] | null;
  steps: ScenarioStep[];
};

const issueWords = (e: z.ZodError) =>
  e.issues
    .map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`)
    .slice(0, 3)
    .join("; ");

const checksOf = (raw: Record<string, unknown>, e: z.infer<typeof ResultExpect> | Array<z.infer<typeof ResultExpect>> | undefined): ResultCheck[] => {
  if (!e) return [];
  const rawList = (Array.isArray(raw.expect) ? raw.expect : [raw.expect]) as Array<Record<string, unknown>>;
  return (Array.isArray(e) ? e : [e]).map((c, i) => {
    const { path, ...m } = c;
    return { path, ...matchOf(m, "equals" in (rawList[i] ?? {})) };
  });
};

/** One raw step as a ScenarioStep, or the words for why it is not one. */
export function parseScenarioStep(raw: unknown): ScenarioStep {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("not an object");
  const o = raw as Record<string, unknown>;
  const check = <T>(schema: z.ZodType<T>, what: string): T => {
    const r = schema.safeParse(raw);
    if (!r.success) throw new Error(`bad ${what} step (${issueWords(r.error)})`);
    return r.data;
  };
  if ("tool" in o) {
    const s = check(ToolStep, "tool");
    return { kind: "tool", label: s.tool, tool: s.tool, args: s.args ?? {}, expect: checksOf(o, s.expect), ...(s.save ? { save: s.save } : {}), allowFail: s.allowFail ?? false };
  }
  if ("expectLogs" in o) {
    const l = check(LogsStep, "expectLogs").expectLogs;
    const level = l.level ?? "error";
    return { kind: "logs", label: `expectLogs ${l.source ?? "any"} ${level}${l.none ? " none" : ` contains "${l.contains}"`}`, ...(l.source ? { source: l.source } : {}), level, none: !!l.none, ...(l.contains !== undefined ? { contains: l.contains } : {}), ...(l.ignore ? { ignore: l.ignore } : {}) };
  }
  if ("goTo" in o) {
    const place = check(GoStep, "goTo").goTo;
    return { kind: "tool", label: `go_to ${typeof place === "string" ? place : `agent ${place.agent}`}`, tool: "go_to", args: { place }, expect: [], allowFail: false };
  }
  if ("screenshot" in o) {
    const s = check(ShotStep, "screenshot").screenshot;
    return { kind: "tool", label: `screenshot${s.name ? ` ${s.name}` : ""}`, tool: "screenshot", args: s as Record<string, unknown>, expect: [], allowFail: false };
  }
  if ("state" in o) {
    const s = check(StateStep, "state");
    return { kind: "tool", label: `state ${s.state}`, tool: "state", args: { area: s.state }, expect: [], ...(s.save ? { save: s.save, saveFrom: "state" } : {}), allowFail: false };
  }
  // Anything else is a `do` step: checked now, run through the `do` tool.
  const step = parseStep(raw);
  const label = step.kind === "expect" || step.kind === "waitUntil" ? `${step.kind} ${step.area}${step.path ? `.${step.path}` : ""}` : step.kind;
  return { kind: "tool", label: `do ${label}`, tool: "do", args: { steps: [raw] }, expect: [], allowFail: false };
}

/** A scenario file's text as a Scenario, or a plain Error naming the file and the first problem. */
export function parseScenario(id: string, file: string, text: string): Scenario {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`${id}: not JSON (${(e as Error).message})`);
  }
  const r = ScenarioFile.safeParse(raw);
  if (!r.success) throw new Error(`${id}: ${issueWords(r.error)}`);
  const s = r.data;
  const steps = s.steps.map((st, i) => {
    try {
      return parseScenarioStep(st);
    } catch (e) {
      throw new Error(`${id}: step ${i + 1}: ${(e as Error).message}`);
    }
  });
  if (s.page && !s.stack?.parts.includes("web")) throw new Error(`${id}: a page needs "web" in stack.parts`);
  if (s.page?.join && !s.stack?.parts.includes("server")) throw new Error(`${id}: page.join needs "server" in stack.parts`);
  return { id, file, name: s.name, description: s.description ?? null, tags: s.tags ?? [], stack: s.stack ?? null, page: s.page ?? null, steps };
}

export type Selection = { run: Scenario[]; skipped: Array<{ id: string; why: string }> };

/**
 * Which scenarios run. Named ones always run. Otherwise every untagged one runs, plus a tagged one
 * when one of its tags is asked for (perf checks take minutes and need a real GPU, so they wait
 * to be asked).
 */
export function selectScenarios(all: Scenario[], opts: { names?: string[]; tags?: string[] }): Selection {
  if (opts.names?.length) {
    const run = opts.names.map((n) => {
      const hit = all.find((s) => s.id === n) ?? all.find((s) => s.name === n);
      if (!hit) throw new Error(`No scenario "${n}". Scenarios: ${all.map((s) => s.id).join(", ") || "none"}.`);
      return hit;
    });
    return { run, skipped: [] };
  }
  const want = new Set(opts.tags ?? []);
  const run: Scenario[] = [];
  const skipped: Selection["skipped"] = [];
  for (const s of all) {
    if (s.tags.length === 0 || s.tags.some((t) => want.has(t))) run.push(s);
    else skipped.push({ id: s.id, why: `tagged ${s.tags.join(", ")}: pass tags: [${s.tags.map((t) => `"${t}"`).join(", ")}] or its name to run it` });
  }
  return { run, skipped };
}

const WHOLE = /^\$\{([A-Za-z_][A-Za-z0-9_]*)((?:\.[^.}]+)*)\}$/;
const INNER = /\$\{([A-Za-z_][A-Za-z0-9_]*)((?:\.[^.}]+)*)\}/g;

function lookup(vars: Record<string, unknown>, key: string, path: string): unknown {
  if (!(key in vars)) throw new Error(`no saved value "${key}" (saved so far: ${Object.keys(vars).join(", ") || "none"})`);
  const v = getPath(vars[key], path.replace(/^\./, ""));
  if (v === undefined) throw new Error(`saved value "${key}" has nothing at "${path.replace(/^\./, "")}"`);
  return v;
}

/**
 * `value` with "${key.path}" strings filled from `vars`. A string that is only a reference takes
 * the saved value as it is (a number stays a number); one inside other text is written in.
 */
export function fillVars(value: unknown, vars: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const whole = WHOLE.exec(value);
    if (whole) return lookup(vars, whole[1], whole[2]);
    return value.replace(INNER, (_m, k: string, p: string) => {
      const v = lookup(vars, k, p);
      return typeof v === "string" ? v : JSON.stringify(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => fillVars(v, vars));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillVars(v, vars)]));
  return value;
}

// ---- Reports ------------------------------------------------------------------------------------

export type StepReport = { n: number; label: string; ok: boolean; ms: number; error?: string; shot?: string; note?: string };
export type ScenarioReport = {
  id: string;
  name: string;
  ok: boolean;
  ms: number;
  steps: StepReport[];
  /** The failing step's words, with its number and label. */
  failed?: string;
  shots: string[];
  notRun?: number;
};

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const secs = (ms: number) => (ms / 1000).toFixed(3);

/** A JUnit XML report: one testsuite, a testcase per scenario, skipped ones marked. */
export function junitXml(reports: ScenarioReport[], skipped: Array<{ id: string; why: string }>, at = new Date()): string {
  const failures = reports.filter((r) => !r.ok).length;
  const total = reports.reduce((n, r) => n + r.ms, 0);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="polly-dev scenarios" tests="${reports.length + skipped.length}" failures="${failures}" skipped="${skipped.length}" time="${secs(total)}">`,
    `  <testsuite name="polly-dev" tests="${reports.length + skipped.length}" failures="${failures}" skipped="${skipped.length}" time="${secs(total)}" timestamp="${at.toISOString()}">`,
  ];
  for (const r of reports) {
    lines.push(`    <testcase classname="scenarios" name="${xml(r.id)}" time="${secs(r.ms)}">`);
    if (!r.ok) lines.push(`      <failure message="${xml(r.failed ?? "failed")}">${xml(r.steps.map((s) => `${s.ok ? "ok  " : "FAIL"} ${s.n}. ${s.label} (${s.ms} ms)${s.error ? `: ${s.error}` : ""}`).join("\n"))}</failure>`);
    if (r.shots.length) lines.push(`      <system-out>${xml(r.shots.join("\n"))}</system-out>`);
    lines.push("    </testcase>");
  }
  for (const s of skipped) lines.push(`    <testcase classname="scenarios" name="${xml(s.id)}" time="0"><skipped message="${xml(s.why)}"/></testcase>`);
  lines.push("  </testsuite>", "</testsuites>", "");
  return lines.join("\n");
}

/** A few lines for a terminal: one per scenario, the failing step under a failed one. */
export function summaryText(reports: ScenarioReport[], skipped: Array<{ id: string; why: string }>): string {
  const out: string[] = [];
  for (const r of reports) {
    out.push(`${r.ok ? "PASS" : "FAIL"}  ${r.id}  (${secs(r.ms)} s, ${r.steps.length} steps)`);
    if (!r.ok && r.failed) out.push(`      ${r.failed}`);
    for (const s of r.shots) out.push(`      shot: ${s}`);
  }
  for (const s of skipped) out.push(`SKIP  ${s.id}  (${s.why})`);
  const failed = reports.filter((r) => !r.ok).length;
  out.push(`${reports.length - failed} passed, ${failed} failed, ${skipped.length} skipped`);
  return out.join("\n");
}
