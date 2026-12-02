import { afterEach, describe, expect, it, vi } from "vitest";
import { createFillStore, place } from "../store";

afterEach(() => vi.useRealTimers());

describe("the fill card", () => {
  it("follows the app's states and sends the buttons back", () => {
    const sent: Record<string, unknown>[] = [];
    const s = createFillStore((m) => void sent.push(m as Record<string, unknown>));
    const rect = { x: 10, y: 20, w: 300, h: 30 };
    s.handle({ type: "companion.local.fill", state: "thinking", app: "Mail", rect });
    expect(s.get()).toMatchObject({ state: "thinking", app: "Mail", rect });
    s.handle({ type: "companion.local.fill", state: "draft", text: "Thursday works.", usedMemory: true });
    expect(s.get()).toMatchObject({ state: "draft", text: "Thursday works.", rect, usedMemory: true });
    s.accept();
    expect(sent).toEqual([{ type: "companion.local.fill.accept" }]);
    s.dismiss();
    expect(sent.at(-1)).toEqual({ type: "companion.local.fill.dismiss" });
    expect(s.get().state).toBe("hidden");
  });

  it("an error and done go by themselves", () => {
    vi.useFakeTimers();
    const s = createFillStore(() => undefined);
    s.handle({ type: "companion.local.fill", state: "error", text: "Polly never writes in password fields." });
    vi.advanceTimersByTime(4000);
    expect(s.get().state).toBe("hidden");
    s.handle({ type: "companion.local.fill", state: "done" });
    vi.advanceTimersByTime(1200);
    expect(s.get().state).toBe("hidden");
  });

  it("sits under the field, or above it near the bottom, inside the display", () => {
    const view = { w: 1440, h: 900 };
    const card = { w: 400, h: 140 };
    expect(place({ x: 100, y: 200, w: 300, h: 30 }, card, view)).toEqual({ left: 100, top: 238, above: false });
    const low = place({ x: 100, y: 820, w: 300, h: 30 }, card, view);
    expect(low.above).toBe(true);
    expect(low.top).toBe(820 - 140 - 8);
    expect(place({ x: 1400, y: 200, w: 30, h: 30 }, card, view).left).toBe(1440 - 400 - 12);
    expect(place(null, card, view)).toEqual({ left: 520, top: 52, above: false });
  });
});
