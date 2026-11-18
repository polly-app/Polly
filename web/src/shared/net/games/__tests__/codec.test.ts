import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tt } from "..";
import { botMatch } from "./bot";

const def = tt.tableTennis;

/** States from a real match, at various phases. */
function states(): tt.TTState[] {
  const out: tt.TTState[] = [];
  let s = def.init(42);
  for (let i = 0; i < 900; i++) {
    s = def.step(s, i % 2 ? [null, null] : [tt.mouseToPose(0, (i % 7) / 7, 0.3), tt.mouseToPose(1, 0.6, (i % 5) / 5)]).s;
    if (i % 37 === 0) out.push(s);
  }
  out.push(botMatch(8, { swing: 3, miss: 0.2 }).s);
  return out;
}

function expectNear(a: tt.TTState, b: tt.TTState) {
  const { ball: ba, paddles: pa, ...ra } = a;
  const { ball: bb, paddles: pb, ...rb } = b;
  expect(ra).toEqual(rb);
  expect(ba.live).toBe(bb.live);
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(ba.p[i] - bb.p[i])).toBeLessThanOrEqual(0.0005 + 1e-12);
    expect(Math.abs(ba.v[i] - bb.v[i])).toBeLessThanOrEqual(0.0005 + 1e-12);
    for (const k of [0, 1] as const) {
      expect(Math.abs(pa[k].p[i] - pb[k].p[i])).toBeLessThanOrEqual(0.0005 + 1e-12);
      expect(Math.abs(pa[k].n[i] - pb[k].n[i])).toBeLessThanOrEqual(0.002);
    }
  }
  expect(pa.map((p) => p.at)).toEqual(pb.map((p) => p.at));
}

describe("codec", () => {
  it("round-trips states to within a millimetre", () => {
    const all = states();
    expect(new Set(all.map((s) => s.phase)).size).toBeGreaterThanOrEqual(4);
    for (const s of all) {
      const wire = JSON.parse(JSON.stringify(def.encode(s)));
      const back = def.decode(wire);
      expect(back).not.toBeNull();
      expectNear(back as tt.TTState, s);
    }
  });

  it("is compact", () => {
    for (const s of states()) expect(JSON.stringify(def.encode(s)).length).toBeLessThan(260);
  });

  it("rejects anything malformed and never throws", () => {
    const good = tt.encode(def.init(1));
    const bad: unknown[] = [
      null, 3, "x", [], {},
      { ...good, ph: 9 },
      { ...good, t: -1 },
      { ...good, t: 1.5 },
      { ...good, b: good.b.slice(0, 6) },
      { ...good, b: [...good.b.slice(0, 6), 2] },
      { ...good, b: [NaN, ...good.b.slice(1)] },
      { ...good, pd: [good.pd[0]] },
      { ...good, r: [...good.r.slice(0, 2), 2, ...good.r.slice(3)] },
      { ...good, r: [...good.r.slice(0, 4), 5, ...good.r.slice(5)] },
      { ...good, r: [-1, ...good.r.slice(1)] },
    ];
    for (const x of bad) expect(def.decode(x)).toBeNull();
    fc.assert(fc.property(fc.anything(), (x) => { expect(() => def.decode(x)).not.toThrow(); }));
  });
});

describe("guards", () => {
  it("validPose: clamps speed, normalises the face, rejects junk", () => {
    const p = def.validInput({ p: [-1.7, 1, 0], n: [2, 0, 0], v: [100, 0, 0], extra: 1 });
    expect(p).toEqual({ p: [-1.7, 1, 0], n: [1, 0, 0], v: [tt.PADDLE_MAX_SPEED, 0, 0] });
    for (const x of [null, {}, { p: [0, 0], n: [1, 0, 0], v: [0, 0, 0] }, { p: [0, 0, 0], n: [0, 0, 0], v: [0, 0, 0] }, { p: [0, 0, 99], n: [1, 0, 0], v: [0, 0, 0] }, { p: [0, 0, 0], n: [1, 0, 0], v: [0, Infinity, 0] }, { p: ["0", 0, 0], n: [1, 0, 0], v: [0, 0, 0] }])
      expect(def.validInput(x)).toBeNull();
  });

  it("validClaim: needs an integer tick, a pose and a sane velocity", () => {
    const c = { tick: 12, pose: { p: [-1.6, 1, 0], n: [0, 0, 3] }, vel: [4, 0, 0] };
    expect(def.validClaim(c)).toEqual({ tick: 12, pose: { p: [-1.6, 1, 0], n: [0, 0, 1] }, vel: [4, 0, 0] });
    for (const x of [{ ...c, tick: -1 }, { ...c, tick: 1.5 }, { ...c, tick: "1" }, { ...c, pose: null }, { ...c, vel: [500, 0, 0] }, { ...c, pose: { p: [0, 0, 0] } }])
      expect(def.validClaim(x)).toBeNull();
  });

  it("validPhoneInput: normalises q and caps the rate", () => {
    const r = tt.validPhoneInput({ q: [0, 0, 0, 2], rate: [10000, -10000, 5] });
    expect(r).toEqual({ q: [0, 0, 0, 1], rate: [4000, -4000, 5] });
    for (const x of [null, { q: [0, 0, 0], rate: [0, 0, 0] }, { q: [0, 0, 0, 0], rate: [0, 0, 0] }, { q: [0, 0, 0, 1] }, { q: [0, 0, NaN, 1], rate: [0, 0, 0] }])
      expect(tt.validPhoneInput(x)).toBeNull();
  });

  it("never throw on anything", () => {
    fc.assert(
      fc.property(fc.anything(), (x) => {
        expect(() => [def.validInput(x), def.validClaim(x), tt.validPhoneInput(x)]).not.toThrow();
      }),
    );
  });
});
