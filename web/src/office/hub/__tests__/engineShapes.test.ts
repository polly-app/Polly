// The tablet reads the agent engine's wire shapes (and still reads its own).

import { describe, expect, it } from "vitest";
import { readApproval, readEvent, readMessage } from "../engineShapes";

describe("the engine's shapes, as the tablet reads them", () => {
  it("reads an approval with ACP option kinds and a `ts`", () => {
    const a = readApproval({
      id: "ap-1",
      agentId: "agent-1",
      title: "Run a command",
      detail: "ls",
      ts: 12,
      options: [
        { id: "y", label: "Allow", kind: "allow_once" },
        { id: "n", label: "Deny", kind: "reject_once" },
      ],
    });
    expect(a.kind).toBe("approval");
    expect(a.createdAt).toBe(12);
    expect(a.options.map((o) => o.kind)).toEqual(["allow", "deny"]);
  });

  it("reads a team sign-off, whose options already say allow and deny", () => {
    const a = readApproval({ id: "signoff-1", agentId: "lead", title: "Publish?", options: [{ id: "allow", label: "Approve", kind: "allow" }, { id: "deny", label: "Reject", kind: "deny" }] });
    expect(a.options.map((o) => o.kind)).toEqual(["allow", "deny"]);
  });

  it("reads a stored message", () => {
    expect(readMessage("agent-1", { id: "m1", role: "agent", text: "Hi", streaming: true, ts: 1 })).toEqual({ id: "m1", agentId: "agent-1", role: "agent", text: "Hi", done: false });
  });

  it("reads a message chunk from `delta`", () => {
    const e = readEvent({ type: "agent.message", agentId: "a", message: { id: "m1", role: "agent", text: "Hello there", streaming: true }, messageId: "m1", role: "agent", delta: " there", done: false });
    expect(e).toEqual({ type: "agent.message", agentId: "a", messageId: "m1", role: "agent", text: " there", done: false });
  });

  it("reads removals and resolutions by either id name", () => {
    expect(readEvent({ type: "agent.removed", id: "a" })).toEqual({ type: "agent.removed", agentId: "a" });
    expect(readEvent({ type: "agent.cleared", agentId: "a" })).toEqual({ type: "agent.cleared", agentId: "a" });
    expect(readEvent({ type: "approval.resolved", id: "ap", decision: "allow" })).toEqual({ type: "approval.resolved", approvalId: "ap", decision: "allow" });
  });

  it("reads an activity's title and skips events it does not use", () => {
    expect(readEvent({ type: "agent.activity", agentId: "a", activity: { title: "Reading files" } })).toEqual({ type: "agent.activity", agentId: "a", text: "Reading files" });
    expect(readEvent({ type: "hello", agents: [] })).toBeNull();
    expect(readEvent({ type: "team.created" })).toBeNull();
  });
});
