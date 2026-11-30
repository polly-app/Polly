import { describe, expect, it } from "vitest";
import { padStrokesFit, parseGameClientMessage, parseGameServerMessage, parsePadClientMessage, parsePadServerMessage, parseRelayHostMessage, parseRelayServerMessage, PAD_CODE, type StationView } from "../gameRoom";
import { bowling, darts, draw, padViewFor, padWantsEvent, type PadStation } from "../games";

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

  it("pad views carry each game's detail, clamped", () => {
    const d = { k: "bowling", standing: 5000, frame: 3, frames: 7, ball: 9, me: 0, turn: 0, players: [{ name: "Ada", total: 999 }], marks: [["X"], ["7", "/"], ["?"]], totals: [20, null], done: false };
    const v = parsePadServerMessage(j({ t: "pad-view", mode: "bowling", line: "x", myTurn: true, ownerHere: true, d, at: 5 }));
    expect(v).toMatchObject({ t: "pad-view", at: 5, d: { k: "bowling", standing: 1023, frames: 10, ball: 3, players: [{ name: "Ada", total: 300 }], marks: [["X"], ["7", "/"], ["-"]], totals: [20, null] } });
    const dv = parsePadServerMessage(j({ t: "pad-view", mode: "darts", line: "", myTurn: false, ownerHere: true, d: { k: "darts", me: 0, turn: 0, players: [{ name: "Ada", left: 301 }], darts: [{ at: [0.01, 2], label: "T20" }, { at: "x" }], prev: false, prevSeat: 0, bust: false, winner: null } }));
    expect(dv).toMatchObject({ d: { darts: [{ at: [0.01, 0.5], label: "T20" }], winner: null } });
    expect(parsePadServerMessage(j({ t: "pad-view", mode: "draw", line: "", myTurn: false, ownerHere: true, d: { k: "draw", phase: "sleeping" } }))).toEqual({ t: "pad-view", mode: "draw", line: "", myTurn: false, ownerHere: true });
  });

  it("pad events and the relay's messages", () => {
    expect(parsePadServerMessage(j({ t: "pad-event", st: "bowling", ev: { k: "roll", seed: 1 } }))).toEqual({ t: "pad-event", st: "bowling", ev: { k: "roll", seed: 1 } });
    expect(parsePadServerMessage(j({ t: "pad-event", st: "chess1", ev: { k: "move" } }))).toBeNull();
    const key = "0123456789abcdef0123456789abcdef";
    expect(parseRelayHostMessage(j({ t: "r-hello", key, name: " Ada " }))).toEqual({ t: "r-hello", key, name: "Ada" });
    expect(parseRelayHostMessage(j({ t: "r-hello", key: "short", name: "Ada" }))).toBeNull();
    expect(parseRelayHostMessage(j({ t: "r-view", v: { t: "pad-view", mode: "idle", line: "x", myTurn: false, ownerHere: true } }))).toMatchObject({ t: "r-view", v: { mode: "idle" } });
    expect(parseRelayServerMessage(j({ t: "r-pads", n: 99 }))).toEqual({ t: "r-pads", n: 4 });
    expect(parseRelayServerMessage(j({ t: "r-input", m: { t: "g-aim", st: "bowling", v: [3, 0] } }))).toEqual({ t: "r-input", m: { t: "g-aim", st: "bowling", v: [0.45, 0] } });
    expect(parseRelayServerMessage(j({ t: "r-input", m: { t: "g-join", st: "bowling" } }))).toBeNull();
  });
});

describe("pad views", () => {
  const ada = { kind: "person" as const, id: "ada", name: "Ada" };
  const bo = { kind: "person" as const, id: "bo", name: "Bo" };
  const at = (m: Partial<Record<StationView["st"], PadStation>>) => (st: StationView["st"]) => m[st];

  it("idle, a lobby, and bowling with the sheet and the pins", () => {
    expect(padViewFor("ada", at({}), true)).toMatchObject({ mode: "idle", ownerHere: true });
    expect(padViewFor("ada", at({ bowling: { phase: "lobby", seats: [ada], opts: { frames: 5 }, state: null } }), true)).toMatchObject({ mode: "bowling", sub: "Waiting for the game to start (1 in)" });
    let s = bowling.init([ada, bo], { frames: 10 }, 7);
    s = bowling.apply(s, 0, { k: "throw", input: { stand: 0.05, aim: 0, speed: 8, curve: 0 } })!.s;
    const v = padViewFor("ada", at({ bowling: { phase: "playing", seats: [ada, bo], opts: {}, state: s } }), true);
    expect(v.mode).toBe("bowling");
    expect(v.d).toMatchObject({ k: "bowling", me: 0, players: [{ name: "Ada" }, { name: "Bo" }] });
    if (v.d?.k === "bowling") {
      expect(v.d.marks.length).toBe(1);
      expect(v.d.standing).toBe(s.standing);
    }
  });

  it("darts shows this turn's darts; draw hides the word from guessers", () => {
    let s = darts.init([ada], {}, 3);
    s = darts.apply(s, 0, { k: "throw", aim: [0, 0.103], power: 0.62, wobble: 0 })!.s;
    const v = padViewFor("ada", at({ darts: { phase: "playing", seats: [ada], opts: {}, state: s } }), true);
    expect(v).toMatchObject({ mode: "darts", myTurn: true, d: { k: "darts", darts: [{ label: s.darts[0].label }] } });
    const d = draw.init([ada, bo], {}, 1, 1000);
    const g = padViewFor("bo", at({ draw: { phase: "playing", seats: [ada, bo], opts: {}, state: d } }), true);
    const drawer = padViewFor(d.drawer, at({ draw: { phase: "playing", seats: [ada, bo], opts: {}, state: d } }), true);
    const guesser = d.drawer === "bo" ? padViewFor("ada", at({ draw: { phase: "playing", seats: [ada, bo], opts: {}, state: d } }), true) : g;
    expect(drawer.d).toMatchObject({ k: "draw", drawer: true });
    expect(guesser.d).toMatchObject({ k: "draw", drawer: false, choices: null, word: null });
    // Guessers watch the drawing on their phones: strokes, clears and undos go to pads.
    expect(padWantsEvent("draw", { k: "strokes" }, "ada")).toBe(true);
    expect(padWantsEvent("draw", { k: "clear" }, "ada")).toBe(true);
    expect(padWantsEvent("draw", { k: "close", to: ["bo"] }, "ada")).toBe(false);
    expect(padWantsEvent("bowling", { k: "roll" }, "ada")).toBe(true);
  });
});

describe("pad drawing and phase", () => {
  const j = (v: unknown) => JSON.stringify(v);
  it("takes the drawing so far, cleaned, and drops a bad one", () => {
    expect(parsePadServerMessage(j({ t: "pad-strokes", s: [{ c: 1, w: 0, p: [1, 2, 3, 4] }, { c: 9, w: 0, p: [1, 2] }] }))).toEqual({ t: "pad-strokes", s: [{ c: 1, w: 0, p: [1, 2, 3, 4] }] });
    expect(parsePadServerMessage(j({ t: "pad-strokes", s: "nope" }))).toBeNull();
  });
  it("keeps the newest strokes that fit one frame", () => {
    const s = Array.from({ length: 400 }, (_, i) => ({ c: 0, w: 0 as const, p: Array.from({ length: 200 }, () => i % 1000) }));
    const fit = padStrokesFit(s, 20_000);
    expect(fit.length).toBeLessThan(s.length);
    expect(fit[fit.length - 1]).toBe(s[s.length - 1]);
    expect(JSON.stringify(fit).length).toBeLessThanOrEqual(20_000 + fit.length);
  });
  it("carries the game's phase on a pad view", () => {
    const v = parsePadServerMessage(j({ t: "pad-view", mode: "darts", line: "", myTurn: false, ownerHere: true, phase: "lobby" }));
    expect(v).toMatchObject({ phase: "lobby" });
    expect(parsePadServerMessage(j({ t: "pad-view", mode: "darts", line: "", myTurn: false, ownerHere: true, phase: "sleeping" }))).not.toHaveProperty("phase");
  });
  it("tells a pad its game has not started", () => {
    const ada = { kind: "person" as const, id: "ada", name: "Ada" };
    const get = (st: string): PadStation | undefined => (st === "darts" ? { phase: "lobby", seats: [ada], opts: {}, state: null } : undefined);
    expect(padViewFor("ada", get as never, true)).toMatchObject({ mode: "darts", phase: "lobby" });
  });
});
