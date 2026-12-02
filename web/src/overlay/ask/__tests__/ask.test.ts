import { describe, expect, it, vi } from "vitest";
import { createAskStore } from "../store";

function setup(reply: { ok: boolean; status: number; body: unknown }) {
  const sent: Record<string, unknown>[] = [];
  const calls: { url: string; init: RequestInit }[] = [];
  const store = createAskStore({
    send: (m) => void sent.push(m as Record<string, unknown>),
    fetch: vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: reply.ok, status: reply.status, json: async () => reply.body };
    }),
  });
  store.handle({ type: "office.backend", url: "http://127.0.0.1:9/", token: "tkn" });
  return { store, sent, calls };
}

describe("the ask box", () => {
  it("opens, takes the keys, and gives them back", () => {
    const { store, sent } = setup({ ok: true, status: 200, body: {} });
    store.handle({ type: "companion.local.ask.open", via: "hover" });
    expect(store.get().open).toBe(true);
    expect(sent).toContainEqual({ type: "companion.local.ask.keys", on: true });
    store.handle({ type: "companion.local.ask.open", via: "hover" });
    expect(sent.filter((m) => m.type === "companion.local.ask.keys")).toHaveLength(1);
    vi.useFakeTimers();
    store.close();
    expect(sent.at(-1)).toEqual({ type: "companion.local.ask.keys", on: false });
    expect(store.get().leaving).toBe(true);
    vi.advanceTimersByTime(500);
    expect(store.get().open).toBe(false);
    vi.useRealTimers();
  });

  it("asks the backend with its token and keeps the turn", async () => {
    const { store, calls } = setup({ ok: true, status: 200, body: { say: "Opening Mail.", done: ["Opened Mail"] } });
    await store.ask("  open mail ");
    expect(calls[0].url).toBe("http://127.0.0.1:9/companion/local/request");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tkn");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ text: "open mail" });
    const t = store.get().turns[0];
    expect(t).toMatchObject({ text: "open mail", say: "Opening Mail.", done: ["Opened Mail"], pending: false });
    expect(store.get().busy).toBe(false);
  });

  it("says why in words when the backend refuses", async () => {
    const { store } = setup({ ok: false, status: 409, body: { detail: "mode-off" } });
    await store.ask("hi");
    expect(store.get().turns[0].error).toMatch(/Private Intelligence is off/);
  });

  it("closes on stop everything", () => {
    const { store } = setup({ ok: true, status: 200, body: {} });
    store.open("hotkey");
    store.handle({ type: "companion.stopAll" });
    expect(store.get().leaving).toBe(true);
  });
});
