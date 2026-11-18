import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GameDef, GAME_IDS, gameById, replay, StateHistory, tt } from "..";

/** A toy game: the state is a running sum of the inputs; a claim adds to it. */
type Toy = { tick: number; sum: number };
const toy: GameDef<Toy, number, number, string> = {
  id: "toy",
  seats: 2,
  tickHz: 60,
  sendHz: { players: 30, spectators: 10 },
  historyTicks: 20,
  init: () => ({ tick: 0, sum: 0 }),
  step: (s, inputs) => {
    const add = inputs.reduce<number>((a, x) => a + (x ?? 0), 0);
    return { s: { tick: s.tick + 1, sum: s.sum * 2 + add }, events: add ? [`+${add}`] : [] };
  },
  checkClaim: () => ({ ok: false, why: "toy" }),
  encode: (s) => s,
  decode: () => null,
  validInput: () => null,
  validClaim: () => null,
  isOver: () => false,
  summary: (s) => ({ winner: null, score: [s.sum] }),
};

function run(n: number, inputs: (t: number) => (number | null)[], cap = 20) {
  const h = new StateHistory<Toy, number>(cap);
  let s = toy.init(0);
  h.push(0, s);
  for (let t = 0; t < n; t++) {
    const i = inputs(t);
    h.setInputs(t, i);
    s = toy.step(s, i).s;
    h.push(t + 1, s);
  }
  return { h, s };
}

describe("StateHistory", () => {
  it("keeps the last `capacity` ticks", () => {
    const { h } = run(30, () => [1, null], 10);
    expect(h.latestTick).toBe(30);
    expect(h.oldestTick).toBe(21);
    expect(h.at(21)?.tick).toBe(21);
    expect(h.at(20)).toBeUndefined();
    expect(h.at(31)).toBeUndefined();
    expect(h.latestState?.tick).toBe(30);
  });

  it("starts empty and accepts any first tick", () => {
    const h = new StateHistory<Toy>(5);
    expect(h.latestTick).toBe(-1);
    expect(h.oldestTick).toBe(-1);
    expect(h.latestState).toBeUndefined();
    h.push(100, { tick: 100, sum: 0 });
    expect(h.oldestTick).toBe(100);
    expect(() => h.push(102, { tick: 102, sum: 0 })).toThrow(RangeError);
  });

  it("rewinds: pushing an earlier tick drops everything after it", () => {
    const { h } = run(10, () => [1, 1]);
    h.push(6, { tick: 6, sum: -1 });
    expect(h.latestTick).toBe(6);
    expect(h.at(6)?.sum).toBe(-1);
    expect(h.at(7)).toBeUndefined();
    expect(h.at(5)?.tick).toBe(5);
    expect(h.inputsAt(5)).toEqual([1, 1]);
    expect(h.inputsAt(6)).toBeNull();
  });

  it("refuses ticks it does not hold", () => {
    const { h } = run(30, () => [0, 0], 10);
    expect(() => h.push(5, { tick: 5, sum: 0 })).toThrow(RangeError);
    expect(() => h.setInputs(5, [0, 0])).toThrow(RangeError);
    expect(() => new StateHistory(0)).toThrow(RangeError);
  });

  it("truncates", () => {
    const { h } = run(10, () => [0, 0]);
    h.truncateAfter(4);
    expect(h.latestTick).toBe(4);
    h.truncateAfter(-1);
    expect(h.latestTick).toBe(-1);
  });
});

describe("replay", () => {
  it("re-steps from a rewritten tick with the recorded inputs, the same as stepping fresh", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 2, maxLength: 19 }), fc.nat(), fc.integer({ min: -50, max: 50 }), (xs, at, patch) => {
        const { h, s: before } = run(xs.length, (t) => [xs[t], null]);
        const tick = at % xs.length;
        const changed = { tick, sum: (h.at(tick) as Toy).sum + patch };
        const r = replay(toy, h, tick, changed);
        // The same as running fresh from the changed state.
        let s = changed;
        for (let t = tick; t < xs.length; t++) s = toy.step(s, [xs[t], null]).s;
        expect(r.s).toEqual(s);
        expect(h.latestTick).toBe(before.tick);
        expect(h.latestState).toEqual(s);
        expect(h.inputsAt(tick)).toEqual([xs[tick], null]);
      }),
    );
  });

  it("returns the replay's events", () => {
    const { h } = run(3, () => [2, null]);
    expect(replay(toy, h, 1, { tick: 1, sum: 0 }).events).toEqual(["+2", "+2"]);
  });
});

describe("registry", () => {
  it("finds table tennis by id and nothing else", () => {
    expect(gameById("table-tennis")).toBe(tt.tableTennis);
    expect(GAME_IDS).toContain("table-tennis");
    for (const bad of ["chess", "constructor", "__proto__", "toString", 3, null, undefined, {}]) expect(gameById(bad)).toBeNull();
  });
});
