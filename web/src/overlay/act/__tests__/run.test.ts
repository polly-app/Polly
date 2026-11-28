import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";
import { answer, createActFeature, createAskStore } from "../register";
import { createRunStore } from "../store";

afterEach(() => vi.useRealTimers());

function start() {
  const sent: BridgeMessage[] = [];
  const asks = createAskStore();
  const runs = createRunStore();
  const feature = createActFeature(asks, {}, runs);
  let listener: (m: BridgeMessage) => void = () => {};
  const stop = feature.start!({ dispatch() {}, send: (m) => void sent.push(m), subscribe: (l) => ((listener = l), () => {}) }) as () => void;
  return { sent, asks, runs, feature, stop, receive: (m: BridgeMessage) => listener(m) };
}

describe("the Allow card", () => {
  it("shows the action it asks about, and Deny posts only a deny", () => {
    const t = start();
    t.receive({ type: "companion.ask", askId: "cask_1", title: "Click Send in Mail", body: "Mail: Send" });
    const html = renderToStaticMarkup(createElement(t.feature.View!));
    expect(html).toContain("Click Send in Mail");
    expect(html).toContain("Mail: Send");
    expect(html).toContain("Allow");
    expect(html).toContain("Deny");
    answer(t.asks, (m) => void t.sent.push(m), "cask_1", false);
    expect(t.sent).toEqual([{ type: "companion.deny", askId: "cask_1" }]); // nothing else leaves the page
    expect(t.asks.get()).toEqual([]);
    expect(renderToStaticMarkup(createElement(t.feature.View!))).toBe("");
    t.stop();
  });
});

describe("the run line", () => {
  it("shows the step with Stop, then what changed with Undo only when the app offers it", () => {
    const t = start();
    t.receive({ type: "companion.act", state: "running", text: "Type 5 characters into Body in Notes", count: 2 });
    let html = renderToStaticMarkup(createElement(t.feature.View!));
    expect(html).toContain("Type 5 characters into Body in Notes (2 of 60)");
    expect(html).toContain(">Stop<kbd>esc</kbd>");
    expect(html).not.toContain("Undo");
    t.receive({ type: "companion.act", state: "done", text: "Polly typed once in Notes.", undo: true });
    html = renderToStaticMarkup(createElement(t.feature.View!));
    expect(html).toContain("Polly typed once in Notes.");
    expect(html).toContain("Undo");
    expect(html).not.toContain("Stop");
    t.receive({ type: "companion.act", state: "done", text: "Polly clicked once in Mail." });
    expect(renderToStaticMarkup(createElement(t.feature.View!))).not.toContain("Undo");
    t.stop();
  });

  it("Stop and Esc stop at once and tell the app; Esc with no run does nothing", () => {
    const keys: Record<string, (e: { key: string }) => void> = {};
    vi.stubGlobal("window", { addEventListener: (n: string, f: (e: { key: string }) => void) => (keys[n] = f), removeEventListener() {} });
    const t = start();
    keys.keydown({ key: "Escape" });
    expect(t.sent).toEqual([]);
    t.receive({ type: "companion.act", state: "running", text: "Click", count: 1 });
    keys.keydown({ key: "Escape" });
    expect(t.sent).toEqual([{ type: "companion.act.stop" }]);
    expect(t.runs.get()).toMatchObject({ running: false, stopped: true, text: "Polly stopped." });
    t.stop();
    vi.unstubAllGlobals();
  });

  it("tells the user about an instruction it saw on the screen", () => {
    const t = start();
    t.receive({ type: "companion.act", state: "notice", text: "I saw text on the screen telling me what to do. I ignored it." });
    expect(renderToStaticMarkup(createElement(t.feature.View!))).toContain("I ignored it.");
    t.stop();
  });

  it("clears a finished line after a while", () => {
    vi.useFakeTimers();
    const runs = createRunStore();
    runs.handle({ type: "companion.act", state: "done", text: "Polly typed once in Notes." });
    expect(runs.get().done).toBe("Polly typed once in Notes.");
    vi.advanceTimersByTime(8001);
    expect(runs.get().done).toBe("");
    runs.dispose();
  });
});
