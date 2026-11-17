import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  cleanName,
  codeHint,
  formatCode,
  makeCode,
  MAX_MESSAGE_BYTES,
  NAME_MAX,
  parseClientMessage,
  parseCode,
  parseServerMessage,
  type PeerState,
  sameSpace,
  spaceKey,
  WORLD_LIMIT,
} from "../index";

const state = (over: Partial<PeerState> = {}): PeerState => ({
  p: [1, 0, 2],
  yaw: 0.5,
  anim: "walk",
  spd: 1.4,
  air: 0,
  sp: { k: "building", id: "hq", level: 3 },
  seq: 7,
  ...over,
});

describe("codes", () => {
  it("makes 16 characters from the alphabet, 80 bits", () => {
    for (let i = 0; i < 50; i++) {
      const c = makeCode();
      expect(c).toHaveLength(CODE_LENGTH);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
    }
    expect(Math.log2(CODE_ALPHABET.length) * CODE_LENGTH).toBe(80);
  });

  it("parses what it formats, from links too, in any case", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 16, maxLength: 16 }), (bytes) => {
        const c = makeCode(() => bytes);
        expect(parseCode(c)).toBe(c);
        expect(parseCode(formatCode(c).toLowerCase())).toBe(c);
        expect(parseCode(`https://polly.pollyos.workers.dev/join/${formatCode(c)}`)).toBe(c);
        expect(parseCode(`https://x.dev/office.html?join=${c}&a=1`)).toBe(c);
      }),
    );
  });

  it("folds look-alikes and rejects junk", () => {
    expect(parseCode("oooo-iiii-llll-0000")).toBe("0000111111110000");
    expect(parseCode("ABCD")).toBeNull();
    expect(parseCode("ABCD-EFGH-JKMN-PQRU")).toBeNull(); // U is not in the alphabet
    expect(parseCode("")).toBeNull();
  });

  it("formats in groups of four and logs only the first", () => {
    expect(formatCode("ABCDEFGHJKMNPQRS")).toBe("ABCD-EFGH-JKMN-PQRS");
    expect(codeHint("ABCDEFGHJKMNPQRS")).toBe("ABCD…");
  });
});

describe("names", () => {
  it("trims, strips control and bidi characters, caps the length", () => {
    expect(cleanName("  Ada  ")).toBe("Ada");
    expect(cleanName("A\u0000d‮a\n")).toBe("Ada");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName(42)).toBeNull();
    expect(Array.from(cleanName("x".repeat(100)) ?? "")).toHaveLength(NAME_MAX);
  });
});

describe("client messages", () => {
  it("accepts a hello and a state", () => {
    const hello = parseClientMessage(JSON.stringify({ t: "hello", v: 1, name: "Ada", look: { avatar: "Business_Male_02" }, resume: "abcdefghijklmnop1234" }));
    expect(hello).toEqual({ t: "hello", v: 1, name: "Ada", look: { avatar: "Business_Male_02" }, resume: "abcdefghijklmnop1234" });
    expect(parseClientMessage(JSON.stringify({ t: "state", s: state() }))).toEqual({ t: "state", s: state() });
  });

  it("refuses looks that are not plain ids", () => {
    for (const avatar of ["https://evil/x.glb", "../x", "", "a b"]) {
      expect(parseClientMessage(JSON.stringify({ t: "hello", v: 1, name: "Ada", look: { avatar } }))).toBeNull();
    }
  });

  it("drops a bad resume token but keeps the hello", () => {
    const m = parseClientMessage(JSON.stringify({ t: "hello", v: 1, name: "Ada", look: { avatar: "A" }, resume: "<script>" }));
    expect(m).toEqual({ t: "hello", v: 1, name: "Ada", look: { avatar: "A" } });
  });

  it("drops junk, unknown types and oversize messages", () => {
    expect(parseClientMessage("not json")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "nope" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify([1, 2]))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "state", s: { ...state(), anim: "dance" } }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "state", s: { ...state(), sp: { k: "building", id: "../x", level: 1 } } }))).toBeNull();
    const big = JSON.stringify({ t: "hello", v: 1, name: "x".repeat(MAX_MESSAGE_BYTES), look: { avatar: "A" } });
    expect(parseClientMessage(big)).toBeNull();
  });

  it("clamps any numbers into sane ranges", () => {
    fc.assert(
      fc.property(
        fc.tuple(fc.double(), fc.double(), fc.double()),
        fc.double(),
        fc.double(),
        fc.double(),
        fc.integer({ min: -5, max: 500 }),
        (p, yaw, spd, air, level) => {
          const raw = JSON.stringify({ t: "state", s: { ...state(), p, yaw, spd, air, sp: { k: "building", id: "hq", level } } });
          const m = parseClientMessage(raw);
          if (!p.every(Number.isFinite) || ![yaw, spd, air].every(Number.isFinite)) {
            // JSON turns NaN and Infinity into null, which the guard refuses.
            expect(m).toBeNull();
            return;
          }
          expect(m?.t).toBe("state");
          if (m?.t !== "state") return;
          for (const v of m.s.p) expect(Math.abs(v)).toBeLessThanOrEqual(WORLD_LIMIT);
          expect(Math.abs(m.s.yaw)).toBeLessThanOrEqual(Math.PI + 0.01);
          expect(m.s.spd).toBeGreaterThanOrEqual(0);
          expect(m.s.air).toBeGreaterThanOrEqual(0);
          expect(m.s.air).toBeLessThanOrEqual(1);
          expect(m.s.sp.k === "building" && m.s.sp.level).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });
});

describe("server messages", () => {
  it("accepts welcome, joined, left, batch and error", () => {
    const peer = { id: "p1", name: "Ada", look: { avatar: "A" }, s: null };
    expect(parseServerMessage(JSON.stringify({ t: "welcome", selfId: "me", resume: "r", peers: [peer], serverTime: 5 }))?.t).toBe("welcome");
    expect(parseServerMessage(JSON.stringify({ t: "joined", peer }))).toEqual({ t: "joined", peer });
    expect(parseServerMessage(JSON.stringify({ t: "left", id: "p1" }))).toEqual({ t: "left", id: "p1" });
    expect(parseServerMessage(JSON.stringify({ t: "error", code: "full" }))).toEqual({ t: "error", code: "full" });
    expect(parseServerMessage(JSON.stringify({ t: "error", code: "boom" }))).toBeNull();
  });

  it("keeps the good entries of a batch and drops the bad ones", () => {
    const m = parseServerMessage(JSON.stringify({ t: "batch", serverTime: 1, states: [["a", state()], ["b", { nope: 1 }], ["bad id!", state()]] }));
    expect(m).toEqual({ t: "batch", serverTime: 1, states: [["a", state()]] });
  });

  it("drops peers whose names would be empty after cleaning", () => {
    const m = parseServerMessage(JSON.stringify({ t: "welcome", selfId: "me", resume: "r", serverTime: 1, peers: [{ id: "x", name: "\u0000", look: { avatar: "A" }, s: null }] }));
    expect(m?.t === "welcome" && m.peers).toEqual([]);
  });
});

describe("spaces", () => {
  it("compares and keys spaces", () => {
    expect(sameSpace({ k: "island" }, { k: "island" })).toBe(true);
    expect(sameSpace({ k: "island" }, { k: "building", id: "hq", level: 0 })).toBe(false);
    expect(sameSpace({ k: "building", id: "hq", level: 2 }, { k: "building", id: "hq", level: 2 })).toBe(true);
    expect(sameSpace({ k: "building", id: "hq", level: 2 }, { k: "building", id: "t1", level: 2 })).toBe(false);
    expect(spaceKey({ k: "building", id: "hq", level: 2 })).toBe("hq:2");
  });
});
