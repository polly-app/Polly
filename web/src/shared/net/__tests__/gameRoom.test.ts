import { describe, expect, it } from "vitest";
import { parseGameClientMessage, parseGameServerMessage, parsePadClientMessage, parsePadServerMessage, PAD_CODE } from "../gameRoom";

const j = (v: unknown) => JSON.stringify(v);

describe("game client guards", () => {
  it("accepts and clamps the station messages", () => {
    expect(parseGameClientMessage(j({ t: "g-join", st: "chess1", seat: 1 }))).toEqual({ t: "g-join", st: "chess1", seat: 1 });
    expect(parseGameClientMessage(j({ t: "g-join", st: "pool" }))).toBeNull();
    expect(parseGameClientMessage(j({ t: "g-start", st: "bowling", opts: { frames: 5, clock: "x" } }))).toEqual({ t: "g-start", st: "bowling", opts: { frames: 5 } });
    expect(parseGameClientMessage(j({ t: "g-aim", st: "darts", v: [9, -9] }))).toEqual({ t: "g-aim", st: "darts", v: [0.25, -0.25] });
    expect(parseGameClientMessage(j({ t: "g-aim", st: "chess1", v: [0, 0] }))).toBeNull();
    expect(parseGameClientMessage(j({ t: "g-agent", st: "darts", agentId: "a", name: "A", look: "x" }))).toBeNull();
    expect(parseGameClientMessage(j({ t: "g-agent", st: "chess2", agentId: "agent-1", name: " Ava\u0007 ", look: "Business_Female_02" }))).toEqual({
      t: "g-agent",
      st: "chess2",
      agentId: "agent-1",
      name: "Ava",
      look: "Business_Female_02",
    });
    expect(parseGameClientMessage(j({ t: "hello" }))).toBeNull();
    expect(parseGameClientMessage("not json")).toBeNull();
  });

  it("checks each game's actions against its station", () => {
    expect(parseGameClientMessage(j({ t: "g-act", st: "chess1", a: { k: "move", uci: "e2e4", remark: "x".repeat(500) }, asAgent: true }))).toEqual({
      t: "g-act",
      st: "chess1",
      a: { k: "move", uci: "e2e4", remark: "x".repeat(140) },
      asAgent: true,
    });
    expect(parseGameClientMessage(j({ t: "g-act", st: "chess1", a: { k: "move", uci: "e2e9" } }))).toBeNull();
    expect(parseGameClientMessage(j({ t: "g-act", st: "darts", a: { k: "move", uci: "e2e4" } }))).toBeNull();
    expect(parseGameClientMessage(j({ t: "g-act", st: "darts", a: { k: "throw", aim: [0, 1], power: 3, wobble: -1 } }))).toEqual({
      t: "g-act",
      st: "darts",
      a: { k: "throw", aim: [0, 0.25], power: 1, wobble: 0 },
    });
    expect(parseGameClientMessage(j({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 2, aim: -1, speed: 99, curve: 0.5 } } }))).toEqual({
      t: "g-act",
      st: "bowling",
      a: { k: "throw", input: { stand: 0.45, aim: -0.12, speed: 11, curve: 0.5 } },
    });
    expect(parseGameClientMessage(j({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 9, w: 0, p: [0, 0] }, { c: 2, w: 1, p: [-5, 2000, 3.4, 4] }] } }))).toEqual({
      t: "g-act",
      st: "draw",
      a: { k: "strokes", s: [{ c: 2, w: 1, p: [0, 1000, 3, 4] }] },
    });
    expect(parseGameClientMessage(j({ t: "g-act", st: "draw", a: { k: "guess", text: "   " } }))).toBeNull();
  });

  it("stroke batches over 2 KB are dropped whole", () => {
    const p = Array.from({ length: 600 }, (_, i) => i);
    expect(parseGameClientMessage(j({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 0, w: 0, p }] } }))).toBeNull();
  });

  it("pad sockets send pairing, throws and aim only", () => {
    const secret = "0123456789abcdef0123456789abcdef";
    expect(parsePadClientMessage(j({ t: "pad-hello", secret }))).toEqual({ t: "pad-hello", secret });
    expect(parsePadClientMessage(j({ t: "pad-hello", secret: "nope" }))).toBeNull();
    expect(parsePadClientMessage(j({ t: "pad-resume", token: secret }))).toEqual({ t: "pad-resume", token: secret });
    expect(parsePadClientMessage(j({ t: "g-join", st: "darts" }))).toBeNull();
    expect(parsePadClientMessage(j({ t: "g-pad-code" }))).toBeNull();
    expect(parsePadClientMessage(j({ t: "g-aim", st: "bowling", v: [0.1, 0] }))).toEqual({ t: "g-aim", st: "bowling", v: [0.1, 0] });
  });
});

describe("game server guards", () => {
  it("views, events, board and pad codes", () => {
    const v = { st: "darts", phase: "lobby", seats: [{ kind: "person", id: "ab", name: "Ada" }, { kind: "alien" }], game: null, notice: null, pads: ["ab", 3], opts: {} };
    expect(parseGameServerMessage(j({ t: "g-view", v }))).toEqual({ t: "g-view", v: { ...v, seats: [v.seats[0]], pads: ["ab"] } });
    expect(parseGameServerMessage(j({ t: "g-view", v: { ...v, phase: "nap" } }))).toBeNull();
    expect(parseGameServerMessage(j({ t: "g-event", st: "draw", ev: { k: "got", who: "ab", name: "Ada", points: 90 } }))?.t).toBe("g-event");
    const code = "0123456789ABCDEFGHJKMNPQ".slice(0, 16) + ".0123456789abcdef0123456789abcdef";
    expect(PAD_CODE.test(code)).toBe(true);
    expect(parseGameServerMessage(j({ t: "g-pad-code", code, exp: 5 }))).toEqual({ t: "g-pad-code", code, exp: 5 });
    expect(parseGameServerMessage(j({ t: "g-pad-code", code: "x.y", exp: 5 }))).toBeNull();
    const board = { day: "2026-11-24", now: [{ st: "chess1", line: "Chess: Ada vs Bo" }], bests: { chessWins: { name: "Ada", n: 2 }, bowlingHigh: null, dartsCheckout: null, drawTop: null } };
    expect(parseGameServerMessage(j({ t: "g-board", b: board }))).toEqual({ t: "g-board", b: board });
  });

  it("pad server messages", () => {
    expect(parsePadServerMessage(j({ t: "pad-view", mode: "darts", line: "Ada 301", myTurn: true, ownerHere: true }))).toEqual({ t: "pad-view", mode: "darts", line: "Ada 301", myTurn: true, ownerHere: true });
    expect(parsePadServerMessage(j({ t: "pad-view", mode: "chess", line: "", myTurn: true, ownerHere: true }))).toBeNull();
    expect(parsePadServerMessage(j({ t: "pad-bye", why: "used" }))).toEqual({ t: "pad-bye", why: "used" });
  });
});
