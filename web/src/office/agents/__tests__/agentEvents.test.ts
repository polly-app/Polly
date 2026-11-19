import { describe, expect, it } from "vitest";
import { applyEvent, applyTranscript, filesOf, INITIAL_STATE, timeline } from "../agentEvents";
import type { Activity, AgentRecord, Approval, ChatMessage } from "../types";

const agent = (id: string, over: Partial<AgentRecord> = {}): AgentRecord => ({
  id,
  name: id,
  appearance: "",
  harness: "practice",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state: "idle",
  currentTask: "",
  ...over,
});
const msg = (id: string, text: string, ts: number, streaming = false): ChatMessage => ({ id, role: "agent", text, streaming, ts });
const act = (id: string, ts: number, over: Partial<Activity> = {}): Activity => ({ id, kind: "tool", title: id, status: "running", detail: "", files: [], ts, ...over });
const approval = (id: string, agentId: string): Approval => ({ id, agentId, title: "Write", detail: "", options: [], ts: 1 });

describe("applyEvent", () => {
  it("takes the staff from hello and marks the store connected", () => {
    const s = applyEvent(INITIAL_STATE, { type: "hello", agents: [agent("a")], approvals: [approval("p", "a")] });
    expect(s.connection).toBe("connected");
    expect(s.everConnected).toBe(true);
    expect(s.agents.map((a) => a.id)).toEqual(["a"]);
    expect(s.approvals).toHaveLength(1);
  });

  it("creates, updates and removes agents", () => {
    let s = applyEvent(INITIAL_STATE, { type: "agent.created", agent: agent("a") });
    s = applyEvent(s, { type: "agent.updated", agent: agent("a", { state: "working", currentTask: "tea" }) });
    expect(s.agents).toHaveLength(1);
    expect(s.agents[0].state).toBe("working");
    s = applyEvent(s, { type: "agent.message", agentId: "a", message: msg("m", "hi", 1) });
    s = applyEvent(s, { type: "approval.requested", approval: approval("p", "a") });
    s = applyEvent(s, { type: "agent.removed", id: "a" });
    expect(s.agents).toEqual([]);
    expect(s.approvals).toEqual([]);
    expect(s.conversations.a).toBeUndefined();
  });

  it("upserts a streaming message by id", () => {
    let s = applyEvent(INITIAL_STATE, { type: "agent.message", agentId: "a", message: msg("m", "He", 1, true) });
    s = applyEvent(s, { type: "agent.message", agentId: "a", message: msg("m", "Hello", 1, false) });
    expect(s.conversations.a.messages).toEqual([msg("m", "Hello", 1, false)]);
  });

  it("adds and resolves approvals", () => {
    let s = applyEvent(INITIAL_STATE, { type: "approval.requested", approval: approval("p", "a") });
    s = applyEvent(s, { type: "approval.resolved", id: "p", agentId: "a", decision: "allow" });
    expect(s.approvals).toEqual([]);
  });

  it("ignores events it does not know", () => {
    expect(applyEvent(INITIAL_STATE, { type: "team.created" })).toBe(INITIAL_STATE);
  });
});

describe("conversations", () => {
  it("merges a fetched transcript under what arrived live", () => {
    let s = applyEvent(INITIAL_STATE, { type: "agent.message", agentId: "a", message: msg("m2", "live", 2) });
    s = applyTranscript(s, "a", { messages: [msg("m1", "old", 1), msg("m2", "stale", 2)], activities: [], files: [], approvals: [] });
    expect(s.conversations.a.loaded).toBe(true);
    expect(s.conversations.a.messages.map((m) => m.text)).toEqual(["old", "live"]);
  });

  it("orders the timeline by time and lists only files of finished steps", () => {
    const c = {
      loaded: true,
      messages: [msg("m1", "a", 1), msg("m2", "b", 3)],
      activities: [act("t1", 2, { status: "done", files: ["/w/a.md"] }), act("t2", 4, { status: "failed", files: ["/w/b.md"] })],
    };
    expect(timeline(c).map((i) => (i.kind === "message" ? i.message.id : i.activity.id))).toEqual(["m1", "t1", "m2", "t2"]);
    expect(filesOf(c)).toEqual(["/w/a.md"]);
  });
});

describe("agent.cleared", () => {
  it("leaves an empty, loaded conversation and drops the agent's approvals", () => {
    let s = applyEvent(INITIAL_STATE, { type: "agent.created", agent: agent("a") });
    s = applyEvent(s, { type: "agent.message", agentId: "a", message: msg("m", "hi", 1) });
    s = applyEvent(s, { type: "agent.activity", agentId: "a", activity: act("t", 2) });
    s = applyEvent(s, { type: "approval.requested", approval: approval("p", "a") });
    s = applyEvent(s, { type: "agent.cleared", agentId: "a" });
    expect(s.conversations.a).toEqual({ messages: [], activities: [], loaded: true });
    expect(s.approvals).toEqual([]);
    expect(s.agents).toHaveLength(1);
  });
});

describe("agent.options", () => {
  it("keeps each agent's harness settings as reported", () => {
    const options = [{ id: "model", name: "Model", description: "", category: "model", kind: "select" as const, value: "a", choices: [{ value: "a", name: "A", description: "", group: "" }] }];
    let s = applyEvent(INITIAL_STATE, { type: "agent.options", agentId: "x", options });
    expect(s.options.x[0].value).toBe("a");
    s = applyEvent(s, { type: "agent.options", agentId: "x", options: [] });
    expect(s.options.x).toEqual([]);
  });
});

describe("agent.options with nothing known", () => {
  it("forgets the agent's settings", () => {
    let s = applyEvent(INITIAL_STATE, { type: "agent.options", agentId: "x", options: [] });
    expect(s.options.x).toEqual([]);
    s = applyEvent(s, { type: "agent.options", agentId: "x", options: null });
    expect(s.options.x).toBeUndefined();
  });
});
