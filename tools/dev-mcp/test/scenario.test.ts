import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { checkMatch, parseStep, parseSteps } from "../src/page/steps.ts";
import { errorResult, jsonResult } from "../src/run.ts";
import { parseCliArgs } from "../src/scenario/cli.ts";
import { fillVars, junitXml, parseScenario, parseScenarioStep, selectScenarios, summaryText, type ScenarioReport } from "../src/scenario/format.ts";
import { loadScenarios } from "../src/scenario/runner.ts";
import { applySeed, cleanText, DATA_TOKEN, isFreshDir, listSeeds, saveSeed, seedExclusion, stripSecretFields } from "../src/scenario/seeds.ts";
import { callTool, outcomeOf, toolNames } from "../src/scenario/toolCall.ts";

const temps: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "polly-dev-scn-"));
  temps.push(d);
  return d;
};
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("expect matchers", () => {
  it("passes when every test holds", () => {
    expect(checkMatch(28, { equals: 28 }, "player.floor")).toBeNull();
    expect(checkMatch({ a: [1] }, { equals: { a: [1] } }, "x")).toBeNull();
    expect(checkMatch(null, { equals: null }, "x")).toBeNull();
    expect(checkMatch(4.27, { near: { value: 4.3, tol: 0.05 } }, "y")).toBeNull();
    expect(checkMatch("live", { exists: true, matches: "^li" }, "s")).toBeNull();
    expect(checkMatch(undefined, { exists: false }, "s")).toBeNull();
    expect(checkMatch(null, { exists: false }, "s")).toBeNull();
    expect(checkMatch(5, { gt: 3, lt: 6 }, "n")).toBeNull();
    expect(checkMatch([{ name: "Practice" }], { matches: '"name":"Practice"' }, "agents")).toBeNull();
  });

  it("names the actual value and what was wanted", () => {
    expect(checkMatch(27, { equals: 28 }, "player.floor")).toBe("player.floor is 27; wanted 28");
    expect(checkMatch(undefined, { equals: 28 }, "player.floor")).toBe("player.floor is undefined; wanted 28");
    expect(checkMatch(5, { near: { value: 4, tol: 0.5 } }, "y")).toMatch(/^y is 5; wanted 4 ± 0.5 \(off by 1\)$/);
    expect(checkMatch("x", { near: { value: 4, tol: 0.5 } }, "y")).toMatch(/wanted a number near 4/);
    expect(checkMatch(null, { exists: true }, "a")).toBe("a is null; wanted it to exist");
    expect(checkMatch(1, { exists: false }, "a")).toBe("a is 1; wanted it missing or null");
    expect(checkMatch("idle", { matches: "^run" }, "s")).toBe('s is "idle"; wanted it to match /^run/');
    expect(checkMatch(3, { gt: 3 }, "n")).toBe("n is 3; wanted > 3");
    expect(checkMatch(3, { gt: 4, lt: 2 }, "n")).toBe("n is 3; wanted > 4, wanted < 2");
    expect(checkMatch("3", { lt: 5 }, "n")).toMatch(/wanted a number < 5/);
    const long = checkMatch("a".repeat(1000), { equals: "b" }, "t")!;
    expect(long.length).toBeLessThan(400);
  });

  it("parses expect steps for do", () => {
    expect(parseStep({ expect: { area: "player", path: "floor", equals: 28 } })).toEqual({ kind: "expect", area: "player", path: "floor", match: { equals: 28 } });
    expect(parseStep({ expect: { area: "player", path: "floor", equals: null } })).toMatchObject({ match: { equals: null } });
    expect(parseStep({ expect: { area: "player", path: "pos.1", near: { value: 4.27, tol: 0.1 } } })).toMatchObject({ kind: "expect", match: { near: { value: 4.27, tol: 0.1 } } });
    expect(parseStep({ expect: { area: "multiplayer", path: "peers", gt: 2, lt: 5 } })).toMatchObject({ match: { gt: 2, lt: 5 } });
    expect(() => parseStep({ expect: { area: "player", path: "floor" } })).toThrow(/no test given/);
    expect(() => parseStep({ expect: { area: "player", path: "x", matches: "(" } })).toThrow(/bad expect step.*regular expression/);
    expect(() => parseStep({ expect: { area: "player", path: "x", near: { value: 1 } } })).toThrow(/bad expect step/);
    expect(() => parseStep({ expect: { path: "x", equals: 1 } })).toThrow(/bad expect step/);
    expect(() => parseStep({ expect: { area: "p", path: "x", equals: 1, wat: 2 } })).toThrow(/bad expect step/);
    expect(() => parseSteps([{ key: "Tab" }, { expect: { area: "p", path: "x" } }])).toThrow(/^step 2: no test given/);
  });
});

describe("scenario files", () => {
  const minimal = { name: "x", steps: [{ key: "Tab" }] };

  it("parses each step form", () => {
    expect(parseScenarioStep({ goTo: "plaza" })).toMatchObject({ kind: "tool", tool: "go_to", args: { place: "plaza" }, label: "go_to plaza" });
    expect(parseScenarioStep({ goTo: { agent: "a1" } })).toMatchObject({ tool: "go_to", label: "go_to agent a1" });
    expect(parseScenarioStep({ screenshot: { name: "n" } })).toMatchObject({ tool: "screenshot", args: { name: "n" } });
    expect(parseScenarioStep({ state: "player", save: "p" })).toMatchObject({ tool: "state", args: { area: "player" }, save: "p", saveFrom: "state" });
    expect(parseScenarioStep({ expect: { area: "player", path: "floor", equals: 28 } })).toMatchObject({ tool: "do", label: "do expect player.floor" });
    expect(parseScenarioStep({ wait: { ms: 5 } })).toMatchObject({ tool: "do", label: "do wait", args: { steps: [{ wait: { ms: 5 } }] } });
    expect(parseScenarioStep({ tool: "agent_send", args: { text: "hi" }, save: "sent", expect: { path: "turn.ended", equals: "done" } })).toEqual({
      kind: "tool",
      label: "agent_send",
      tool: "agent_send",
      args: { text: "hi" },
      expect: [{ path: "turn.ended", equals: "done" }],
      save: "sent",
      allowFail: false,
    });
    expect(parseScenarioStep({ tool: "approvals_list", expect: [{ path: "approvals", equals: [] }, { path: "x", equals: null }] })).toMatchObject({
      expect: [{ path: "approvals", equals: [] }, { path: "x", equals: null }],
    });
    expect(parseScenarioStep({ expectLogs: { source: "page", none: true } })).toEqual({ kind: "logs", label: "expectLogs page error none", source: "page", level: "error", none: true });
    expect(parseScenarioStep({ expectLogs: { level: "warn", contains: "ready", ignore: "^x" } })).toMatchObject({ kind: "logs", level: "warn", none: false, contains: "ready", ignore: "^x" });
    expect(() => parseScenarioStep({ expectLogs: { none: true, ignore: "(" } })).toThrow(/regular expression/);
  });

  it("refuses bad steps and files in words", () => {
    expect(() => parseScenarioStep({ expectLogs: {} })).toThrow(/none: true or contains/);
    expect(() => parseScenarioStep({ tool: "x", expect: { path: "a" } })).toThrow(/no test given/);
    expect(() => parseScenarioStep({ tool: "x", wat: 1 })).toThrow(/bad tool step/);
    expect(() => parseScenarioStep({ jump: 1 })).toThrow(/unknown step/);
    expect(() => parseScenario("a", "a.json", "{")).toThrow(/^a: not JSON/);
    expect(() => parseScenario("a", "a.json", JSON.stringify({ name: "x", steps: [] }))).toThrow(/^a: steps/);
    expect(() => parseScenario("a", "a.json", JSON.stringify({ ...minimal, steps: [{ key: "Tab" }, { goTo: 3 }] }))).toThrow(/^a: step 2: bad goTo step/);
    expect(() => parseScenario("a", "a.json", JSON.stringify({ ...minimal, page: {} }))).toThrow(/a page needs "web"/);
    expect(() => parseScenario("a", "a.json", JSON.stringify({ ...minimal, stack: { parts: ["web"] }, page: { join: true } }))).toThrow(/page.join needs "server"/);
    expect(() => parseScenario("a", "a.json", JSON.stringify({ ...minimal, stack: { parts: ["db"] } }))).toThrow(/^a: stack.parts/);
  });

  it("chooses which run: names always, tagged ones only when asked", () => {
    const mk = (id: string, tags: string[] = []) => parseScenario(id, `${id}.json`, JSON.stringify({ ...minimal, name: id, tags }));
    const all = [mk("a"), mk("b", ["perf"]), mk("c")];
    expect(selectScenarios(all, {}).run.map((s) => s.id)).toEqual(["a", "c"]);
    expect(selectScenarios(all, {}).skipped).toEqual([{ id: "b", why: expect.stringMatching(/tagged perf/) }]);
    expect(selectScenarios(all, { tags: ["perf"] }).run.map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(selectScenarios(all, { names: ["b", "a"] }).run.map((s) => s.id)).toEqual(["b", "a"]);
    expect(() => selectScenarios(all, { names: ["zz"] })).toThrow(/No scenario "zz"/);
  });

  it("fills saved values into later args", () => {
    const vars = { sent: { turn: { approvals: [{ id: "ap-1" }] } }, page: "p2", n: 3 };
    expect(fillVars({ id: "${sent.turn.approvals.0.id}", choice: "allow" }, vars)).toEqual({ id: "ap-1", choice: "allow" });
    expect(fillVars({ count: "${n}", page: "${page}", label: "page ${page} has ${n}" }, vars)).toEqual({ count: 3, page: "p2", label: "page p2 has 3" });
    expect(fillVars(["${page}", { deep: ["${n}"] }], vars)).toEqual(["p2", { deep: [3] }]);
    expect(() => fillVars("${nope}", vars)).toThrow(/no saved value "nope"/);
    expect(() => fillVars("${sent.turn.x}", vars)).toThrow(/nothing at "turn.x"/);
    expect(fillVars("$5 and {x}", vars)).toBe("$5 and {x}");
  });

  it("writes JUnit XML and a summary", () => {
    const reports: ScenarioReport[] = [
      { id: "ok-one", name: "ok", ok: true, ms: 1200, steps: [{ n: 1, label: "go_to plaza", ok: true, ms: 1200 }], shots: ["/r/shots/a.png"] },
      { id: "bad<one>", name: "bad", ok: false, ms: 300, steps: [{ n: 1, label: "do expect player.floor", ok: false, ms: 300, error: 'player.floor is 27; wanted "28" & more' }], failed: "step 1 (do expect player.floor): player.floor is 27", shots: [] },
    ];
    const x = junitXml(reports, [{ id: "perf", why: "tagged perf" }], new Date("2026-11-30T00:00:00Z"));
    expect(x).toContain('<testsuites name="polly-dev scenarios" tests="3" failures="1" skipped="1" time="1.500">');
    expect(x).toContain('<testcase classname="scenarios" name="bad&lt;one&gt;" time="0.300">');
    expect(x).toContain("wanted &quot;28&quot; &amp; more");
    expect(x).toContain('<skipped message="tagged perf"/>');
    expect(x).toContain("<system-out>/r/shots/a.png</system-out>");
    const s = summaryText(reports, [{ id: "perf", why: "tagged perf" }]);
    expect(s).toMatch(/^PASS  ok-one/);
    expect(s).toContain("FAIL  bad<one>");
    expect(s).toContain("      step 1 (do expect player.floor)");
    expect(s.trim().split("\n").at(-1)).toBe("1 passed, 1 failed, 1 skipped");
  });

  it("ships starter scenarios that parse, perf tagged", () => {
    const { scenarios, broken } = loadScenarios();
    expect(broken).toEqual([]);
    const ids = scenarios.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["office-loads", "teleport", "practice-agent", "multiplayer-bots", "perf-entrance-hq"]));
    expect(scenarios.find((s) => s.id === "perf-entrance-hq")!.tags).toEqual(["perf"]);
    for (const s of scenarios) if (s.stack?.seed) expect(listSeeds().map((x) => x.name)).toContain(s.stack.seed);
  });

  it("reads CLI arguments", () => {
    expect(parseCliArgs(["teleport", "--tags", "perf,look", "--stop-on-fail"])).toEqual({ names: ["teleport"], tags: ["perf", "look"], stopOnFail: true, help: false });
    expect(parseCliArgs(["--all", "--tags=perf"])).toEqual({ names: [], tags: ["perf"], stopOnFail: false, help: false });
    expect(() => parseCliArgs(["--wat"])).toThrow(/unknown option --wat/);
  });
});

describe("calling registered tools in-process", () => {
  const server = () => {
    const s = new McpServer({ name: "t", version: "0" });
    s.registerTool("echo", { inputSchema: { n: z.number().int(), tag: z.string().optional() } }, async ({ n, tag }) => jsonResult({ ok: true, n: n * 2, tag: tag ?? null }));
    s.registerTool("nope", { description: "fails" }, async () => errorResult("it broke", { where: "here" }));
    s.registerTool("boom", {}, async () => {
      throw new Error("thrown");
    });
    return s;
  };

  it("validates args and runs the handler like tools/call", async () => {
    const s = server();
    expect(toolNames(s)).toEqual(["boom", "echo", "nope"]);
    expect(await callTool(s, "echo", { n: 4 })).toMatchObject({ ok: true, json: { ok: true, n: 8, tag: null } });
    const bad = await callTool(s, "echo", { n: "four" });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/Invalid arguments for tool echo/);
    expect(await callTool(s, "nope")).toMatchObject({ ok: false, error: "it broke", json: { where: "here" } });
    expect(await callTool(s, "boom")).toMatchObject({ ok: false, error: "thrown" });
    await expect(callTool(s, "missing")).rejects.toThrow(/No tool "missing". Tools: boom, echo, nope/);
  });

  it("reads results as JSON or text", () => {
    expect(outcomeOf({ content: [{ type: "text", text: "plain" }] })).toEqual({ ok: true, json: "plain", text: "plain" });
    expect(outcomeOf({ content: [{ type: "text", text: '{"ok":false,"error":"no"}' }] })).toMatchObject({ ok: false, error: "no" });
    expect(outcomeOf({ content: [{ type: "text", text: "bad" }], isError: true })).toMatchObject({ ok: false, error: "bad" });
  });
});

describe("seeds", () => {
  it("leaves out logs, uploads, secrets, binaries and big files", () => {
    expect(seedExclusion("agents.json", 30_000)).toBeNull();
    expect(seedExclusion("transcripts/agent-1.json", 900)).toBeNull();
    expect(seedExclusion("memory/office/journal/2026-11-30.md", 60)).toBeNull();
    expect(seedExclusion("starting-staff", 33)).toBeNull();
    expect(seedExclusion("logs/backend.log", 10)).toMatch(/logs\//);
    expect(seedExclusion("chat-images/a1/x.json", 10)).toMatch(/chat-images\//);
    expect(seedExclusion("chat-files/a1/doc.txt", 10)).toMatch(/chat-files\//);
    expect(seedExclusion("sandboxes/vault.json", 10)).toMatch(/vault/);
    expect(seedExclusion("calls/setup.json", 10)).toMatch(/ElevenLabs/);
    expect(seedExclusion("sharing/links.json", 10)).toMatch(/share links/);
    expect(seedExclusion("companion/work/a.txt", 10)).toMatch(/scratch/);
    expect(seedExclusion("polly.sock", 0)).toMatch(/transient/);
    expect(seedExclusion("agents.json.123.tmp", 0)).toMatch(/transient/);
    expect(seedExclusion("server.key", 10)).toMatch(/key or secret/);
    expect(seedExclusion("workspaces/a/.env.local", 10)).toMatch(/key or secret/);
    expect(seedExclusion("workspaces/a/github_token.txt", 10)).toMatch(/key or secret/);
    expect(seedExclusion("workspaces/a/shot.png", 10)).toBe("binary");
    expect(seedExclusion("workspaces/a/big.json", 600 * 1024)).toMatch(/^big/);
  });

  it("strips secret fields and drops files still holding a key", () => {
    const v = { voice: { apiKey: "abc", model: "m" }, list: [{ token: "t" }, { token: "" }], harness: { id: "practice" }, tokens: 12 };
    expect(stripSecretFields(v)).toEqual(["voice.apiKey", "list.0.token"]);
    expect(v).toEqual({ voice: { model: "m" }, list: [{}, { token: "" }], harness: { id: "practice" }, tokens: 12 });

    const settings = cleanText("settings.json", JSON.stringify({ harness: { id: "practice" }, voice: { apiKey: "k" }, daytona: { apiKey: "d" } }), "/data");
    expect(settings.text && JSON.parse(settings.text)).toEqual({ harness: { id: "practice" } });
    expect(settings.text !== null && settings.stripped).toEqual(["settings.json: voice (not office state; may hold keys)", "settings.json: daytona (not office state; may hold keys)"]);

    const paths = cleanText("folders.json", JSON.stringify({ default: "/data/workspaces/a1" }), "/data");
    expect(paths.text).toContain(`${DATA_TOKEN}/workspaces/a1`);
    expect(cleanText("notes.md", "my key is sk-ant-abcdefghijklmnopqrstuvwx", "/data")).toEqual({ text: null, why: expect.stringMatching(/shaped like a key/) });
    expect(cleanText("x.json", "{oops", "/data")).toEqual({ text: null, why: expect.stringMatching(/not valid JSON/) });
  });

  it("saves a data folder and applies it only to a fresh one", () => {
    const root = temp();
    const data = join(temp(), "data");
    mkdirSync(join(data, "transcripts"), { recursive: true });
    mkdirSync(join(data, "logs"), { recursive: true });
    writeFileSync(join(data, "agents.json"), JSON.stringify({ agents: [{ id: "a1", folder: join(data, "workspaces", "a1") }] }));
    writeFileSync(join(data, "transcripts", "a1.json"), JSON.stringify({ messages: [] }));
    writeFileSync(join(data, "logs", "x.log"), "log");
    writeFileSync(join(data, "settings.json"), JSON.stringify({ harness: { id: "practice" }, voice: { apiKey: "secret-value" } }));

    const r = saveSeed("office-a", data, { root, description: "test" });
    expect(r.files).toBe(3);
    expect(r.excluded).toEqual([{ path: "logs/x.log", why: "logs/ (output or uploads)" }]);
    expect(r.stripped).toEqual(["settings.json: voice (not office state; may hold keys)"]);
    expect(readFileSync(join(root, "office-a", "data", "agents.json"), "utf8")).toContain(`${DATA_TOKEN}/workspaces/a1`);
    expect(JSON.parse(readFileSync(join(root, "office-a", "seed.json"), "utf8"))).toMatchObject({ name: "office-a", description: "test", files: 3 });
    expect(() => saveSeed("office-a", data, { root })).toThrow(/exists.*replace: true/);
    expect(saveSeed("office-a", data, { root, replace: true }).files).toBe(3);
    expect(() => saveSeed("Bad Name", data, { root })).toThrow(/not a seed name/);
    expect(listSeeds(root)).toEqual([{ name: "office-a", description: null, savedAt: expect.any(String), files: 3, path: join(root, "office-a") }]);

    const fresh = join(temp(), "new-data");
    expect(isFreshDir(fresh)).toBe(true);
    expect(applySeed("office-a", fresh, root)).toMatchObject({ applied: true, files: 3 });
    expect(readFileSync(join(fresh, "agents.json"), "utf8")).toContain(join(fresh, "workspaces", "a1"));
    expect(JSON.parse(readFileSync(join(fresh, "settings.json"), "utf8"))).toEqual({ harness: { id: "practice" } });
    expect(applySeed("office-a", fresh, root)).toMatchObject({ applied: false, note: expect.stringMatching(/not empty/) });
    expect(() => applySeed("nope", fresh, root)).toThrow(/No seed "nope". Seeds: office-a/);
  });

  it("ships the fresh and practice-office seeds", () => {
    const names = listSeeds().map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["fresh", "practice-office"]));
  });
});
