// Feature: hq-ceo-office-dollhouse-amenity, Property 11: The mode store follows the Ride_Gate model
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

type Mode = "explore" | "world";
type Availability = "loading" | "ready" | "failed";
type Op =
  | { kind: "world" }
  | { kind: "explore" }
  | { kind: "toggle" }
  | { kind: "avail"; a: Availability }
  | { kind: "gate"; interiorActive: boolean; ride: boolean };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.constant<Op>({ kind: "world" }),
  fc.constant<Op>({ kind: "explore" }),
  fc.constant<Op>({ kind: "toggle" }),
  fc.constantFrom<Availability>("loading", "ready", "failed").map((a): Op => ({ kind: "avail", a })),
  fc.record({ interiorActive: fc.boolean(), ride: fc.boolean() }).map((g): Op => ({ kind: "gate", ...g })),
);
const ops = fc.array(opArb, { maxLength: 80 });

/** The reference model: the original store plus the Ride_Gate, written independently of mode.ts. */
function model(sequence: Op[], gated: boolean) {
  let mode: Mode = "explore";
  let availability: Availability = "loading";
  let interiorActive = false;
  let ride = false;
  const sent: Mode[] = [];
  const set = (next: Mode, bypass: boolean) => {
    if (next === mode) return;
    if (next === "world" && !bypass && gated && interiorActive && ride) return;
    mode = next;
    sent.push(next);
  };
  const modes: Mode[] = [];
  for (const op of sequence) {
    if (op.kind === "world" || op.kind === "explore") set(op.kind, false);
    else if (op.kind === "toggle") {
      if (availability !== "failed") set(mode === "explore" ? "world" : "explore", false);
    } else if (op.kind === "avail") {
      availability = op.a;
      if (op.a === "failed") set("world", true);
    } else {
      interiorActive = op.interiorActive;
      ride = op.ride;
    }
    modes.push(mode);
  }
  return { mode, sent, modes };
}

function run(sequence: Op[], gated: boolean) {
  const sent: BridgeMessage[] = [];
  let changes = 0;
  let interiorActive = false;
  let ride = false;
  const store = createModeStore({
    send: (m) => void sent.push(m),
    onChange: () => void changes++,
    worldBlocked: gated ? () => interiorActive && ride : undefined,
  });
  const modes: Mode[] = [];
  for (const op of sequence) {
    if (op.kind === "world" || op.kind === "explore") store.set(op.kind);
    else if (op.kind === "toggle") store.toggle();
    else if (op.kind === "avail") store.setAvailability(op.a);
    else {
      interiorActive = op.interiorActive;
      ride = op.ride;
    }
    modes.push(store.get());
  }
  return { mode: store.get(), sent, changes, modes };
}

describe("Property 11: the mode store and the Ride_Gate", () => {
  it("matches the reference model, and sends office.mode exactly once per change", () => {
    fc.assert(
      fc.property(ops, (sequence) => {
        const got = run(sequence, true);
        const want = model(sequence, true);
        expect(got.mode).toBe(want.mode);
        expect(got.modes).toEqual(want.modes);
        expect(got.sent).toEqual(want.sent.map((mode) => ({ type: "office.mode", mode })));
        expect(got.changes).toBe(want.sent.length);
      }),
      { numRuns: 300 },
    );
  });

  it("equals the store without a gate when the player is never inside the HQ", () => {
    fc.assert(
      fc.property(ops, (raw) => {
        // Keep the interior inactive: outdoors a ride cannot exist, so the gate never closes.
        const sequence = raw.map((op): Op => (op.kind === "gate" ? { ...op, interiorActive: false } : op));
        const gated = run(sequence, true);
        const plain = run(sequence, false);
        expect(gated.modes).toEqual(plain.modes);
        expect(gated.sent).toEqual(plain.sent);
      }),
      { numRuns: 200 },
    );
  });

  it("does not change state, call onChange or send for a gated world request", () => {
    const send = vi.fn();
    const onChange = vi.fn();
    const store = createModeStore({ send, onChange, worldBlocked: () => true });
    store.set("world");
    store.toggle();
    expect(store.get()).toBe("explore");
    expect(send).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lets the failed availability bypass the gate", () => {
    const send = vi.fn();
    const store = createModeStore({ send, worldBlocked: () => true });
    store.setAvailability("failed");
    expect(store.get()).toBe("world");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "office.mode", mode: "world" });
  });

  it("still accepts an explore request while the gate is closed", () => {
    let blocked = false;
    const store = createModeStore({ send: vi.fn(), worldBlocked: () => blocked });
    store.set("world");
    blocked = true;
    store.set("explore");
    expect(store.get()).toBe("explore");
  });

  it("has no lock API left", () => {
    const store = createModeStore({ send: vi.fn() }) as Record<string, unknown>;
    expect(store.lockExplore).toBeUndefined();
    expect(store.isLocked).toBeUndefined();
  });
});
