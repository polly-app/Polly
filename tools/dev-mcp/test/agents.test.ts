// Turn folding from /ws events recorded live on the practice harness (test/fixtures/ws-practice-*.json,
// recorded with agent_events raw). No network.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agentOf, diffCounts, stepOf, TurnFolder, type WsEvent } from "../src/agents/turn.ts";

type Fixture = { agentId: string; messageId: string; initialState: string; events: WsEvent[] };
const load = (name: string): Fixture => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

function fold(f: Fixture, opts: { cancel?: boolean; startFirst?: boolean } = {}) {
  const folder = new TurnFolder(f.agentId, f.initialState);
  if (opts.cancel) folder.cancelled();
  if (opts.startFirst) folder.start(f.messageId);
  for (const e of f.events) folder.push(e);
  if (!opts.startFirst) folder.start(f.messageId);
  return folder;
}

const user = (agentId: string, id: string): WsEvent => ({ type: "agent.message", agentId, message: { id, role: "user", text: "hi" } });
const agentSays = (agentId: string, id: string, text: string): WsEvent => ({ type: "agent.message", agentId, message: { id, role: "agent", text } });
const state = (id: string, s: string, stateDetail = ""): WsEvent => ({ type: "agent.updated", agent: { id, state: s, stateDetail } });

describe("turn folding (recorded practice turns)", () => {
  it("a plain reply: the reply, the thought step, ended done", () => {
    const f = load("ws-practice-reply");
    const turn = fold(f).result();
    expect(turn.ended).toBe("done");
    expect(turn.state).toBe("idle");
    expect(turn.messageId).toBe(f.messageId);
    expect(turn.reply).toBe("I am the practice agent, so I only act things out. You said: Hello there, who are you?");
    expect(turn.steps.map((s) => [s.kind, s.title, s.status])).toEqual([["thought", "Thinking", "done"]]);
    expect(turn.approvals).toEqual([]);
  });

  it("events pushed before start() are replayed, the same as after", () => {
    const f = load("ws-practice-reply");
    expect(fold(f).result()).toEqual(fold(f, { startFirst: true }).result());
  });

  it("a write: plan, a permission raised and allowed, an edit with +/- counts", () => {
    const f = load("ws-practice-write");
    const folder = new TurnFolder(f.agentId, f.initialState);
    folder.start(f.messageId);
    const at = f.events.findIndex((e) => e.type === "approval.requested");
    for (const e of f.events.slice(0, at + 1)) folder.push(e);
    // Waiting on the approval: agent_send returns here.
    expect(folder.waiting).toBe(true);
    expect(folder.done).toBe(false);
    const mid = folder.result();
    expect(mid.ended).toBeUndefined();
    expect(mid.approvals).toMatchObject([{ kind: "permission", title: "Write notes-1.md", status: "pending" }]);
    expect(mid.approvals[0].options.map((o) => o.id)).toEqual(["allow", "reject"]);

    for (const e of f.events.slice(at + 1)) folder.push(e);
    const turn = folder.result();
    expect(turn.ended).toBe("done");
    expect(turn.reply).toBe("I will write that down in a file.\n\nDone. I wrote notes-1.md in my folder.");
    expect(turn.plan).toEqual([
      { content: "Ask before writing", status: "completed" },
      { content: "Write notes-1.md", status: "completed" },
      { content: "Report back", status: "completed" },
    ]);
    const edit = turn.steps.find((s) => s.kind === "tool")!;
    expect(edit).toMatchObject({ title: "Write notes-1.md", status: "done", tool: "edit", added: 3, removed: 0 });
    expect(edit.files?.[0]).toMatch(/notes-1\.md$/);
    expect(turn.approvals[0].status).toBe("allow");
  });

  it("answered() clears a pending approval before the backend's event comes", () => {
    const f = load("ws-practice-write");
    const folder = new TurnFolder(f.agentId);
    folder.start(f.messageId);
    for (const e of f.events.slice(0, f.events.findIndex((e) => e.type === "approval.requested") + 1)) folder.push(e);
    const id = folder.result().approvals[0].id;
    folder.answered(id, "allow");
    expect(folder.waiting).toBe(false);
  });

  it("a slow turn: ended cancelled when agent_cancel was called, done when not", () => {
    const f = load("ws-practice-cancel");
    const turn = fold(f, { cancel: true }).result();
    expect(turn.ended).toBe("cancelled");
    expect(turn.reply).toBe("This will take a while. Press stop when you have seen enough.");
    expect(fold(f).result().ended).toBe("done");
  });

  it("leaves out other agents, and what came before its own message", () => {
    const f = load("ws-practice-reply");
    const noise: WsEvent[] = [agentSays(f.agentId, "msg-old", "an earlier reply"), state(f.agentId, "idle"), agentSays("agent-other", "msg-x", "not me"), state("agent-other", "working")];
    const folder = new TurnFolder(f.agentId);
    folder.start(f.messageId);
    for (const e of [...noise, ...f.events.slice(0, 3), ...noise.slice(2), ...f.events.slice(3)]) folder.push(e);
    expect(folder.result().reply).toBe("I am the practice agent, so I only act things out. You said: Hello there, who are you?");
  });
});

describe("turn folding (shapes the recordings do not cover)", () => {
  const A = "agent-1";

  it("a message queued behind a running turn folds only its own turn", () => {
    const folder = new TurnFolder(A, "working");
    folder.start("msg-mine");
    const events: WsEvent[] = [
      user(A, "msg-mine"),
      agentSays(A, "m-prev", "the previous turn's words"),
      state(A, "needs_you"),
      state(A, "working"), // the previous turn's approval answered: not our start
      state(A, "idle"), // the previous turn ends
      state(A, "working"), // ours starts
      agentSays(A, "m-ours", "mine"),
      state(A, "idle"),
    ];
    const ended = events.map((e) => folder.push(e));
    expect(ended.at(-1)).toBe(true);
    expect(ended.slice(0, -1).every((x) => !x)).toBe(true);
    expect(folder.result().reply).toBe("mine");
  });

  it("a stuck turn ends done with the reason as error", () => {
    const folder = new TurnFolder(A);
    folder.start("m1");
    for (const e of [user(A, "m1"), state(A, "working"), state(A, "stuck", "Claude Code is not signed in.")]) folder.push(e);
    expect(folder.result()).toMatchObject({ ended: "done", state: "stuck", error: "Claude Code is not signed in." });
  });

  it("a wait that gives up says timeout and keeps what it has", () => {
    const folder = new TurnFolder(A);
    folder.start("m1");
    for (const e of [user(A, "m1"), state(A, "working"), agentSays(A, "r", "half")]) folder.push(e);
    expect(folder.result().ended).toBeUndefined();
    expect(folder.result(true)).toMatchObject({ ended: "timeout", state: "working", reply: "half" });
  });

  it("start(null) folds the turn after the next user message (an answered ask)", () => {
    const folder = new TurnFolder(A);
    folder.start(null);
    for (const e of [user(A, "m-answer"), state(A, "working"), agentSays(A, "r", "thanks"), state(A, "idle")]) folder.push(e);
    expect(folder.result()).toMatchObject({ messageId: "m-answer", reply: "thanks", ended: "done" });
  });

  it("a question card and its answer", () => {
    const folder = new TurnFolder(A);
    folder.start("m1");
    const card = { type: "choice", title: "Which one?", options: ["A", "B"], askId: "uiask-1" };
    for (const e of [
      user(A, "m1"),
      state(A, "working"),
      { type: "agent.activity", agentId: A, activity: { id: "card-1", kind: "card", title: "Which one?", status: "done", card } },
      { type: "approval.requested", approval: { id: "uiask-1", agentId: A, kind: "question", title: "Which one?", options: [], card } },
      { type: "approval.resolved", id: "uiask-1", agentId: A, decision: "answer" },
    ])
      folder.push(e);
    const turn = folder.result();
    expect(turn.steps[0]).toMatchObject({ kind: "card", card: { type: "choice", askId: "uiask-1", options: ["A", "B"] } });
    expect(turn.approvals[0]).toMatchObject({ kind: "question", status: "answer" });
  });

  it("agentOf finds the agent in each event shape", () => {
    expect(agentOf({ type: "agent.message", agentId: "a" })).toBe("a");
    expect(agentOf({ type: "agent.updated", agent: { id: "b" } })).toBe("b");
    expect(agentOf({ type: "approval.requested", approval: { id: "apr-1", agentId: "c" } })).toBe("c");
    expect(agentOf({ type: "hello", agents: [] })).toBeNull();
  });
});

describe("steps", () => {
  it("clip a big body to its last 14 lines", () => {
    const output = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n");
    const s = stepOf({ id: "t", kind: "tool", title: "Run tests", status: "done", tool: "execute", command: "pnpm test", output });
    expect(s.clipped).toBe(true);
    expect(s.body!.split("\n")).toHaveLength(14);
    expect(s.body!.split("\n").at(-1)).toBe("line 40");
    const small = stepOf({ id: "t", kind: "tool", title: "ls", status: "done", command: "ls", output: "a\nb" });
    expect(small).toMatchObject({ body: "$ ls\na\nb" });
    expect(small.clipped).toBeUndefined();
  });

  it("count an edit's lines as the chat does", () => {
    expect(diffCounts(null, "a\nb\nc\n")).toEqual({ added: 3, removed: 0 });
    expect(diffCounts("a\nb\nc", "a\nB\nc\nd")).toEqual({ added: 2, removed: 1 });
    expect(diffCounts("same", "same")).toEqual({ added: 0, removed: 0 });
    const s = stepOf({ id: "e", kind: "tool", title: "Edit", diffs: [{ path: "x.ts", old: "1\n2", new: "1\n3" }, { path: "y.ts", old: null, new: "z" }] });
    expect(s).toMatchObject({ added: 2, removed: 1, files: ["x.ts", "y.ts"] });
  });
});
