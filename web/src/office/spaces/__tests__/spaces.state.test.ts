import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubEvent } from "../../hub/contract";

// The tablet's source, faked: one space whose saved state the test changes, and the events it sends.
const hub = vi.hoisted(() => {
  const listeners = new Set<(e: HubEvent) => void>();
  const space = { id: "agent-ava", kind: "agent", ownerId: "agent-ava", title: "Board", summary: "", highlights: [], version: 2, createdAt: 0, updatedAt: 0, updatedBy: "agent-ava", size: 10, history: [], html: "<p>x</p>", state: { done: false } as Record<string, unknown> };
  return {
    space,
    gets: 0,
    emit: (e: HubEvent) => listeners.forEach((l) => l(e)),
    store: {
      start: async () => {},
      get: () => ({ status: { source: "backend" } }),
      subscribe: () => () => {},
      onEvent(l: (e: HubEvent) => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      async request(method: string, path: string) {
        if (method !== "GET") return {};
        if (path === "/spaces") return [hub.space];
        if (path === "/space-screens") return { screens: {} };
        hub.gets += 1;
        return structuredClone(hub.space);
      },
    },
  };
});
vi.mock("../../hub/hubStore", () => ({ hubStore: hub.store }));

const { spacesStore } = await import("../spacesStore");
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("saved state changed elsewhere", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    spacesStore.reset();
    hub.space.state = { done: false };
    spacesStore.start();
    await settle();
    await spacesStore.loadDoc("agent-ava");
    hub.gets = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("a loaded page takes the new state", async () => {
    hub.space.state = { done: true };
    hub.emit({ type: "space.state", id: "agent-ava" });
    await settle();
    expect(spacesStore.get().docs["agent-ava"]?.state).toEqual({ done: true });
  });

  it("the same state coming back leaves the page as it is", async () => {
    const before = spacesStore.get().docs["agent-ava"];
    hub.emit({ type: "space.state", id: "agent-ava" });
    await settle();
    expect(spacesStore.get().docs["agent-ava"]).toBe(before);
  });

  it("a save still waiting to go out wins", async () => {
    vi.useFakeTimers();
    spacesStore.saveState("agent-ava", { done: "mine" });
    hub.space.state = { done: "theirs" };
    hub.emit({ type: "space.state", id: "agent-ava" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hub.gets).toBe(0);
    expect(spacesStore.get().docs["agent-ava"]?.state).toEqual({ done: "mine" });
    await vi.advanceTimersByTimeAsync(400);
  });

  it("a page nothing shows is not fetched", async () => {
    hub.emit({ type: "space.state", id: "agent-bo" });
    await settle();
    expect(hub.gets).toBe(0);
  });
});
