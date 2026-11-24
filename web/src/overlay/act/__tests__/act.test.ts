import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";
import { answer, createActFeature, createAskStore } from "../register";

afterEach(() => vi.unstubAllGlobals());

describe("the Allow / Deny card", () => {
  it("shows the ask the app sends, and Allow posts companion.approve to messageHandlers.polly", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal("window", { webkit: { messageHandlers: { polly: { postMessage: (m: unknown) => posted.push(m) } } } });
    const { send, subscribe } = await import("../../../shared/bridge");
    const store = createAskStore();
    const feature = createActFeature(store);
    const stop = feature.start!({ dispatch() {}, send, subscribe }) as () => void;

    (window as unknown as { polly: { receive(m: BridgeMessage): void } }).polly.receive({ type: "companion.ask", askId: "cask_1", title: "Click Send", body: "Mail: Send" });
    expect(store.get()).toEqual([{ askId: "cask_1", title: "Click Send", body: "Mail: Send" }]);

    answer(store, send, "cask_1", true);
    expect(posted).toEqual([{ type: "companion.approve", askId: "cask_1" }]);
    expect(store.get()).toEqual([]);
    stop();
  });

  it("Deny posts companion.deny, a repeated ask shows once, an ended ask goes away", () => {
    const sent: BridgeMessage[] = [];
    const store = createAskStore();
    let listener: (m: BridgeMessage) => void = () => {};
    createActFeature(store).start!({ dispatch() {}, send: (m) => void sent.push(m), subscribe: (l) => ((listener = l), () => {}) });
    listener({ type: "companion.ask", askId: "a", title: "t", body: "b" });
    listener({ type: "companion.ask", askId: "a", title: "t", body: "b" });
    listener({ type: "companion.ask", askId: "b", title: "t", body: "b" });
    expect(store.get().map((a) => a.askId)).toEqual(["a", "b"]);
    listener({ type: "companion.askEnded", askId: "b" });
    answer(store, (m) => void sent.push(m), "a", false);
    expect(sent).toEqual([{ type: "companion.deny", askId: "a" }]);
    expect(store.get()).toEqual([]);
  });
});
