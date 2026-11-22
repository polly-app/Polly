import { describe, expect, it } from "vitest";
import { demoApi } from "../schedulesDemo";
import { EMPTY_SCHEDULES, forAgent, reduce, trouble } from "../schedulesState";
import { timing } from "../timing";
import type { Schedule } from "../types";

const schedule = (id: string, agentId: string, patch: Partial<Schedule> = {}): Schedule => ({
  id,
  agentId,
  name: id,
  message: "Do it.",
  timing: timing("day", { at: "08:00" }),
  enabled: true,
  createdAt: 1,
  lastRunAt: null,
  nextRunAt: 2,
  lastOutcome: null,
  lastDetail: "",
  source: "user",
  ...patch,
});

describe("schedule events", () => {
  it("keeps, replaces and removes schedules", () => {
    let s = reduce(EMPTY_SCHEDULES, { type: "schedule.updated", schedule: schedule("r1", "a", { createdAt: 5 }) });
    s = reduce(s, { type: "schedule.updated", schedule: schedule("r2", "a", { createdAt: 3 }) });
    s = reduce(s, { type: "schedule.updated", schedule: schedule("r3", "b") });
    s = reduce(s, { type: "schedule.updated", schedule: schedule("r1", "a", { createdAt: 5, enabled: false }) });
    expect(forAgent(s, "a").map((r) => [r.id, r.enabled])).toEqual([
      ["r2", true],
      ["r1", false],
    ]);
    s = reduce(s, { type: "schedule.removed", id: "r2", agentId: "a" });
    expect(forAgent(s, "a").map((r) => r.id)).toEqual(["r1"]);
    s = reduce(s, { type: "agent.removed", id: "a", agentId: "a" });
    expect(Object.keys(s.schedules)).toEqual(["r3"]);
    expect(reduce(s, { type: "agent.updated" })).toBe(s);
  });

  it("speaks only when something went wrong", () => {
    const say = () => "Today, 08:00";
    expect(trouble(schedule("r", "a", { lastOutcome: "sent" }), say)).toBeNull();
    expect(trouble(schedule("r", "a", { lastOutcome: "waited", lastDetail: "Waited 3 min" }), say)).toBeNull();
    expect(trouble(schedule("r", "a", { lastOutcome: "failed", lastRunAt: 1, lastDetail: "Codex is not installed." }), say)).toEqual({
      tone: "bad",
      text: "Failed Today, 08:00. Codex is not installed.",
    });
    expect(trouble(schedule("r", "a", { lastOutcome: "skipped", lastDetail: "Ava was busy." }), say)?.tone).toBe("warn");
    expect(trouble(schedule("r", "a", { waiting: true }), say)?.text).toMatch(/Waiting/);
  });
});

describe("demo schedules", () => {
  it("makes up a couple per agent and keeps changes in memory", async () => {
    const api = demoApi(() => "Ava");
    const seeded = await api.list("a");
    expect(seeded).toHaveLength(2);
    const made = await api.create("a", { name: " Bills ", message: "Check bills.", timing: timing("week", { days: [0], at: "9:00" }) });
    expect(made).toMatchObject({ name: "Bills", source: "user", timing: { every: "week", at: "09:00", days: [0] } });
    expect(made.nextRunAt).toBeGreaterThan(Date.now() / 1000);
    const off = await api.update(made.id, { enabled: false });
    expect(off.nextRunAt).toBeNull();
    await api.remove(seeded[0].id);
    expect((await api.list("a")).map((r) => r.id)).toEqual([seeded[1].id, made.id]);
    expect(await api.list("b")).toHaveLength(2);
  });
});

describe("demo schedules of a hired template", () => {
  it("starts with the template's schedules that are on", async () => {
    const api = demoApi(
      () => "Pam",
      (id) => (id === "pm" ? "product-manager" : id === "eng" ? "software-engineer" : id === "odd" ? "no-such-template" : undefined),
    );
    const pm = await api.list("pm");
    expect(pm.map((r) => [r.name, r.source, r.timing.every, r.timing.at, r.timing.days])).toEqual([
      ["Plan the week", "template", "week", "09:00", [0]],
      ["Friday update", "template", "week", "16:30", [4]],
    ]);
    expect(pm.every((r) => r.lastOutcome === null && r.nextRunAt !== null && r.nextRunAt > Date.now() / 1000)).toBe(true);
    // A template whose schedules are all off starts empty; an unknown one gets the made-up pair.
    expect(await api.list("eng")).toEqual([]);
    expect(await api.list("odd")).toHaveLength(2);
  });
});
