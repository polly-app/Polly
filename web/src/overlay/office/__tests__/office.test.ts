import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";
import { OfficeCards } from "../Cards";
import { createOfficeStore, DONE_MS, MAX_CARDS, openTarget, readHandoff } from "../store";

afterEach(() => vi.useRealTimers());

const base = {
  id: "ho1", kind: "bug", label: "Bug report", title: "Checkout button does nothing", to: { kind: "chief", id: "chief-1", name: "Chief of Staff" },
  state: "working", line: "Checking who's free", reply: "", error: "", pictures: 1, app: "Google Chrome", people: [] as unknown[],
}; // prettier-ignore
const msg = (h: Record<string, unknown>): BridgeMessage => ({ type: "companion.office", state: "handoff", handoff: h });
const rhea = { id: "agent-rhea", name: "Rhea", state: "working", line: "Reading Pay.tsx", result: "" };

function rig() {
  vi.useFakeTimers();
  const sent: BridgeMessage[] = [];
  const store = createOfficeStore({ send: (m) => void sent.push(m) });
  const html = () => renderToStaticMarkup(createElement(OfficeCards, { store }));
  return { sent, store, html };
}

describe("reading a card", () => {
  it("takes a full hand-off and refuses one with no id, state or receiver", () => {
    expect(readHandoff(base)?.to.name).toBe("Chief of Staff");
    expect(readHandoff({ ...base, id: "" })).toBeNull();
    expect(readHandoff({ ...base, state: "exploded" })).toBeNull();
    expect(readHandoff({ ...base, to: { kind: "alien" } })).toBeNull();
    expect(readHandoff(null)).toBeNull();
  });

  it("drops people with ids that could not be ours, and keeps at most three", () => {
    const h = readHandoff({ ...base, people: [rhea, { id: "../../etc", name: "x" }, { ...rhea, id: "b" }, { ...rhea, id: "c" }, { ...rhea, id: "d" }] });
    expect(h?.people.map((p) => p.id)).toEqual(["agent-rhea", "b"]);
  });
});

describe("the cards", () => {
  it("shows what went where, who has it and what they are doing", () => {
    const t = rig();
    t.store.handle(msg(base));
    let html = t.html();
    expect(html).toContain("Bug report");
    expect(html).toContain("to Chief of Staff");
    expect(html).toContain("Checkout button does nothing");
    expect(html).toContain("From Google Chrome");
    expect(html).toContain("1 screenshot");
    expect(html).toContain("Checking who&#x27;s free");
    t.store.handle(msg({ ...base, state: "assigned", line: "Rhea is on it", reply: "Rhea has it.", people: [rhea] }));
    html = t.html();
    expect(html).toContain("Rhea has it.");
    expect(html).toContain("Reading Pay.tsx");
    expect(html).toContain("Open Rhea&#x27;s chat");
    expect(t.store.get()).toHaveLength(1); // an update, not a second card
  });

  it("shows someone's last words when they finish, then goes by itself", () => {
    const t = rig();
    t.store.handle(msg({ ...base, state: "done", line: "Rhea finished", people: [{ ...rhea, state: "done", line: "Finished", result: "Fixed and tested on staging." }] }));
    expect(t.html()).toContain("Fixed and tested on staging.");
    vi.advanceTimersByTime(DONE_MS - 1);
    expect(t.store.get()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.store.get()).toHaveLength(0);
  });

  it("a card that is still working stays, and starts its clock again when it changes back", () => {
    const t = rig();
    t.store.handle(msg({ ...base, state: "done" }));
    t.store.handle(msg({ ...base, state: "assigned", people: [rhea] }));
    vi.advanceTimersByTime(DONE_MS * 2);
    expect(t.store.get()).toHaveLength(1);
  });

  it("says a problem in words", () => {
    const t = rig();
    t.store.handle(msg({ ...base, state: "failed", line: "Chief of Staff got stuck", error: "Claude Code is not signed in." }));
    expect(t.html()).toContain("Claude Code is not signed in.");
  });

  it("keeps the newest few, and closes one on its button", () => {
    const t = rig();
    for (let i = 1; i <= MAX_CARDS + 1; i++) t.store.handle(msg({ ...base, id: `ho${i}` }));
    expect(t.store.get().map((c) => c.id)).toEqual(["ho4", "ho3", "ho2"]);
    t.store.dismiss("ho3");
    expect(t.store.get().map((c) => c.id)).toEqual(["ho4", "ho2"]);
  });

  it("ignores other messages", () => {
    const t = rig();
    t.store.handle({ type: "companion.suggest", state: "card" });
    t.store.handle({ type: "companion.office", state: "other", handoff: base });
    expect(t.store.get()).toHaveLength(0);
  });
});

describe("Open", () => {
  it("opens whoever has the work now: the person on it, the last who finished, else the receiver", () => {
    const h = readHandoff(base)!;
    expect(openTarget(h)).toEqual({ type: "companion.office.open", chief: true, agentId: "chief-1" });
    expect(openTarget({ ...h, people: [{ ...rhea, state: "done" } as never, { ...rhea, id: "sam", state: "working" } as never] })).toMatchObject({ agentId: "sam" });
    expect(openTarget({ ...h, people: [{ ...rhea, state: "done" } as never] })).toMatchObject({ agentId: "agent-rhea" });
    expect(openTarget({ ...h, to: { kind: "team", id: "team-1", name: "Launch" } })).toEqual({ type: "companion.office.open", teamId: "team-1" });
    expect(openTarget({ ...h, to: { kind: "agent", id: "a-1", name: "Sam" } })).toEqual({ type: "companion.office.open", agentId: "a-1" });
  });

  it("posts it to the app", () => {
    const t = rig();
    t.store.handle(msg({ ...base, people: [rhea] }));
    t.store.open("ho1");
    expect(t.sent).toEqual([{ type: "companion.office.open", agentId: "agent-rhea" }]);
  });
});
