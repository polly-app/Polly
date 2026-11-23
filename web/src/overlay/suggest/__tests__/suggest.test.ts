import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";
import { SuggestLayer } from "../Cards";
import { createSuggestFeature } from "../register";
import { CARD_MS, createSuggestStore, readCard } from "../store";

afterEach(() => vi.useRealTimers());

const draft = {
  type: "companion.suggest", state: "card", id: "sg_1", kind: "draft_reply", title: "Reply to Ana", line: "A short reply is ready.",
  text: "can you please send me the budget", body: "Thanks Ana.\nI will send the budget on Friday.", buttons: ["apply", "copy", "ignore"], app: "Mail",
}; // prettier-ignore
const todo = { ...draft, id: "sg_2", kind: "todo", title: "Task found", body: "Send Ana the budget", buttons: ["accept", "ignore"] };

function rig() {
  const sent: BridgeMessage[] = [];
  const copied: string[] = [];
  const store = createSuggestStore({ send: (m) => void sent.push(m), copy: (t) => void copied.push(t) });
  const html = () => renderToStaticMarkup(createElement(SuggestLayer, { store }));
  return { sent, copied, store, html };
}

describe("the card", () => {
  it("shows a draft's full text before Apply, with Apply first and a Don't show these line", () => {
    const t = rig();
    t.store.handle(draft);
    const html = t.html();
    expect(html).toContain("Reply to Ana");
    expect(html).toContain("Thanks Ana.\nI will send the budget on Friday."); // the whole text, on the card
    expect(html).toContain("can you please send me the budget");
    expect(html.indexOf(">Apply<")).toBeLessThan(html.indexOf(">Copy<"));
    expect(html.indexOf(">Copy<")).toBeLessThan(html.indexOf(">Ignore<"));
    expect(html).toContain("It never sends.");
    expect(html).toContain("Don\u2019t show these");
  });

  it("a to-do has Accept and Ignore only, and a summary has Copy and Ignore", () => {
    const t = rig();
    t.store.handle(todo);
    const html = t.html();
    expect(html).toContain(">Accept<");
    expect(html).toContain(">Ignore<");
    expect(html).not.toContain(">Apply<");
    expect(html).not.toContain(">Copy<");
    t.store.handle({ ...draft, id: "sg_3", kind: "summarise", buttons: ["copy", "ignore"] });
    expect(t.html()).not.toContain(">Apply<");
  });

  it("draws text as text, never as markup", () => {
    const t = rig();
    t.store.handle({ ...draft, body: '<img src=x onerror="alert(1)">', title: "<b>x</b>" });
    const html = t.html();
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>x");
  });

  it("drops a message that is not a usable card, and unknown buttons", () => {
    const t = rig();
    t.store.handle({ ...draft, buttons: [] });
    t.store.handle({ ...draft, id: "" });
    t.store.handle({ type: "companion.suggest", state: "card" });
    expect(t.store.get().card).toBeNull();
    expect(readCard({ ...draft, buttons: ["send", "apply", "rm"] })?.buttons).toEqual(["apply"]);
  });
});

describe("the buttons", () => {
  it("Apply posts the press and waits for the answer; the answer says nothing was sent", () => {
    const t = rig();
    t.store.handle(draft);
    t.store.press("apply");
    expect(t.sent).toEqual([{ type: "companion.suggest.action", action: "apply", id: "sg_1" }]);
    expect(t.store.get().card).not.toBeNull();
    expect(t.html()).toContain("Filling");
    t.store.press("apply"); // a second press while waiting does nothing
    expect(t.sent).toHaveLength(1);
    t.store.handle({ type: "companion.suggest", state: "applied", id: "sg_1" });
    expect(t.store.get().card).toBeNull();
    expect(t.html()).toContain("Filled. Nothing was sent.");
  });

  it("a refused Apply shows the reason and closes the card", () => {
    const t = rig();
    t.store.handle(draft);
    t.store.press("apply");
    t.store.handle({ type: "companion.suggest", state: "refused", id: "sg_1", text: "The field changed, so Polly did not fill it." });
    expect(t.store.get().card).toBeNull();
    expect(t.html()).toContain("The field changed");
  });

  it("Copy puts the text on the clipboard and tells the backend; Ignore and Don't show these post once", () => {
    const t = rig();
    t.store.handle(draft);
    t.store.press("copy");
    expect(t.copied).toEqual([draft.body]);
    expect(t.sent).toEqual([{ type: "companion.suggest.action", action: "copy", id: "sg_1" }]);
    t.store.handle({ ...draft, id: "sg_4" });
    t.store.press("ignore");
    t.store.handle({ ...draft, id: "sg_5" });
    t.store.press("never");
    expect(t.sent.map((m) => [m.action, m.id])).toEqual([["copy", "sg_1"], ["ignore", "sg_4"], ["never", "sg_5"]]);
    t.store.press("ignore"); // no card: nothing is sent
    expect(t.sent).toHaveLength(3);
  });

  it("an unanswered card goes away after 30 seconds and says so, which is not an Ignore", () => {
    vi.useFakeTimers();
    const t = rig();
    t.store.handle(todo);
    vi.advanceTimersByTime(CARD_MS - 1);
    expect(t.store.get().card).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(t.store.get().card).toBeNull();
    expect(t.sent).toEqual([{ type: "companion.suggest.action", action: "expire", id: "sg_2" }]);
  });

  it("a card being filled is not expired under the user", () => {
    vi.useFakeTimers();
    const t = rig();
    t.store.handle(draft);
    t.store.press("apply");
    vi.advanceTimersByTime(CARD_MS * 2);
    expect(t.store.get().card).not.toBeNull();
    expect(t.sent.map((m) => m.action)).toEqual(["apply"]);
  });
});

describe("the to-do list", () => {
  it("shows nothing with no to-dos, then a count chip and the list, and Done removes one", () => {
    const t = rig();
    expect(t.html()).toBe("");
    t.store.handle({ type: "companion.suggest", state: "todos", items: [{ id: "todo_1", text: "Send Ana the budget" }, { id: 7 }, { id: "todo_2", text: "Call the bank" }] });
    expect(t.html()).toContain("To-dos <b>2</b>");
    expect(t.html()).not.toContain("Call the bank"); // closed until opened
    t.store.togglePanel();
    expect(t.html()).toContain("Call the bank");
    t.store.todoDone("todo_1");
    expect(t.sent).toEqual([{ type: "companion.suggest.action", action: "todo-done", todo: "todo_1" }]);
    expect(t.store.get().todos.map((x) => x.id)).toEqual(["todo_2"]);
  });

  it("the feature asks for the list when it starts and listens until it stops", () => {
    const sent: BridgeMessage[] = [];
    let listener: (m: BridgeMessage) => void = () => {};
    const off = vi.fn();
    const feature = createSuggestFeature();
    const stop = feature.start!({ dispatch() {}, send: (m) => void sent.push(m), subscribe: (l) => ((listener = l), off) }) as () => void;
    expect(sent).toEqual([{ type: "companion.suggest.action", action: "todos" }]);
    listener(draft);
    expect(renderToStaticMarkup(createElement(feature.View!))).toContain("Reply to Ana");
    stop();
    expect(off).toHaveBeenCalled();
    expect(renderToStaticMarkup(createElement(feature.View!))).toBe("");
  });
});
