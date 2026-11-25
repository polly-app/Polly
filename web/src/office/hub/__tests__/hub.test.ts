import { describe, expect, it } from "vitest";
import type { Agent, Approval } from "../contract";
import { hubKey, type HubKeyInput } from "../hubKeys";
import { applyEvent, applySnapshot, EMPTY_HUB, setHistory, sortPeople } from "../hubState";
import { createDownsampler, pcm16ToFloat } from "../voice/pcm";
import { nearestSeat, pickVoiceTarget } from "../voice/voiceTarget";

const agent = (id: string, patch: Partial<Agent> = {}): Agent => ({
  id,
  name: id,
  appearance: "",
  harness: "kiro",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state: "idle",
  currentTask: "",
  ...patch,
});
const approval = (id: string, agentId: string, createdAt: number): Approval => ({ id, agentId, kind: "approval", title: id, detail: "", options: [], createdAt });

const key = (code: string, patch: Partial<HubKeyInput> = {}) =>
  hubKey({ code, modified: false, alt: false, editable: false, open: false, tab: "people", chatOpen: false, nearDesk: false, ...patch });

describe("tablet keys", () => {
  it("Tab opens from anywhere and closes again; Esc closes", () => {
    expect(key("Tab").action).toEqual({ kind: "open" });
    expect(key("Tab", { open: true }).action).toEqual({ kind: "close" });
    expect(key("Escape", { open: true }).action).toEqual({ kind: "close" });
    // Esc closes even from a text field.
    expect(key("Escape", { open: true, editable: true, tab: "chief" }).action).toEqual({ kind: "close" });
  });

  it("Esc leaves an agent's chat before it closes the tablet", () => {
    expect(key("Escape", { open: true, chatOpen: true }).action).toEqual({ kind: "back" });
  });

  it("does nothing while closed except its own keys, and never steals Cmd or Ctrl", () => {
    for (const code of ["KeyW", "KeyC", "KeyH", "Space", "Escape", "Digit1"]) expect(key(code)).toEqual({ handled: false, action: null });
    expect(key("Tab", { modified: true }).handled).toBe(false);
    expect(key("Tab", { editable: true }).handled).toBe(false);
  });

  it("E opens only next to the desk tablet", () => {
    expect(key("KeyE").handled).toBe(false);
    expect(key("KeyE", { nearDesk: true }).action).toEqual({ kind: "open" });
  });

  it("numbers switch tabs, but not while typing; Option+number always does", () => {
    expect(key("Digit1", { open: true }).action).toEqual({ kind: "tab", tab: "home" });
    expect(key("Digit3", { open: true }).action).toEqual({ kind: "tab", tab: "needs" });
    expect(key("Digit6", { open: true }).action).toEqual({ kind: "tab", tab: "market" });
    expect(key("Digit7", { open: true }).action).toEqual({ kind: "tab", tab: "settings" });
    expect(key("Digit2", { open: true, editable: true }).handled).toBe(false);
    expect(key("Digit4", { open: true, editable: true, alt: true }).action).toEqual({ kind: "tab", tab: "chief" });
    expect(key("Digit8", { open: true }).action).toEqual({ kind: "tab", tab: "meetings" });
    // Digits past the last tab do nothing.
    expect(key("Digit9", { open: true })).toEqual({ handled: false, action: null });
    expect(key("Digit0", { open: true, alt: true })).toEqual({ handled: false, action: null });
  });

  it("Needs you is answerable with the keyboard alone", () => {
    const needs = { open: true, tab: "needs" as const };
    expect(key("ArrowDown", needs).action).toEqual({ kind: "need", move: 1 });
    expect(key("ArrowUp", needs).action).toEqual({ kind: "need", move: -1 });
    expect(key("KeyA", needs).action).toEqual({ kind: "pick", which: "allow" });
    expect(key("KeyD", needs).action).toEqual({ kind: "pick", which: "deny" });
    expect(key("ArrowRight", needs).action).toEqual({ kind: "option", move: 1 });
    expect(key("Enter", needs).action).toEqual({ kind: "pick", which: "focused" });
    // In a question's answer box, letters and Enter belong to the box; Up and Down still move on.
    expect(key("KeyA", { ...needs, editable: true }).handled).toBe(false);
    expect(key("Enter", { ...needs, editable: true }).handled).toBe(false);
    expect(key("ArrowDown", { ...needs, editable: true }).action).toEqual({ kind: "need", move: 1 });
  });

  it("T talks, open or closed, but not while typing", () => {
    expect(key("KeyT").action).toEqual({ kind: "talk" });
    expect(key("KeyT", { open: true, tab: "chief" }).action).toEqual({ kind: "talk" });
    expect(key("KeyT", { open: true, tab: "chief", editable: true }).handled).toBe(false);
  });
});

describe("tablet data", () => {
  it("sorts those who need the user first, then stuck, working, idle, offline", () => {
    const people = sortPeople([
      agent("idle-b"),
      agent("off", { state: "offline" }),
      agent("work", { state: "working" }),
      agent("chief", { role: "chief" }),
      agent("stuck", { state: "stuck" }),
      agent("needs", { state: "needs_you" }),
      agent("idle-a"),
    ]);
    expect(people.map((a) => a.id)).toEqual(["needs", "stuck", "work", "chief", "idle-a", "idle-b", "off"]);
  });

  it("puts whoever the user talked with last first within a state, and a new message moves them up", () => {
    let d = applySnapshot(EMPTY_HUB, {
      agents: [agent("ann"), agent("bo", { lastChatAt: 100 }), agent("cy", { lastChatAt: 200 }), agent("dee", { state: "working" })],
      approvals: [],
    });
    expect(sortPeople(d.agents).map((a) => a.id)).toEqual(["dee", "cy", "bo", "ann"]);
    d = applyEvent(d, { type: "agent.message", agentId: "ann", messageId: "m1", role: "user", text: "hi", done: true });
    expect(sortPeople(d.agents).map((a) => a.id)).toEqual(["dee", "ann", "cy", "bo"]);
    // Later chunks of the same message leave the time alone.
    const at = d.agents.find((a) => a.id === "ann")!.lastChatAt;
    d = applyEvent(d, { type: "agent.message", agentId: "ann", messageId: "m1", role: "user", text: "!", done: true });
    expect(d.agents.find((a) => a.id === "ann")!.lastChatAt).toBe(at);
  });

  it("follows agent events", () => {
    let d = applySnapshot(EMPTY_HUB, { agents: [agent("a")], approvals: [] });
    d = applyEvent(d, { type: "agent.created", agent: agent("b") });
    d = applyEvent(d, { type: "agent.updated", agent: agent("a", { state: "working", currentTask: "x" }) });
    expect(d.agents.map((a) => `${a.id}:${a.state}`)).toEqual(["a:working", "b:idle"]);
    d = applyEvent(d, { type: "approval.requested", approval: approval("p1", "b", 2) });
    d = applyEvent(d, { type: "approval.requested", approval: approval("p0", "a", 1) });
    d = applyEvent(d, { type: "approval.requested", approval: approval("p0", "a", 1) });
    expect(d.approvals.map((a) => a.id)).toEqual(["p0", "p1"]);
    d = applyEvent(d, { type: "approval.resolved", approvalId: "p0", decision: "allow" });
    expect(d.approvals.map((a) => a.id)).toEqual(["p1"]);
    d = applyEvent(d, { type: "agent.removed", agentId: "b" });
    expect(d.agents.map((a) => a.id)).toEqual(["a"]);
    expect(d.approvals).toEqual([]);
  });

  it("joins the chunks of a streamed message and keeps them when history loads late", () => {
    let d = EMPTY_HUB;
    const chunk = (text: string, done = false) => ({ type: "agent.message" as const, agentId: "a", messageId: "m2", role: "agent" as const, text, done });
    d = applyEvent(d, chunk("Hel"));
    d = applyEvent(d, chunk("lo"));
    d = applyEvent(d, chunk("", true));
    expect(d.messages.a).toEqual([{ id: "m2", agentId: "a", role: "agent", text: "Hello", done: true }]);
    d = setHistory(d, "a", [{ id: "m1", agentId: "a", role: "user", text: "hi", done: true }]);
    expect(d.messages.a.map((m) => m.id)).toEqual(["m1", "m2"]);
    d = setHistory(d, "a", [
      { id: "m1", agentId: "a", role: "user", text: "hi", done: true },
      { id: "m2", agentId: "a", role: "agent", text: "Hello", done: true },
    ]);
    expect(d.messages.a.map((m) => m.id)).toEqual(["m1", "m2"]);
  });
});

describe("voice", () => {
  it("talks to the open chat, else the agent you stand at, else the Chief", () => {
    const base = { open: false, tab: "people" as const, chatAgentId: null, chiefId: "chief", nearAgentId: null };
    expect(pickVoiceTarget(base)).toBe("chief");
    expect(pickVoiceTarget({ ...base, nearAgentId: "ava" })).toBe("ava");
    expect(pickVoiceTarget({ ...base, open: true, chatAgentId: "ben", nearAgentId: "ava" })).toBe("ben");
    expect(pickVoiceTarget({ ...base, open: true, tab: "chief", nearAgentId: "ava" })).toBe("chief");
    // The tablet open on another tab: the Chief, not whoever is nearby behind the screen.
    expect(pickVoiceTarget({ ...base, open: true, tab: "needs", nearAgentId: "ava" })).toBe("chief");
    expect(pickVoiceTarget({ ...base, chiefId: null })).toBeNull();
  });

  it("finds the nearest seat within reach", () => {
    const seats = [
      { agentId: "ava", x: 0, z: 0 },
      { agentId: "ben", x: 4, z: 0 },
    ];
    expect(nearestSeat(1, 0, seats)).toBe("ava");
    expect(nearestSeat(3, 0, seats)).toBe("ben");
    expect(nearestSeat(20, 20, seats)).toBeNull();
  });

  it("downsamples 48 kHz to 16 kHz without losing or adding samples across chunks", () => {
    const down = createDownsampler(48000, 16000);
    const total = [100, 37, 480, 1, 2, 300].reduce((n, size) => n + down(new Float32Array(size).fill(0.5)).length, 0);
    expect(total).toBe(Math.ceil((100 + 37 + 480 + 1 + 2 + 300) / 3));
    const loud = createDownsampler(16000, 16000)(Float32Array.from([2, -2, 0.5]));
    expect([...loud]).toEqual([32767, -32768, 16384]);
  });

  it("reads 16-bit PCM", () => {
    const bytes = new Int16Array([0, 16384, -32768]).buffer;
    expect([...pcm16ToFloat(bytes)]).toEqual([0, 0.5, -1]);
  });
});

describe("clearing a chat", () => {
  it("empties that agent's messages, activity line and asks, and leaves the others", () => {
    let d = applySnapshot(EMPTY_HUB, { agents: [agent("a"), agent("b")], approvals: [approval("p", "a", 1), approval("q", "b", 2)] });
    d = applyEvent(d, { type: "agent.message", agentId: "a", messageId: "m1", role: "user", text: "hi", done: true });
    d = applyEvent(d, { type: "agent.message", agentId: "b", messageId: "m2", role: "user", text: "yo", done: true });
    d = applyEvent(d, { type: "agent.activity", agentId: "a", text: "Reading" });
    d = applyEvent(d, { type: "agent.cleared", agentId: "a" });
    expect(d.messages.a).toEqual([]);
    expect(d.messages.b).toHaveLength(1);
    expect(d.activity.a).toBeUndefined();
    expect(d.approvals.map((x) => x.id)).toEqual(["q"]);
    expect(d.agents).toHaveLength(2);
  });
});
