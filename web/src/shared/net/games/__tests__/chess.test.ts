import { describe, expect, it } from "vitest";
import * as chess from "../chess/rules";
import type { Seat } from "../types";

const seats: Seat[] = [
  { kind: "person", id: "ada", name: "Ada" },
  { kind: "person", id: "bo", name: "Bo" },
];

/** Plays UCI moves alternately; fails the test on a refused move. */
function play(moves: string[], s = chess.init(seats, {}, 1, 0), at = 0) {
  let events: chess.Event[] = [];
  moves.forEach((uci, i) => {
    const seat = chess.turnOf(s) === "w" ? 0 : 1;
    const r = chess.apply(s, seat, { k: "move", uci }, at + i * 1000);
    if (!r) throw new Error(`refused ${uci} at ${i}`);
    s = r.s;
    events = r.events;
  });
  return { s, events };
}

describe("chess rules", () => {
  it("plays legal moves in UCI and keeps FEN, SAN and the last move", () => {
    const { s } = play(["e2e4", "e7e5", "g1f3"]);
    expect(s.san).toEqual(["e4", "e5", "Nf3"]);
    const v = chess.view(s);
    expect(v.turn).toBe("b");
    expect(v.last).toEqual(["g1", "f3"]);
    expect(v.fen).toContain(" b ");
  });

  it("refuses moves out of turn, illegal moves and anything after the end", () => {
    const s = chess.init(seats, {}, 1, 0);
    expect(chess.apply(s, 1, { k: "move", uci: "e7e5" }, 0)).toBeNull();
    expect(chess.apply(s, 0, { k: "move", uci: "e2e5" }, 0)).toBeNull();
    expect(chess.apply(s, 0, { k: "move", uci: "zz" }, 0)).toBeNull();
    const { s: mated } = play(["f2f3", "e7e5", "g2g4", "d8h4"]);
    expect(chess.apply(mated, 0, { k: "move", uci: "a2a3" }, 0)).toBeNull();
  });

  it("checkmate (fool's mate)", () => {
    const { s, events } = play(["f2f3", "e7e5", "g2g4", "d8h4"]);
    expect(s.result).toEqual({ winner: "b", why: "mate" });
    expect(events.at(-1)).toEqual({ k: "over", result: { winner: "b", why: "mate" } });
    expect(chess.view(s).check).toBe(true);
  });

  it("stalemate (Loyd's ten-move stalemate)", () => {
    const { s } = play("e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6".split(" "));
    expect(s.result).toEqual({ winner: null, why: "stalemate" });
  });

  it("threefold repetition", () => {
    const { s } = play("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8".split(" "));
    expect(s.result).toEqual({ winner: null, why: "repetition" });
  });

  it("promotion in UCI", () => {
    const { s } = play("a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 g8f6 b7a8q".split(" "));
    expect(s.uci.at(-1)).toBe("b7a8q");
    expect(s.san.at(-1)).toBe("bxa8=Q");
  });

  it("marks fallback moves and passes the remark on", () => {
    const s0 = chess.init(seats, {}, 1, 0);
    const r = chess.apply(s0, 0, { k: "move", uci: "d2d4", fallback: true, remark: "  Solid.  " }, 0)!;
    expect(r.s.fallback).toEqual([0]);
    expect(r.events).toContainEqual({ k: "say", seat: 0, text: "Solid." });
    const r2 = chess.apply(r.s, 1, { k: "move", uci: "d7d5" }, 0)!;
    expect(r2.s.fallback).toEqual([0]);
  });

  it("draw offer, decline, accept and resign", () => {
    let s = chess.init(seats, {}, 1, 0);
    s = chess.apply(s, 0, { k: "draw-offer" }, 0)!.s;
    expect(s.drawOffer).toBe("w");
    expect(chess.apply(s, 0, { k: "draw-accept" }, 0)).toBeNull();
    const declined = chess.apply(s, 1, { k: "draw-decline" }, 0)!.s;
    expect(declined.drawOffer).toBeNull();
    const agreed = chess.apply(s, 1, { k: "draw-accept" }, 0)!.s;
    expect(agreed.result).toEqual({ winner: null, why: "agreed" });
    const resigned = chess.apply(chess.init(seats, {}, 1, 0), 1, { k: "resign" }, 0)!.s;
    expect(resigned.result).toEqual({ winner: "w", why: "resign" });
  });

  it("the clock: thinking time is banked and running out loses", () => {
    let s = chess.init(seats, { clock: true }, 1, 0);
    s = chess.apply(s, 0, { k: "move", uci: "e2e4" }, 30_000)!.s;
    expect(s.clock).toEqual({ w: chess.CLOCK_MS - 30_000, b: chess.CLOCK_MS, turnStart: 30_000 });
    expect(chess.nextDeadline(s)).toBe(30_000 + chess.CLOCK_MS);
    expect(chess.tick(s, 30_000 + chess.CLOCK_MS - 1)).toBeNull();
    const flagged = chess.tick(s, 30_000 + chess.CLOCK_MS)!;
    expect(flagged.s.result).toEqual({ winner: "w", why: "time" });
    expect(chess.nextDeadline(flagged.s)).toBeNull();
  });

  it("no clock, no deadline", () => {
    expect(chess.nextDeadline(chess.init(seats, {}, 1, 0))).toBeNull();
  });

  it("an away agent's clock does not run", () => {
    let s = chess.init(seats, { clock: true }, 1, 0);
    s = chess.apply(s, 0, { k: "move", uci: "e2e4" }, 0)!.s;
    s = chess.apply(s, 1, { k: "away", text: "Fixing a build, back soon" }, 10_000)!.s;
    expect(s.away).toEqual({ side: "b", text: "Fixing a build, back soon" });
    expect(chess.nextDeadline(s)).toBeNull();
    // Only the side to move can be away.
    expect(chess.apply(s, 0, { k: "away", text: "x" }, 10_000)).toBeNull();
    s = chess.apply(s, 1, { k: "move", uci: "e7e5" }, 500_000)!.s;
    expect(s.away).toBeNull();
    expect(s.clock!.b).toBe(chess.CLOCK_MS - 10_000);
  });

  it("a flag fall against a bare king is a draw", () => {
    expect(chess.canMate("8/8/8/8/8/8/8/K6k w - - 0 1", "w")).toBe(false);
    expect(chess.canMate("8/8/8/8/8/8/8/KN5k w - - 0 1", "w")).toBe(false);
    expect(chess.canMate("8/8/8/8/8/8/P7/K6k w - - 0 1", "w")).toBe(true);
  });

  it("legal moves for the agent bridge", () => {
    const l = chess.legal(chess.init(seats, {}, 1, 0));
    expect(l.uci).toHaveLength(20);
    expect(l.uci).toContain("g1f3");
    expect(l.san).toContain("Nf3");
  });

  it("rebuilds from stored JSON (a hibernation wake)", () => {
    const { s } = play(["e2e4", "e7e5"]);
    const back = JSON.parse(JSON.stringify(s)) as chess.State;
    expect(chess.apply(back, 0, { k: "move", uci: "g1f3" }, 0)?.s.san.at(-1)).toBe("Nf3");
  });
});
