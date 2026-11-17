import { describe, expect, it } from "vitest";
import { EMPTY_COMPUTERS, loginToOpen, mergeComputer, reduce } from "../computerState";
import type { Computer, ComputerAction } from "../types";

const computer = (agentId: string, patch: Partial<Computer> = {}): Computer => ({
  agentId,
  state: "running",
  control: "agent",
  lastError: "",
  lastActions: [],
  available: true,
  pretend: true,
  network: "default",
  allowDomains: [],
  autoStopMinutes: 15,
  idleSeconds: 120,
  controlSince: null,
  loginAsk: null,
  ...patch,
});
const action = (id: string, status: ComputerAction["status"] = "running"): ComputerAction => ({ id, ts: 1, by: "agent", tool: "browser_open", text: "Opened example.com", status });

describe("computer events", () => {
  it("keeps the latest state of each computer", () => {
    let s = reduce(EMPTY_COMPUTERS, { type: "computer.state", agentId: "a", computer: computer("a", { state: "starting" }) });
    s = reduce(s, { type: "computer.state", agentId: "b", computer: computer("b") });
    s = reduce(s, { type: "computer.state", agentId: "a", computer: computer("a", { control: "user" }) });
    expect(Object.keys(s.computers)).toEqual(["a", "b"]);
    expect(s.computers.a).toMatchObject({ state: "running", control: "user" });
  });

  it("adds an action and updates it when it finishes", () => {
    let s = reduce(EMPTY_COMPUTERS, { type: "computer.state", agentId: "a", computer: computer("a") });
    s = reduce(s, { type: "computer.action", agentId: "a", action: action("x") });
    s = reduce(s, { type: "computer.action", agentId: "a", action: action("x", "done") });
    expect(s.computers.a.lastActions).toEqual([action("x", "done")]);
    // An action for a computer the page has not heard of is not invented.
    expect(reduce(s, { type: "computer.action", agentId: "zed", action: action("y") })).toBe(s);
  });

  it("forgets the computer of a removed agent and ignores everything else", () => {
    const s = reduce(EMPTY_COMPUTERS, { type: "computer.state", agentId: "a", computer: computer("a") });
    expect(reduce(s, { type: "agent.removed", id: "a" }).computers).toEqual({});
    expect(reduce(s, { type: "agent.removed", agentId: "other" })).toBe(s);
    expect(reduce(s, { type: "team.created" })).toBe(s);
  });

  it("opens the computer only for a login ask answered with Open computer", () => {
    expect(loginToOpen({ type: "approval.resolved", id: "login-1", agentId: "a", decision: "open_computer" })).toBe("a");
    expect(loginToOpen({ type: "approval.resolved", approvalId: "login-1", agentId: "a", decision: "not_now" })).toBeNull();
    expect(loginToOpen({ type: "approval.resolved", id: "signoff-1", agentId: "a", decision: "open_computer" })).toBeNull();
    expect(loginToOpen({ type: "computer.state", agentId: "a" })).toBeNull();
  });
});

describe("an HTTP reply merged into the page's state", () => {
  it("never sets back an action the page saw finish, and keeps actions only the page has", () => {
    const current = computer("a", {
      control: "agent",
      lastActions: [
        { ...action("ask", "done"), ts: 1 },
        { ...action("handed", "done"), ts: 3 },
      ],
    });
    const reply = computer("a", { control: "agent", lastActions: [{ ...action("ask", "running"), ts: 1 }] });
    const merged = mergeComputer(current, reply);
    expect(merged.lastActions.map((a) => [a.id, a.status])).toEqual([
      ["ask", "done"],
      ["handed", "done"],
    ]);
    // A newer status in the reply still wins, and so does the rest of the reply.
    expect(mergeComputer(computer("a", { lastActions: [action("x", "running")] }), computer("a", { state: "stopped", lastActions: [action("x", "done")] }))).toMatchObject({
      state: "stopped",
      lastActions: [{ id: "x", status: "done" }],
    });
    expect(mergeComputer(undefined, reply)).toBe(reply);
  });
});
