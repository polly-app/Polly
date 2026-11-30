import { describe, expect, it } from "vitest";
import { devAreaNames, registerDevArea } from "../areas";
import { devHookAllowed } from "../enabled";
import { readAllAreas, readArea, toPlain } from "../plain";

describe("devHookAllowed", () => {
  it("needs ?dev and a dev build or the build flag", () => {
    expect(devHookAllowed("?dev", { DEV: true })).toBe(true);
    expect(devHookAllowed("?skipIntro&dev=1", { DEV: false, VITE_POLLY_DEV_HOOK: "1" })).toBe(true);
    expect(devHookAllowed("", { DEV: true })).toBe(false);
    expect(devHookAllowed("?devices", { DEV: true })).toBe(false);
    expect(devHookAllowed("?dev", { DEV: false })).toBe(false);
    expect(devHookAllowed("?dev", { DEV: false, VITE_POLLY_DEV_HOOK: "true" })).toBe(false);
  });
});

describe("area registry", () => {
  it("registers, lists sorted, replaces and removes", () => {
    const offB = registerDevArea("test-b", () => ({ b: 1 }));
    const offA = registerDevArea("test-a", () => ({ a: 1 }));
    expect(devAreaNames().filter((n) => n.startsWith("test-"))).toEqual(["test-a", "test-b"]);
    const offA2 = registerDevArea("test-a", () => ({ a: 2 }));
    expect(readArea("test-a")).toEqual({ a: 2 });
    offA(); // an old remover leaves the newer reader alone
    expect(readArea("test-a")).toEqual({ a: 2 });
    offA2();
    offB();
    expect(devAreaNames().some((n) => n.startsWith("test-"))).toBe(false);
  });

  it("names the areas when one is unknown, and reports a reader that throws", () => {
    const off = registerDevArea("test-boom", () => {
      throw new Error("no store");
    });
    expect(() => readArea("nope")).toThrow(/No area "nope". Areas: .*test-boom/);
    expect(readArea("test-boom")).toEqual({ error: "no store" });
    expect(readAllAreas()["test-boom"]).toEqual({ error: "no store" });
    off();
  });
});

describe("toPlain", () => {
  it("drops functions and three.js objects, keeps vectors and colours as values", () => {
    const vec = Object.assign(Object.create({ isVector3: true }), { x: 1.23456, y: 2, z: 3 });
    const mesh = { isObject3D: true, isMesh: true, children: [] };
    const colour = { isColor: true, getHexString: () => "ff8800" };
    expect(toPlain({ fn: () => 1, mesh, vec, colour, u: undefined, keep: "yes" })).toEqual({ vec: [1.235, 2, 3], colour: "#ff8800", keep: "yes" });
  });

  it("rounds numbers and turns non-finite ones, Maps, Sets and dates into JSON", () => {
    expect(toPlain({ n: 1 / 3, inf: Infinity, nan: NaN, m: new Map([[1, "a"]]), s: new Set([1, 2]), d: new Date(0) })).toEqual({
      n: 0.333,
      inf: null,
      nan: null,
      m: { "1": "a" },
      s: [1, 2],
      d: "1970-01-01T00:00:00.000Z",
    });
  });

  it("clips long strings, long lists, deep nesting and cycles", () => {
    const a: Record<string, unknown> = { name: "x".repeat(400) };
    a.self = a;
    const out = toPlain({ a, list: Array.from({ length: 60 }, (_, i) => i), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } } }) as Record<string, any>;
    expect(out.a.name).toMatch(/^x{300}… \(\+100 chars\)$/);
    expect(out.a.self).toBe("[cycle]");
    expect(out.list).toHaveLength(51);
    expect(out.list[50]).toBe("… (+10 more)");
    expect(out.deep.a.b.c.d.e).toBe("[deep]");
  });

  it("keeps the whole copy under the byte cap", () => {
    const big = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, "y".repeat(250)]));
    const out = toPlain(big, { bytes: 1000 }) as { clipped: boolean; bytes: number; json: string };
    expect(out.clipped).toBe(true);
    expect(out.bytes).toBeGreaterThan(1000);
    expect(out.json).toHaveLength(1000);
  });

  it("gives a shared (non-cyclic) object twice", () => {
    const shared = { v: 1 };
    expect(toPlain({ a: shared, b: shared })).toEqual({ a: { v: 1 }, b: { v: 1 } });
  });
});
