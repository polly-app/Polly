import { describe, expect, it } from "vitest";
import { EMPTY_DEPARTMENTS } from "../../departments/departmentState";
import type { Agent, Approval } from "../../hub/contract";
import { EMPTY_HUB, type HubData } from "../../hub/hubState";
import { ageOf, dashboardKey, dashboardModel, greetingFor } from "../dashboardModel";

const agent = (id: string, name: string, state: Agent["state"], extra: Partial<Agent> = {}): Agent => ({
  id,
  name,
  appearance: "",
  harness: "kiro",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state,
  currentTask: "",
  ...extra,
});
const ask = (id: string, agentId: string, createdAt: number, kind: Approval["kind"] = "approval"): Approval => ({
  id,
  agentId,
  kind,
  title: `Ask ${id}`,
  detail: "",
  options: [],
  createdAt,
});

const NOW = new Date(2026, 10, 21, 18, 30).getTime();

describe("the agents dashboard", () => {
  const data: HubData = {
    ...EMPTY_HUB,
    agents: [
      agent("c", "Chief of Staff", "working", { role: "chief", currentTask: "Planning the week" }),
      agent("a", "Ava", "working", { currentTask: "Drafting the launch post" }),
      agent("b", "Ben", "stuck", { stateDetail: "The API key is missing" }),
      agent("d", "Dev", "idle"),
      agent("e", "Eli", "needs_you"),
    ],
    // The backend sends seconds.
    approvals: [ask("2", "e", (NOW - 4 * 60_000) / 1000, "question"), ask("1", "a", (NOW - 2 * 3600_000) / 1000)],
    activity: { a: "Reading the brief" },
  };
  const floors: Record<string, number> = { a: 3, b: 1, d: 1, e: 2 };
  const d = dashboardModel(data, EMPTY_DEPARTMENTS, NOW, (id) => floors[id] ?? null);

  it("counts everyone by state", () => {
    expect(d.total).toBe(5);
    expect(d.counts).toEqual({ idle: 1, working: 2, needs_you: 1, stuck: 1, offline: 0 });
  });

  it("lists what waits on the user, oldest first, with who asks and how long ago", () => {
    expect(d.asks.map((a) => [a.id, a.who, a.age])).toEqual([
      ["1", "Ava", "2 h ago"],
      ["2", "Eli", "4 min ago"],
    ]);
    expect(d.oldest).toBe("2 h ago");
  });

  it("shows who works on what, the Chief first, then by floor; trouble with its reason", () => {
    expect(d.working.map((p) => [p.name, p.place, p.task, p.activity])).toEqual([
      ["Chief of Staff", "Chief of Staff", "Planning the week", ""],
      ["Ava", "Floor 3", "Drafting the launch post", "Reading the brief"],
    ]);
    expect(d.trouble.map((p) => [p.name, p.task])).toEqual([["Ben", "The API key is missing"]]);
    expect(d.everyone.map((p) => p.name)).toEqual(["Chief of Staff", "Ben", "Dev", "Eli", "Ava"]);
  });

  it("greets by the time of day and names the date", () => {
    expect(d.greeting).toBe("Good evening");
    expect(d.date).toBe("Saturday 21 November");
    expect(greetingFor(9)).toBe("Good morning");
    expect(greetingFor(14)).toBe("Good afternoon");
  });

  it("has no departments line when none has work on", () => {
    expect(d.departments).toEqual([]);
  });

  it("changes its key only when the drawing would", () => {
    const same = dashboardModel(data, EMPTY_DEPARTMENTS, NOW + 20_000, (id) => floors[id] ?? null);
    expect(dashboardKey(same)).toBe(dashboardKey(d));
    const later = dashboardModel(data, EMPTY_DEPARTMENTS, NOW + 61_000, (id) => floors[id] ?? null);
    expect(dashboardKey(later)).not.toBe(dashboardKey(d));
  });

  it("puts ages in plain words", () => {
    expect(ageOf(NOW - 10_000, NOW)).toBe("just now");
    expect(ageOf(NOW - 3 * 86400_000, NOW)).toBe("3 d ago");
  });
});

describe("the activity log", () => {
  it("logs a line when an agent's state or work changes, and times how long it has worked", async () => {
    const { logStep } = await import("../activityLog");
    const seen = new Map();
    let id = 0;
    const next = () => ++id;
    const t0 = new Date(2026, 10, 21, 14, 0).getTime();
    const a = (state: Agent["state"], currentTask = "") => ({ ...EMPTY_HUB, agents: [agent("a", "Ava", state, { currentTask })] });
    // Idle from the start is not logged.
    let log = logStep({ lines: [], workingSince: {} }, seen, a("idle"), t0, next);
    expect(log.lines).toHaveLength(0);
    log = logStep(log, seen, a("needs_you"), t0 + 1000, next);
    expect(log.lines.map((l) => [l.name, l.text])).toEqual([["Ava", "Waiting on you"]]);
    log = logStep(log, seen, a("working", "Drafting the post"), t0 + 60_000, next);
    expect(log.lines[0]).toMatchObject({ text: "Drafting the post", state: "working" });
    expect(log.workingSince.a).toBe(t0 + 60_000);
    const d = dashboardModel(a("working", "Drafting the post"), EMPTY_DEPARTMENTS, t0 + 5 * 60_000, () => 2, log);
    expect(d.rows[0]).toMatchObject({ time: "14:01", who: "Ava", place: "Floor 2", stateLabel: "Working", span: "4m" });
    expect(d.recent).toBe(2);
    expect(d.pulse[11]).toBe(2);
    expect(d.share).toBe(1);
    expect(d.mood).toBe("Busy");
    // Finishing is logged with what was finished.
    log = logStep(log, seen, a("idle"), t0 + 6 * 60_000, next);
    expect(log.lines[0]).toMatchObject({ text: "Done: Drafting the post", state: "idle" });
    expect(log.workingSince.a).toBeUndefined();
  });
});
