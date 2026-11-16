import { describe, expect, it } from "vitest";
import { createFakeTeams } from "../fake/fakeTeams";
import { boardTasks, createTeamsStore, EMPTY_TEAMS, reduce } from "../teamsStore";
import type { Proposal, TeamEvent } from "../types";
import { task, team } from "./fixtures";

const proposal = (over: Partial<Proposal> = {}): Proposal => ({ id: "p1", goal: "g", name: "n", members: [], deliverables: [], signoffs: [], status: "pending", teamId: null, createdAt: 0, ...over });

describe("teams store reducer", () => {
  it("keeps pending proposals and drops answered ones", () => {
    let s = reduce(EMPTY_TEAMS, { type: "team.proposed", proposal: proposal() });
    s = reduce(s, { type: "team.proposal_updated", proposal: proposal({ name: "edited" }) });
    expect(s.proposals.map((p) => p.name)).toEqual(["edited"]);
    expect(reduce(s, { type: "team.proposal_updated", proposal: proposal({ status: "approved" }) }).proposals).toEqual([]);
    expect(reduce(s, { type: "team.proposal_rejected", proposal: proposal({ status: "rejected" }) }).proposals).toEqual([]);
  });

  it("follows a team, its tasks and its agents, and forgets them all on dismissal", () => {
    const events: TeamEvent[] = [
      { type: "team.created", team: team() },
      { type: "agent.created", agent: { id: "a1", teamId: "team-1", state: "idle", currentTask: "" } },
      { type: "agent.created", agent: { id: "loner", teamId: null, state: "idle", currentTask: "" } },
      { type: "task.created", task: task("t1") },
      { type: "task.updated", task: task("t1", { status: "doing" }) },
      { type: "agent.updated", agent: { id: "a1", teamId: "team-1", state: "working", currentTask: "Task t1" } },
      { type: "team.message", message: { id: "m1", teamId: "team-1", fromId: "a0", toId: "a1", kind: "assignment", text: "x", at: 0 } },
      { type: "approval.requested", approval: { id: "s1", teamId: "team-1", agentId: "a0", title: "ok?", detail: "", decision: null } },
      { type: "team.updated", team: team({ status: "needs_you" }) },
    ];
    let s = events.reduce(reduce, EMPTY_TEAMS);
    expect(s.teams).toHaveLength(1);
    expect(s.teams[0].status).toBe("needs_you");
    expect(s.tasks.map((t) => t.status)).toEqual(["doing"]);
    expect(s.agents.a1.state).toBe("working");
    expect(s.agents.loner).toBeUndefined();
    expect(s.signoffs).toHaveLength(1);
    s = reduce(s, { type: "approval.resolved", id: s.signoffs[0].id, agentId: "a0", decision: "allow" });
    expect(s.signoffs).toEqual([]);
    s = reduce(s, { type: "team.dismissed", team: team() });
    expect([s.teams, s.tasks, s.messages, s.agents]).toEqual([[], [], [], {}]);
  });

  it("takes the agents of teams from the engine's hello and drops a removed one", () => {
    let s = reduce(EMPTY_TEAMS, { type: "hello", agents: [{ id: "a1", teamId: "team-1", state: "working", currentTask: "x" }, { id: "solo", teamId: null, state: "idle", currentTask: "" }] });
    expect(Object.keys(s.agents)).toEqual(["a1"]);
    s = reduce(s, { type: "agent.removed", id: "a1" });
    expect(s.agents).toEqual({});
  });

  it("ignores events it does not know and other approvals", () => {
    expect(reduce(EMPTY_TEAMS, { type: "pong" })).toBe(EMPTY_TEAMS);
    expect(reduce(EMPTY_TEAMS, { type: "team.created" } as TeamEvent)).toBe(EMPTY_TEAMS);
    const other = { id: "x", teamId: "", agentId: "a", title: "run rm?", detail: "", decision: null };
    expect(reduce(EMPTY_TEAMS, { type: "approval.requested", approval: other }).signoffs).toEqual([]);
  });

  it("shows only the tasks of the current goal on the board", () => {
    const s = { ...EMPTY_TEAMS, tasks: [task("old"), task("new", { round: 2 })] };
    expect(boardTasks(s, team({ round: 2 })).map((t) => t.id)).toEqual(["new"]);
  });
});

/** Runs timers by hand, earliest first. */
function fakeClock() {
  const queue: { at: number; fn: () => void }[] = [];
  let now = 0;
  return {
    set: (fn: () => void, ms: number) => void queue.push({ at: now + ms, fn }),
    run() {
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue.shift()!;
        now = next.at;
        next.fn();
      }
    },
  };
}

describe("the in-page fake", () => {
  it("plays a team from a goal to the hand-over, then frees the floor on dismissal", async () => {
    const clock = fakeClock();
    const api = createFakeTeams({ step: 10, setTimer: clock.set });
    const store = createTeamsStore();
    api.subscribe((e) => store.apply(e));

    const p = await api.propose("Research three competitors, write a comparison page and review it");
    expect(p.members.filter((m) => m.role === "lead")).toHaveLength(1);
    expect(store.get().proposals).toHaveLength(1);
    const made = await api.approve(p.id);
    expect(made.floor).toBe(2);
    expect(store.get().proposals).toEqual([]);
    expect(Object.keys(store.get().agents)).toHaveLength(made.people.length);
    clock.run();
    const t = store.get().teams[0];
    expect(t.status).toBe("delivered");
    expect(t.summary).not.toBe("");
    expect(store.get().tasks.every((x) => x.status === "done")).toBe(true);
    expect(store.get().tasks).toHaveLength(made.memberIds.length);

    const second = await api.approve((await api.propose("Design a logo")).id);
    expect(second.floor).toBe(3);
    await api.dismiss(t.id);
    expect(store.get().teams.map((x) => x.id)).toEqual([second.id]);
    expect((await api.approve((await api.propose("Audit the docs")).id)).floor).toBe(2);
  });

  it("waits for a sign-off, and tells the Lead when the user talks to a member", async () => {
    const clock = fakeClock();
    const api = createFakeTeams({ step: 10, setTimer: clock.set });
    const store = createTeamsStore();
    api.subscribe((e) => store.apply(e));
    const p = await api.propose("Write and publish a blog post");
    expect(p.signoffs.length).toBeGreaterThan(0);
    const made = await api.approve(p.id);
    clock.run();
    expect(store.get().teams[0].status).toBe("needs_you");
    await api.decide(store.get().signoffs[0].id, "allow");
    clock.run();
    expect(store.get().teams[0].status).toBe("delivered");

    await api.messageAgent(made.memberIds[0], "Use the blue palette");
    await api.messageAgent(made.leadId, "hello");
    const notices = store.get().messages.filter((m) => m.kind === "direct_notice");
    expect(notices).toHaveLength(1);
    expect(notices[0].toId).toBe(made.leadId);
  });

  it("refuses a team without a Lead", async () => {
    const api = createFakeTeams({ step: 1, setTimer: () => undefined });
    const p = await api.propose("Do something");
    await api.editProposal(p.id, { members: p.members.filter((m) => m.role !== "lead") });
    await expect(api.approve(p.id)).rejects.toThrow("exactly one Lead");
  });
});
