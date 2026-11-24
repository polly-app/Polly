import { describe, expect, it } from "vitest";
import type { Activity } from "../../../agents/types";
import { blocks, latestPlan, toAgUi } from "../agui";
import { type ChatItem, clock, elapsed, stepsLabel, unanswered } from "../chatModel";

const msg = (id: string, role: "user" | "agent", text: string, ts: number, streaming = false): ChatItem => ({
  kind: "message",
  ts,
  message: { id, role, text, streaming, ts },
});
const act = (id: string, ts: number, over: Partial<Activity> = {}): ChatItem => ({
  kind: "activity",
  ts,
  activity: { id, kind: "tool", title: id, status: "done", detail: "", files: [], ts, ...over },
});

describe("chat blocks", () => {
  it("groups the steps between messages and leaves plans out", () => {
    const out = blocks([
      msg("u1", "user", "do it", 1),
      act("a", 2),
      act("plan", 3, { kind: "plan", detail: "[x] one" }),
      act("b", 4, { status: "running" }),
      msg("r1", "agent", "done", 5),
    ]);
    expect(out.map((b) => b.kind)).toEqual(["user", "steps", "reply"]);
    const steps = out[1];
    expect(steps.kind === "steps" && steps.steps.map((s) => s.activity.id)).toEqual(["a", "b"]);
    expect(steps.kind === "steps" && steps.running).toBe(true);
  });

  it("hides finished steps and thinking when the answer style says so, never a failure or live work", () => {
    const items = [
      msg("u1", "user", "do it", 1),
      act("think", 2, { kind: "thought" }),
      act("a", 3),
      act("bad", 4, { status: "failed", title: "Could not answer" }),
      msg("r1", "agent", "done", 5),
      act("live", 6, { status: "running" }),
      act("thinking", 7, { kind: "thought", status: "running" }),
    ];
    const ids = (display: { steps: boolean; thinking: boolean }) =>
      blocks(items, display)
        .filter((b) => b.kind === "steps")
        .map((b) => (b.kind === "steps" ? b.steps.map((s) => s.activity.id) : []));
    expect(ids({ steps: true, thinking: true })).toEqual([["think", "a", "bad"], ["live", "thinking"]]);
    expect(ids({ steps: true, thinking: false })).toEqual([["a", "bad"], ["live", "thinking"]]);
    expect(ids({ steps: false, thinking: true })).toEqual([["bad"], ["live", "thinking"]]);
    const hidden = blocks([msg("u", "user", "hi", 1), act("a", 2), msg("r", "agent", "ok", 3)], { steps: false, thinking: true });
    expect(hidden.map((b) => b.kind)).toEqual(["user", "reply"]);
  });

  it("drops empty finished replies but keeps a streaming one", () => {
    expect(blocks([msg("r", "agent", "  ", 1)])).toEqual([]);
    expect(blocks([msg("r", "agent", "", 1, true)])).toHaveLength(1);
  });

  it("says when the last word is yours", () => {
    expect(unanswered(blocks([msg("u", "user", "hi", 1)]))).toBe(true);
    expect(unanswered(blocks([msg("u", "user", "hi", 1), msg("r", "agent", "hey", 2)]))).toBe(false);
  });

  it("labels a run by what is going on, or by how it went", () => {
    const running = blocks([act("Reading files", 1, { status: "running" })])[0];
    expect(running.kind === "steps" && stepsLabel(running)).toBe("Reading files");
    const done = blocks([act("a", 1), act("b", 2, { status: "failed" })])[0];
    expect(done.kind === "steps" && stepsLabel(done)).toBe("Worked through 2 steps · 1 failed");
  });
});

describe("plan", () => {
  it("reads the newest plan's checklist", () => {
    const plan = latestPlan(toAgUi([act("p1", 1, { kind: "plan", detail: "[ ] old" }), act("p2", 2, { kind: "plan", detail: "[x] read\n[~] write\n[ ] check" })]).messages);
    expect(plan).toEqual({
      entries: [
        { content: "read", status: "completed", priority: "medium" },
        { content: "write", status: "in_progress", priority: "medium" },
        { content: "check", status: "pending", priority: "medium" },
      ],
      done: 1,
    });
  });
  it("prefers the entries ACP sent, with their priority", () => {
    const entries = [{ content: "ship", status: "pending", priority: "high" }];
    expect(latestPlan(toAgUi([act("p", 1, { kind: "plan", detail: "[ ] ship", entries })]).messages)?.entries).toEqual(entries);
  });
  it("is null without a plan", () => {
    expect(latestPlan(toAgUi([msg("u", "user", "hi", 1)]).messages)).toBeNull();
  });
});

describe("elapsed", () => {
  it("reads like a stopwatch", () => {
    expect(elapsed(8_400)).toBe("8s");
    expect(elapsed(65_000)).toBe("1m 05s");
    expect(elapsed(3_720_000)).toBe("1h 02m");
  });
});

describe("clock", () => {
  it("reads the backend's seconds and the page's milliseconds alike", () => {
    const now = new Date(2026, 10, 24, 15, 0).getTime();
    const at = new Date(2026, 10, 24, 13, 5).getTime();
    expect(clock(at / 1000, now)).toBe(clock(at, now));
    expect(clock(at / 1000, now)).not.toMatch(/^[A-Z][a-z]{2} /);
  });
});
