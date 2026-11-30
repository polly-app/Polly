import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkTable } from "../src/agents/acpCheck.ts";
import { readTap, replaySteps, summarize, tapFiles, type TapLine } from "../src/agents/acpLog.ts";
import { ScriptSteps, scriptName } from "../src/agents/script.ts";
import { OfficeTrace } from "../src/agents/trace.ts";

const up = (sessionUpdate: string, extra: Record<string, unknown>): TapLine => ({ t: 1, dir: "out", msg: { jsonrpc: "2.0", method: "session/update", params: { sessionId: "s", update: { sessionUpdate, ...extra } } } });
const text = (t: string) => ({ content: { type: "text", text: t } });

const TAP: TapLine[] = [
  { t: 1, dir: "start", msg: { pid: 10, child: 11, agentId: "agent-1", harness: "claude-code", command: "claude-code-acp" } },
  { t: 1, dir: "in", msg: { jsonrpc: "2.0", id: 0, method: "initialize", params: {} } },
  { t: 1, dir: "in", msg: { jsonrpc: "2.0", id: 2, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "first" }] } } },
  up("agent_message_chunk", text("old turn")),
  { t: 1, dir: "out", msg: { jsonrpc: "2.0", id: 2, result: { stopReason: "end_turn" } } },
  { t: 2, dir: "in", msg: { jsonrpc: "2.0", id: 3, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "The user says: fix the bug" }] } } },
  up("agent_thought_chunk", text("Look at ")),
  up("agent_thought_chunk", text("the file.")),
  up("plan", { entries: [{ content: "Fix it", status: "in_progress", priority: "high" }] }),
  up("tool_call", { toolCallId: "t1", title: "Read a.ts", kind: "read", status: "pending" }),
  up("tool_call_update", { toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: "line 1" } }] }),
  { t: 2, dir: "out", msg: { jsonrpc: "2.0", id: 5, method: "session/request_permission", params: { sessionId: "s", toolCall: { toolCallId: "t2", title: "Edit a.ts" }, options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Deny", kind: "reject_once" }] } } },
  up("tool_call_update", { toolCallId: "t2", title: "Edit a.ts", kind: "edit", status: "completed", content: [{ type: "diff", path: "/w/a.ts", oldText: "a", newText: "b" }] }),
  up("agent_message_chunk", text("Fixed ")),
  up("agent_message_chunk", text("it.")),
  { t: 3, dir: "out", msg: { jsonrpc: "2.0", id: 3, result: { stopReason: "max_tokens" } } },
];

describe("acp tap", () => {
  it("reads files, newest first, with the start line's agent", () => {
    const dir = mkdtempSync(join(tmpdir(), "tap-"));
    writeFileSync(join(dir, "agent-1-claude-code-1.jsonl"), `${TAP.map((l) => JSON.stringify(l)).join("\n")}\n{cut`);
    const files = tapFiles(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ agentId: "agent-1", harness: "claude-code", child: 11, exited: null });
    expect(readTap(files[0].path)).toHaveLength(TAP.length);
  });

  it("summarizes lines in a few words", () => {
    expect(summarize(TAP[2]).what).toBe("session/prompt #2");
    expect(summarize(TAP[3])).toMatchObject({ what: "session/update agent_message_chunk", detail: "old turn" });
    expect(summarize(TAP[4]).what).toBe("result #2");
  });

  it("turns the last turn into practice steps", () => {
    const r = replaySteps(TAP);
    expect(r.prompt).toContain("fix the bug");
    expect(r.stopReason).toBe("max_tokens");
    expect(r.steps).toEqual([
      { think: "Look at the file." },
      { plan: [{ content: "Fix it", status: "in_progress" }] },
      { tool: { title: "Read a.ts", kind: "read", status: "completed", output: "line 1\n" } },
      { permission: { title: "Edit a.ts", options: [{ id: "ok", name: "Allow", kind: "allow_once" }, { id: "no", name: "Deny", kind: "reject_once" }], onDeny: "stop", diff: { path: "/w/a.ts", old: "a", new: "b" } } },
      { say: "Fixed it." },
      { stop: "max_tokens" },
    ]);
    expect(ScriptSteps.safeParse(r.steps).success).toBe(true);
    expect(replaySteps(TAP, 1).steps).toEqual([{ say: "old turn" }]);
    expect(() => replaySteps(TAP, 5)).toThrow(/No turn 5/);
  });

  it("a harness that died mid-turn replays as a crash", () => {
    const died = [...TAP.slice(0, 8), { t: 3, dir: "exit", msg: { code: -9 } } as TapLine];
    expect(replaySteps(died).steps.at(-1)).toEqual({ crash: 1 });
  });
});

describe("script steps", () => {
  it("names a wrong step", () => {
    expect(ScriptSteps.safeParse([{ say: "hi" }, { mcp: { server: "polly-chief", tool: "give_studio_work", args: { a: 1 } } }, { hang: true }]).success).toBe(true);
    expect(ScriptSteps.safeParse([{ sayy: "hi" }]).success).toBe(false);
    expect(ScriptSteps.safeParse([{ stop: "done" }]).success).toBe(false);
    expect(scriptName("../evil name.json")).toBe("evil_name");
  });
});

describe("office trace", () => {
  const agents = [
    { id: "chief", name: "Chief", role: "chief", state: "idle" },
    { id: "ui1", name: "Mia", role: "member", state: "idle" },
  ];
  const upd = (id: string, state: string) => ({ type: "agent.updated", agent: { id, name: id === "chief" ? "Chief" : "Mia", state } });
  const msg = (agentId: string, id: string, role: string, t: string, via = "") => ({ type: "agent.message", agentId, message: { id, role, text: t, via } });
  const act = (agentId: string, id: string, title: string, status: string) => ({ type: "agent.activity", agentId, activity: { id, kind: "tool", title, status } });

  it("credits a hand-off to the agent inside a tool step", () => {
    const tr = new OfficeTrace(agents, 0);
    tr.sentByUs("m1");
    tr.push(msg("chief", "m1", "user", "make a login screen"), 10);
    tr.push(upd("chief", "working"), 20);
    tr.push(act("chief", "a1", "give_studio_work", "running"), 30);
    tr.push(msg("ui1", "m2", "user", "job-1234abcd: a login screen"), 40);
    tr.push(upd("ui1", "working"), 50);
    tr.push(act("chief", "a1", "give_studio_work", "completed"), 60);
    tr.push(msg("chief", "r1", "agent", "Mia has it."), 70);
    tr.push(upd("chief", "idle"), 80);
    expect(tr.busy()).toEqual(["ui1"]);
    tr.push(upd("ui1", "idle"), 200);
    expect(tr.busy()).toEqual([]);
    expect(tr.handoffs).toEqual([{ from: "chief", fromName: "Chief", to: "ui1", toName: "Mia", tool: "give_studio_work", atMs: 40, text: "job-1234abcd: a login screen", how: "timing" }]);
    expect(tr.turns.map((t) => [t.name, t.startMs, t.endMs, t.steps])).toEqual([
      ["Chief", 10, 80, ["give_studio_work"]],
      ["Mia", 40, 200, []],
    ]);
    expect(tr.turns[0].reply).toBe("Mia has it.");
    expect(tr.tree("chief")).toBe('Chief (idle after 0.1 s)\n  -> Mia via "give_studio_work"\n    Mia (idle after 0.2 s)');
  });

  it("a message with via says where it came from, and approvals are kept", () => {
    const tr = new OfficeTrace(agents, 0);
    tr.push(msg("ui1", "m9", "user", "circled bug", "companion"), 5);
    tr.push({ type: "approval.requested", approval: { id: "ap1", agentId: "ui1", title: "Write x" } }, 6);
    expect(tr.handoffs[0]).toMatchObject({ from: "companion", how: "via" });
    expect(tr.pendingApprovals()).toHaveLength(1);
    tr.push({ type: "approval.resolved", id: "ap1", decision: "allow" }, 7);
    expect(tr.pendingApprovals()).toHaveLength(0);
  });
});

describe("harness check table", () => {
  it("lines harnesses up", () => {
    const t = checkTable([
      { harness: "practice", ok: true, installed: true, initializeMs: 80, sessionMs: 3, capabilities: { promptCapabilities: { image: true } }, authMethods: [], modes: [], options: [], cancel: { stopReason: "cancelled", ms: 1600 } },
      { harness: "codex", ok: false, installed: false, error: "codex-acp is not on the PATH" },
    ]);
    expect(t.split("\n")).toHaveLength(3);
    expect(t).toContain("cancelled 1600ms");
    expect(t).toMatch(/codex\s+no: codex-acp is not on the PATH/);
  });
});
