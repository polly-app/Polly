// Feature: hq-interior-lobby-lift-floors, Property 20: The mode lock blocks only the world request
import fc from "fast-check";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";

type CreateModeStore = typeof import("../mode").createModeStore;
let createModeStore: CreateModeStore;

beforeAll(async () => {
  // bridge.ts registers `window.polly` when it loads; give it a window to register on.
  vi.stubGlobal("window", {});
  ({ createModeStore } = await import("../mode"));
});

type Op = "world" | "explore" | "toggle" | "lock" | "unlock";
const ops = (kinds: readonly Op[]) => fc.array(fc.constantFrom(...kinds), { maxLength: 60 });

/** The store as it behaved before the lock existed (plus the lock rule, which a test turns on or off). */
function reference(sequence: Op[], lockAllowed: boolean) {
  let mode: "explore" | "world" = "explore";
  let locked = false;
  const sent: string[] = [];
  const set = (next: "explore" | "world") => {
    if (next === mode) return;
    if (next === "world" && locked) return;
    mode = next;
    sent.push(next);
  };
  for (const op of sequence) {
    if (op === "world" || op === "explore") set(op);
    else if (op === "toggle") set(mode === "explore" ? "world" : "explore");
    else if (op === "lock" && lockAllowed && mode === "explore") locked = true;
    else if (op === "unlock" && lockAllowed) locked = false;
  }
  return { mode, sent };
}

function run(sequence: Op[]) {
  const sent: string[] = [];
  const modes: string[] = [];
  const store = createModeStore({ send: (m: BridgeMessage) => void sent.push(String(m.mode)) });
  for (const op of sequence) {
    if (op === "world" || op === "explore") store.set(op);
    else if (op === "toggle") store.toggle();
    // The runtime only locks while in explore mode.
    else if (op === "lock" && store.get() === "explore") store.lockExplore(true);
    else if (op === "unlock") store.lockExplore(false);
    if (store.isLocked()) modes.push(store.get());
  }
  return { mode: store.get(), sent, modes };
}

describe("Property 20: lockExplore", () => {
  it("never reaches world view while locked, and matches the rule on any sequence", () => {
    fc.assert(
      fc.property(ops(["world", "explore", "toggle", "lock", "unlock"]), (sequence) => {
        const got = run(sequence);
        const want = reference(sequence, true);
        expect(got.mode).toBe(want.mode);
        expect(got.sent).toEqual(want.sent);
        expect(got.modes.every((m) => m === "explore")).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("behaves exactly like the original store when the lock is never used", () => {
    fc.assert(
      fc.property(ops(["world", "explore", "toggle"]), (sequence) => {
        const got = run(sequence);
        const want = reference(sequence, false);
        expect(got.mode).toBe(want.mode);
        expect(got.sent).toEqual(want.sent);
      }),
      { numRuns: 200 },
    );
  });

  it("does not call onChange or send for a blocked world request", () => {
    const send = vi.fn();
    const onChange = vi.fn();
    const store = createModeStore({ send, onChange });
    store.lockExplore(true);
    store.set("world");
    store.toggle();
    expect(store.get()).toBe("explore");
    expect(send).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("clears the lock when explore fails to load, so world view can take over", () => {
    const store = createModeStore({ send: vi.fn() });
    store.lockExplore(true);
    store.setAvailability("failed");
    expect(store.isLocked()).toBe(false);
    expect(store.get()).toBe("world");
  });
});
