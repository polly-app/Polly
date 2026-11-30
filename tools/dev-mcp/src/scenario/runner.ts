// Runs scenarios against this server's own tools (toolCall.ts), one after another, and saves a
// report. Shared by scenario_run and the `pnpm scenarios` CLI.
//
// Each scenario that lists the backend gets it restarted on a fresh data folder of its own under
// the report folder (a seed needs a fresh folder, and one scenario's agents must not leak into the
// next). Web and server are started once and reused. Pages a scenario opened are closed after it,
// and bots it added are removed; the stack is left up for the next scenario (the CLI stops it).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { StackContext } from "../context.ts";
import { pagesOf } from "../page/browser.ts";
import { checkMatch, getPath } from "../page/steps.ts";
import { DevError, errorWords, PACKAGE_DIR, runId } from "../run.ts";
import { fillVars, junitXml, parseScenario, type Scenario, type ScenarioReport, type ScenarioStep, selectScenarios, type StepReport, summaryText } from "./format.ts";
import { callTool } from "./toolCall.ts";

export const SCENARIOS_DIR = join(PACKAGE_DIR, "scenarios");

export type Loaded = { scenarios: Scenario[]; broken: Array<{ id: string; error: string }> };

/** Every scenarios/*.json, parsed; a broken file is listed with its words, not thrown. */
export function loadScenarios(dir = SCENARIOS_DIR): Loaded {
  const scenarios: Scenario[] = [];
  const broken: Loaded["broken"] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return { scenarios, broken };
  }
  for (const n of names) {
    const id = n.replace(/\.json$/, "");
    const file = join(dir, n);
    try {
      scenarios.push(parseScenario(id, file, readFileSync(file, "utf8")));
    } catch (e) {
      broken.push({ id, error: errorWords(e) });
    }
  }
  return { scenarios, broken };
}

export type RunOptions = { names?: string[]; tags?: string[]; stopOnFail?: boolean };
export type RunReport = {
  ok: boolean;
  folder: string;
  report: string;
  junit: string;
  scenarios: ScenarioReport[];
  skipped: Array<{ id: string; why: string }>;
  summary: string;
};

const PEER_TOOLS = /^(peers_|office_share$)/;
const short = (s: string, n = 600) => (s.length > n ? `${s.slice(0, n)}…` : s);
const pngOf = (json: unknown): string | undefined => {
  const p = (json as { path?: unknown } | null)?.path;
  return typeof p === "string" && p.endsWith(".png") ? p : undefined;
};

async function runStep(server: McpServer, ctx: StackContext, step: ScenarioStep, vars: Record<string, unknown>, since: number): Promise<{ error?: string; shot?: string; note?: string }> {
  if (step.kind === "logs") {
    const lines = ctx.log.since(since, { level: step.level, ...(step.source ? { source: step.source } : {}) });
    const skip = step.ignore ? new RegExp(step.ignore) : null;
    const hits = lines.filter((l) => (step.contains === undefined || l.text.includes(step.contains)) && !skip?.test(l.text));
    const where = `${step.source ?? "any source"} at ${step.level} or above${step.contains !== undefined ? ` containing "${step.contains}"` : ""}`;
    if (step.none && hits.length) return { error: `${hits.length} log line(s) from ${where}; first: [${hits[0].source}] ${short(hits[0].text, 300)}` };
    if (!step.none && !hits.length) return { error: `no log line from ${where} since the scenario started` };
    return { note: `${hits.length} matching line(s)` };
  }
  const args = fillVars(step.args, vars) as Record<string, unknown>;
  const out = await callTool(server, step.tool, args);
  const shot = pngOf(out.json);
  // A one-step `do` names its step already; drop do's own "step 1 (kind) failed:" wrapper.
  const words = step.tool === "do" ? out.error?.replace(/^step 1 \(\w+\) failed: /, "") : out.error;
  if (!out.ok && !step.allowFail) return { error: `${step.tool}: ${short(words ?? "failed")}`, shot };
  if (step.save) vars[step.save] = step.saveFrom ? getPath(out.json, step.saveFrom) : out.json;
  for (const raw of step.expect) {
    // Expected values may name saved ones too ("${sent.turn.approvals.0.id}").
    const c = fillVars(raw, vars) as typeof raw;
    const words = checkMatch(getPath(out.json, c.path), c, c.path ? `result.${c.path}` : "result");
    if (words) return { error: words, shot };
  }
  return { shot };
}

async function runOne(server: McpServer, ctx: StackContext, s: Scenario, index: number, folder: string): Promise<ScenarioReport> {
  const t0 = Date.now();
  const steps: StepReport[] = [];
  const shots: string[] = [];
  const vars: Record<string, unknown> = {};
  const pages = pagesOf(ctx);
  const pagesBefore = new Set(pages.list().map((p) => p.id));
  let usedPeers = false;
  let failed: string | undefined;

  const record = async (label: string, fn: () => Promise<{ error?: string; shot?: string; note?: string }>) => {
    const n = steps.length + 1;
    const st = Date.now();
    let r: { error?: string; shot?: string; note?: string };
    try {
      r = await fn();
    } catch (e) {
      r = { error: errorWords(e) };
    }
    const rep: StepReport = { n, label, ok: !r.error, ms: Date.now() - st, ...(r.error ? { error: r.error } : {}), ...(r.shot ? { shot: r.shot } : {}), ...(r.note ? { note: r.note } : {}) };
    steps.push(rep);
    if (r.shot) shots.push(r.shot);
    if (r.error) failed = `step ${n} (${label}): ${r.error}`;
    return !r.error;
  };

  ctx.log.add("polly-dev", `scenario ${s.id}: start`);
  let ok = true;
  if (s.stack) {
    const stack = s.stack;
    ok = await record(`stack_up ${stack.parts.join(", ")}${stack.seed ? ` (seed ${stack.seed})` : ""}`, async () => {
      const args: Record<string, unknown> = { parts: stack.parts };
      if (stack.parts.includes("backend")) {
        await ctx.stack.stopParts(["backend"]);
        args.dataDir = join(folder, `${String(index + 1).padStart(2, "0")}-${s.id}`, "data");
        if (stack.seed) args.seed = stack.seed;
        if (stack.fakes) args.fakes = stack.fakes;
      }
      if (stack.webPort) args.webPort = stack.webPort;
      const out = await callTool(server, "stack_up", args);
      if (!out.ok) {
        const parts = ((out.json as { parts?: Array<{ name: string; ok?: boolean; error?: string }> } | null)?.parts ?? []).filter((p) => p.ok === false);
        return { error: parts.length ? parts.map((p) => `${p.name}: ${p.error}`).join("; ") : (out.error ?? "stack_up failed") };
      }
      const notes = ((out.json as { parts?: Array<{ notes?: string[] }> }).parts ?? []).flatMap((p) => p.notes ?? []).filter((n) => /seed/.test(n));
      return notes.length ? { note: notes.join("; ") } : {};
    });
  }
  if (ok && s.page) {
    const page = s.page;
    ok = await record(`page_open${page.engine ? ` ${page.engine}` : ""}${page.join ? " join" : ""}`, async () => {
      const out = await callTool(server, "page_open", { ...page, ...(page.name ? {} : { name: s.id.slice(0, 40) }) });
      if (!out.ok) return { error: `page_open: ${short(out.error ?? "failed")}` };
      vars.page = (out.json as { id: string }).id;
      vars.opened = out.json;
      return {};
    });
  }
  if (ok) {
    for (const step of s.steps) {
      if (step.kind === "tool" && PEER_TOOLS.test(step.tool)) usedPeers = true;
      if (!(await record(step.label, () => runStep(server, ctx, step, vars, t0)))) {
        ok = false;
        break;
      }
    }
  }
  const notRun = ok ? 0 : s.steps.length + (s.stack ? 1 : 0) + (s.page ? 1 : 0) - steps.length;

  // A picture of how it looked when it failed, while the page is still open.
  const open = pages.list().filter((p) => !pagesBefore.has(p.id));
  if (!ok && open.length) {
    const out = await callTool(server, "screenshot", { page: open.at(-1)!.id, name: `fail-${s.id}` }).catch(() => null);
    const shot = out ? pngOf(out.json) : undefined;
    if (shot) shots.push(shot);
  }
  for (const p of open) await pages.close(p.id).catch(() => undefined);
  if (usedPeers) await callTool(server, "peers_remove", {}).catch(() => undefined);
  ctx.log.add("polly-dev", `scenario ${s.id}: ${ok ? "pass" : `FAIL ${failed}`}`, ok ? "info" : "warn");
  return { id: s.id, name: s.name, ok, ms: Date.now() - t0, steps, ...(failed ? { failed } : {}), shots, ...(notRun > 0 ? { notRun } : {}) };
}

/** Runs the chosen scenarios and writes report.json and junit.xml under <run>/scenarios/<time>/. */
export async function runScenarios(server: McpServer, ctx: StackContext, opts: RunOptions, dir = SCENARIOS_DIR): Promise<RunReport> {
  const { scenarios, broken } = loadScenarios(dir);
  const named = opts.names?.filter((n) => broken.some((b) => b.id === n));
  if (named?.length) throw new DevError(broken.filter((b) => named.includes(b.id)).map((b) => b.error).join("\n"));
  let sel;
  try {
    sel = selectScenarios(scenarios, opts);
  } catch (e) {
    throw new DevError(errorWords(e));
  }
  if (sel.run.length === 0) throw new DevError(`No scenario to run${sel.skipped.length ? ` (skipped: ${sel.skipped.map((s) => s.id).join(", ")})` : ""}.`);
  const folder = join(ctx.run().dir, "scenarios", runId(new Date()));
  mkdirSync(folder, { recursive: true });
  const reports: ScenarioReport[] = [];
  const skipped = [...sel.skipped, ...broken.map((b) => ({ id: b.id, why: `broken file: ${b.error}` }))];
  for (const [i, s] of sel.run.entries()) {
    const r = await runOne(server, ctx, s, i, folder);
    reports.push(r);
    if (!r.ok && opts.stopOnFail) {
      for (const rest of sel.run.slice(i + 1)) skipped.push({ id: rest.id, why: "not run: stopOnFail after a failure" });
      break;
    }
  }
  const at = new Date();
  const report = join(folder, "report.json");
  const junit = join(folder, "junit.xml");
  writeFileSync(report, `${JSON.stringify({ at: at.toISOString(), ok: reports.every((r) => r.ok), scenarios: reports, skipped }, null, 2)}\n`);
  writeFileSync(junit, junitXml(reports, skipped, at));
  return { ok: reports.every((r) => r.ok), folder, report, junit, scenarios: reports, skipped, summary: summaryText(reports, skipped) };
}
