import { describe, expect, it } from "vitest";
import type { Activity } from "../../../agents/types";
import { blocks, latestPlan, toAgUi } from "../agui";
import { type ChatItem, chatUnits, clock, elapsed, followAfterScroll, NEAR_BOTTOM, progressLabel, stepsLabel, unanswered } from "../chatModel";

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

describe("progress timeline", () => {
  const turn: ChatItem[] = [
    msg("u1", "user", "build it", 1),
    act("a", 2),
    msg("r1", "agent", "Overview built.", 3),
    act("b", 4, { status: "failed" }),
    act("c", 5),
    msg("r2", "agent", "Transactions done.", 6),
    act("d", 7),
    msg("r3", "agent", "All four screens are ready.", 8),
  ];
  const shape = (busy: boolean, items = turn) =>
    chatUnits(blocks(items), busy).map((u) =>
      u.kind === "block" ? `${u.block.kind}:${u.id}` : `run${u.live ? "*" : ""}[${u.entries.map((e) => `${e.steps ? e.steps.steps.length : 0}${e.note ? `+${e.note.id}` : ""}`).join(",")}]`,
    );

  it("sets each update under the steps before it and keeps the answer on its own", () => {
    expect(shape(false)).toEqual(["user:u1", "run[1+r1,2+r2,1]", "reply:r3"]);
  });

  it("treats every reply of the turn still being worked on as an update", () => {
    expect(shape(true)).toEqual(["user:u1", "run*[1+r1,2+r2,1+r3]"]);
  });

  it("keeps older turns' answers on their own while a new turn runs", () => {
    const next = [...turn, msg("u2", "user", "and the settings page", 9), act("e", 10, { status: "running" })];
    expect(shape(true, next)).toEqual(["user:u1", "run[1+r1,2+r2,1]", "reply:r3", "user:u2", "run*[1]"]);
  });

  it("leaves replies alone when no steps show", () => {
    const chat = [msg("u", "user", "hi", 1), msg("r1", "agent", "one", 2), msg("r2", "agent", "two", 3)];
    expect(shape(false, chat)).toEqual(["user:u", "reply:r1", "reply:r2"]);
    expect(shape(true, chat)).toEqual(["user:u", "reply:r1", "reply:r2"]);
  });

  it("starts a run with a lead-in reply and breaks it at a card", () => {
    const items = [
      msg("u", "user", "go", 1),
      msg("r0", "agent", "On it.", 2),
      act("a", 3),
      act("t", 4, { kind: "card", card: { type: "table", title: "t", columns: [], rows: [] } as never }),
      act("b", 5),
      msg("r1", "agent", "Done.", 6),
    ];
    expect(shape(false, items)).toEqual(["user:u", "run[0+r0,1]", "card:t", "run[1]", "reply:r1"]);
  });

  it("counts a run's steps, updates and failures", () => {
    const run = chatUnits(blocks(turn), false)[1];
    expect(run.kind === "progress" && { steps: run.steps, notes: run.notes, failed: run.failed }).toEqual({ steps: 4, notes: 2, failed: 1 });
    expect(run.kind === "progress" && progressLabel(run)).toBe("Worked through 4 steps · 2 updates · 1 failed");
    expect(progressLabel({ steps: 1, notes: 1, failed: 0 })).toBe("Worked through 1 step · 1 update");
  });
});

describe("following new output", () => {
  // A list 1000px tall in a 400px view: the bottom is at 600.
  const at = (top: number, lastTop: number, follow: boolean, scrollHeight = 1000) => followAfterScroll({ follow, lastTop, top, scrollHeight, clientHeight: 400 });

  it("follows at the bottom, including where a shrinking list puts it", () => {
    expect(at(600, 600, false)).toBe(true);
    expect(at(500, 700, false, 900)).toBe(true);
  });

  it("stops as soon as the user scrolls up, even a little", () => {
    expect(at(590, 600, true)).toBe(false);
    expect(at(200, 600, true)).toBe(false);
  });

  it("keeps following when the content grew under its own scroll", () => {
    // The chat put the list at 600; streamed words made it 1200 tall before the scroll event.
    expect(at(600, 600, true, 1200)).toBe(true);
  });

  it("follows again once the user scrolls back near the bottom", () => {
    expect(at(600 - NEAR_BOTTOM + 8, 300, false)).toBe(true);
    expect(at(400, 300, false)).toBe(false);
  });
});
