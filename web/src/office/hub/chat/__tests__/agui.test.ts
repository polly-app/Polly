import { describe, expect, it } from "vitest";
import type { Activity, Card } from "../../../agents/types";
import { blocks, stepOf, toAgUi, toolName, waitingCard } from "../agui";
import type { ChatItem } from "../chatModel";

const msg = (id: string, role: "user" | "agent", text: string, ts: number, extra = {}): ChatItem => ({ kind: "message", ts, message: { id, role, text, streaming: false, ts, ...extra } });
const act = (id: string, ts: number, over: Partial<Activity> = {}): ChatItem => ({
  kind: "activity",
  ts,
  activity: { id, kind: "tool", title: id, status: "done", detail: "", files: [], ts, ...over },
});
const table: Card = { type: "table", title: "Plans", note: "", columns: ["Plan"], rows: [["Pro"]] };

describe("the conversation as AG-UI messages", () => {
  it("maps messages, thoughts, steps with results, cards and plans", () => {
    const { messages, images } = toAgUi([
      msg("u", "user", "go", 1),
      act("t", 2, { kind: "thought", detail: "hmm" }),
      act("e", 3, { tool: "edit", diffs: [{ path: "/a.md", old: "a", new: "b", truncated: false }] }),
      act("x", 4, { tool: "execute", status: "running", command: "ls" }),
      act("c", 5, { kind: "card", card: table }),
      act("f", 6, { kind: "file" }),
      act("p", 7, { kind: "plan", detail: "[x] one" }),
      msg("r", "agent", "done", 8, { images: [{ name: "a.png", mime: "image/png" }] }),
    ]);
    expect(messages.map((m) => [m.role, m.id])).toEqual([
      ["user", "u"],
      ["reasoning", "t"],
      ["assistant", "call-e"],
      ["tool", "result-e"],
      ["assistant", "call-x"],
      ["assistant", "call-c"],
      ["tool", "result-c"],
      ["activity", "p"],
      ["assistant", "r"],
    ]);
    const edit = messages[2];
    expect(edit.role === "assistant" && edit.toolCalls?.[0].function.name).toBe("acp_edit");
    expect(edit.role === "assistant" && stepOf(edit.toolCalls![0])?.diffs?.[0].path).toBe("/a.md");
    expect(images).toEqual({ r: [{ name: "a.png", mime: "image/png" }] });
  });

  it("names a step by its kind and a card by its type", () => {
    const step = (over: Partial<Activity>): Activity => ({ id: "s", kind: "tool", title: "", status: "done", detail: "", files: [], ts: 0, ...over });
    expect(toolName(step({ tool: "execute" }))).toBe("acp_execute");
    expect(toolName(step({}))).toBe("acp_other");
    expect(toolName(step({ kind: "card", card: table }))).toBe("polly_ui_table");
  });
});

describe("blocks from AG-UI", () => {
  it("puts cards on their own, between runs of steps", () => {
    const out = blocks([msg("u", "user", "go", 1), act("a", 2), act("c", 3, { kind: "card", card: table }), act("b", 4), msg("r", "agent", "ok", 5)]);
    expect(out.map((b) => b.kind)).toEqual(["user", "steps", "card", "steps", "reply"]);
  });

  it("keeps a reply that is only an image", () => {
    const out = blocks([msg("r", "agent", "", 1, { images: [{ name: "a.png", mime: "image/png" }] })]);
    expect(out).toHaveLength(1);
    expect(out[0].kind === "reply" && out[0].images).toHaveLength(1);
  });

  it("hides finished thinking when asked, never a running one", () => {
    const items = [msg("u", "user", "go", 1), act("t", 2, { kind: "thought", detail: "x" }), act("t2", 3, { kind: "thought", status: "running", detail: "y" })];
    const ids = blocks(items, { steps: true, thinking: false }).flatMap((b) => (b.kind === "steps" ? b.steps.map((s) => s.activity.id) : []));
    expect(ids).toEqual(["t2"]);
  });
});

describe("ask cards", () => {
  it("wait while their ask is pending and unanswered", () => {
    const ask: Card = { type: "choice", title: "Which?", note: "", options: ["A", "B"], multiple: false, askId: "uiask-1", answer: null };
    expect(waitingCard(ask, new Set(["uiask-1"]))).toBe(true);
    expect(waitingCard({ ...ask, answer: "A" }, new Set(["uiask-1"]))).toBe(false);
    expect(waitingCard(ask, new Set())).toBe(false);
    expect(waitingCard(table, new Set(["uiask-1"]))).toBe(false);
  });
});

describe("polly-ui calls", () => {
  it("leave out the harness's own step for a card call, unless it failed", () => {
    const items = [
      msg("u", "user", "go", 1),
      act("ui", 2, { title: "polly-ui: ui_table" }),
      act("c", 3, { kind: "card", card: table }),
      act("ui2", 4, { title: "mcp__polly-ui__ui_chart", status: "failed", detail: "One value per label." }),
    ];
    const out = blocks(items);
    expect(out.map((b) => b.kind)).toEqual(["user", "card", "steps"]);
    const last = out[2];
    expect(last.kind === "steps" && last.steps.map((s) => s.activity.id)).toEqual(["ui2"]);
  });
});
