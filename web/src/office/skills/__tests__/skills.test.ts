import { describe, expect, it } from "vitest";
import type { Activity } from "../../agents/types";
import type { ChatItem } from "../../hub/chat/chatModel";
import { OFFER_MESSAGE, OFFER_STEPS, skillOffer } from "../offer";
import { accessFor, hasSkill, type SkillInfo, slugOf } from "../types";

const skill = (over: Partial<SkillInfo> = {}): SkillInfo => ({
  name: "s",
  description: "d",
  by: "user",
  createdAt: 0,
  updatedAt: 0,
  changedBy: "user",
  everyone: true,
  agents: [],
  uses: 0,
  lastUsed: 0,
  source: "",
  files: 0,
  versions: 0,
  ...over,
});

const user = (id: string, text = "Do the report"): ChatItem => ({ kind: "message", ts: 0, message: { id, role: "user", text, streaming: false, ts: 0 } });
const reply = (streaming = false): ChatItem => ({ kind: "message", ts: 0, message: { id: "r", role: "agent", text: "Done.", streaming, ts: 0 } });
const tool = (title = "Read file", status: Activity["status"] = "done"): ChatItem => ({
  kind: "activity",
  ts: 0,
  activity: { id: Math.random().toString(), kind: "tool", title, status, detail: "", files: [], ts: 0 },
});
const steps = (n: number, title?: string) => Array.from({ length: n }, () => tool(title));

describe("skill names", () => {
  it("names skills the way the backend does", () => {
    expect(slugOf("Weekly Sales Report")).toBe("weekly-sales-report");
    expect(slugOf("  PDF -- forms!! ")).toBe("pdf-forms");
    expect(slugOf("!!!")).toBe("");
    expect(slugOf("a".repeat(70)).length).toBe(64);
  });
});

describe("who has a skill", () => {
  it("gives and takes for one agent", () => {
    const all = ["a", "b", "c"];
    expect(hasSkill(skill(), "a")).toBe(true);
    expect(hasSkill(skill({ everyone: false, agents: ["b"] }), "a")).toBe(false);
    // Taken from one agent of everyone: the others keep it.
    expect(accessFor(skill(), "a", false, all)).toEqual({ everyone: false, agents: ["b", "c"] });
    expect(accessFor(skill({ everyone: false, agents: ["b"] }), "a", true, all)).toEqual({ everyone: false, agents: ["b", "a"] });
    expect(accessFor(skill({ everyone: false, agents: ["a", "b"] }), "a", false, all)).toEqual({ everyone: false, agents: ["b"] });
    expect(accessFor(skill(), "a", true, all).everyone).toBe(true);
  });
});

describe("the save-as-a-skill offer", () => {
  it("shows under a long finished turn", () => {
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), reply()], false)).toBe("u1");
  });
  it("counts only the last turn", () => {
    expect(skillOffer([user("u0"), ...steps(20), reply(), user("u1"), ...steps(2), reply()], false)).toBe("");
  });
  it("waits until the turn is over", () => {
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), reply()], true)).toBe("");
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), reply(true)], false)).toBe("");
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS)], false)).toBe("");
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), tool("Edit", "running"), reply()], false)).toBe("");
  });
  it("stays away when a skill already came of it", () => {
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), tool("polly-skills: save_skill"), reply()], false)).toBe("");
    const card: ChatItem = { kind: "activity", ts: 0, activity: { id: "c", kind: "card", title: "New skill", status: "done", detail: "", files: [], ts: 0, card: { type: "skill" } as never } };
    expect(skillOffer([user("u1"), ...steps(OFFER_STEPS), card, reply()], false)).toBe("");
    expect(skillOffer([user("u1", OFFER_MESSAGE), ...steps(OFFER_STEPS), reply()], false)).toBe("");
  });
});
