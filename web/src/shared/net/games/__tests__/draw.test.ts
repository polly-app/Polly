import { describe, expect, it } from "vitest";
import { isClose, isRight, norm } from "../draw/match";
import * as draw from "../draw/rules";
import { WORDS } from "../draw/words";
import type { Seat } from "../types";

const people = (...ids: string[]): Seat[] => ids.map((id) => ({ kind: "person", id, name: id.toUpperCase() }));

function drawing(now = 0) {
  let s = draw.init(people("a", "b", "c"), {}, 11, now);
  expect(s.phase).toBe("choosing");
  s = draw.apply(s, s.drawer, { k: "pick", i: 1 }, now)!.s;
  return s;
}

describe("matching", () => {
  it("ignores case, spaces, punctuation and one trailing s", () => {
    expect(norm(" Hot Dogs! ")).toBe("hotdog");
    expect(isRight("hotdog", "hot dog")).toBe(true);
    expect(isRight("APPLES", "apple")).toBe(true);
    expect(isRight("", "apple")).toBe(false);
    expect(isRight("pear", "apple")).toBe(false);
  });
  it("one letter off is close", () => {
    expect(isClose("aple", "apple")).toBe(true);
    expect(isClose("applle", "apple")).toBe(true);
    expect(isClose("appke", "apple")).toBe(true);
    expect(isClose("apple", "apple")).toBe(false);
    expect(isClose("ape", "apple")).toBe(false);
  });
});

describe("words", () => {
  it("about 500 everyday words, lower case ASCII, one or two words, no repeats", () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(450);
    expect(WORDS.length).toBeLessThanOrEqual(650);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const w of WORDS) expect(w).toMatch(/^[a-z]+( [a-z]+)?$/);
  });
});

describe("draw & guess", () => {
  it("the drawer alone sees the choices and the word", () => {
    const s = draw.init(people("a", "b", "c"), {}, 11, 0);
    const mine = draw.view(s, s.drawer);
    expect(mine.choices).toHaveLength(3);
    const guesser = s.players.find((p) => p !== s.drawer)!;
    expect(draw.view(s, guesser).choices).toBeNull();
    const d = draw.apply(s, s.drawer, { k: "pick", i: 2 }, 1000)!.s;
    expect(d.word).toBe(s.choices![2]);
    expect(draw.view(d, d.drawer).word).toBe(d.word);
    for (const who of [guesser, null]) {
      const v = draw.view(d, who);
      expect(v.word).toBeNull();
      expect(JSON.stringify(v)).not.toContain(d.word!.replace(" ", ""));
      expect(v.blanks.replace(/ /g, "")).toMatch(/^_+$/);
    }
  });

  it("picks the first word after 15 s", () => {
    const s = draw.init(people("a", "b"), {}, 3, 0);
    expect(draw.nextDeadline(s)).toBe(draw.CHOOSE_MS);
    const t = draw.tick(s, draw.CHOOSE_MS)!.s;
    expect(t.phase).toBe("drawing");
    expect(t.word).toBe(s.choices![0]);
  });

  it("guesses: wrong to everyone, close only to the guesser, right scores", () => {
    const s = drawing(0);
    const [g1, g2] = s.players.filter((p) => p !== s.drawer);
    const wrong = draw.apply(s, g1, { k: "guess", text: "zzzz" }, 1000)!;
    expect(wrong.events).toEqual([{ k: "guess", who: g1, name: g1.toUpperCase(), text: "zzzz" }]);
    const near = s.word!.replace(" ", "").slice(0, -1) + (s.word!.endsWith("q") ? "z" : "q");
    const close = draw.apply(s, g1, { k: "guess", text: near }, 1000)!;
    expect(close.events).toContainEqual({ k: "close", to: [g1] });
    const right = draw.apply(s, g1, { k: "guess", text: s.word!.toUpperCase() }, 0)!;
    expect(right.events[0]).toEqual({ k: "got", who: g1, name: g1.toUpperCase(), points: 100 });
    expect(right.s.scores[g1]).toBe(100);
    expect(right.s.scores[s.drawer]).toBe(draw.DRAWER_POINTS);
    // After getting it, lines go only to the drawer and those who got it.
    const after = draw.apply(right.s, g1, { k: "guess", text: "nice" }, 2000)!;
    expect(after.events[0].to?.sort()).toEqual([s.drawer, g1].sort());
    // The last guesser ends the round.
    const last = draw.apply(right.s, g2, { k: "guess", text: s.word! }, draw.DRAW_MS - 1000)!;
    expect(last.events.map((e) => e.k)).toEqual(["got", "reveal"]);
    expect((last.events[0] as { points: number }).points).toBe(21);
    expect(last.s.phase).toBe("reveal");
    expect(draw.view(last.s, g2).word).toBe(s.word);
  });

  it("points: 100 for the fastest down to 20 near the end", () => {
    expect(draw.guessPoints(0)).toBe(100);
    expect(draw.guessPoints(40_000)).toBe(60);
    expect(draw.guessPoints(79_000)).toBe(21);
    expect(draw.guessPoints(90_000)).toBe(20);
  });

  it("only the drawer sends strokes, clear and undo", () => {
    const s = drawing(0);
    const g = s.players.find((p) => p !== s.drawer)!;
    const stroke = { c: 0, w: 0 as const, p: [1, 2, 3, 4] };
    expect(draw.apply(s, g, { k: "strokes", s: [stroke] }, 0)).toBeNull();
    expect(draw.apply(s, s.drawer, { k: "strokes", s: [stroke] }, 0)!.events).toEqual([{ k: "strokes", s: [stroke] }]);
    expect(draw.apply(s, s.drawer, { k: "undo" }, 0)!.events).toEqual([{ k: "undo" }]);
    expect(draw.apply(s, s.drawer, { k: "guess", text: s.word! }, 0)).toBeNull();
  });

  it("hints at half time and three quarters, then the round ends at 80 s", () => {
    let s = drawing(0);
    const g = s.players.find((p) => p !== s.drawer)!;
    expect(draw.nextDeadline(s)).toBe(draw.DRAW_MS / 2);
    s = draw.tick(s, draw.DRAW_MS / 2)!.s;
    expect(s.revealed).toHaveLength(1);
    const letters = draw.view(s, g).blanks.replace(/[ _]/g, "");
    expect(letters).toHaveLength(1);
    expect(draw.nextDeadline(s)).toBe((draw.DRAW_MS * 3) / 4);
    s = draw.tick(s, (draw.DRAW_MS * 3) / 4)!.s;
    expect(s.revealed.length).toBe(Math.min(2, s.word!.replace(" ", "").length - 2));
    s = draw.tick(s, draw.DRAW_MS)!.s;
    expect(s.phase).toBe("reveal");
    s = draw.tick(s, draw.DRAW_MS + draw.REVEAL_MS)!.s;
    expect(s.phase).toBe("choosing");
    expect(s.round).toBe(2);
  });

  it("everyone draws twice, no word repeats, and newcomers join at the next round", () => {
    let s = draw.init(people("a", "b"), {}, 5, 0);
    s = draw.addPlayer(s, "c", "C");
    expect(s.players).toEqual(["a", "b"]);
    let now = 0;
    const drawers: string[] = [];
    while (s.phase !== "over") {
      if (s.phase === "choosing") drawers.push(s.drawer);
      now = draw.nextDeadline(s)!;
      s = draw.tick(s, now)!.s;
    }
    expect(drawers.sort()).toEqual(["a", "a", "b", "b", "c", "c"]);
    expect(new Set(s.used).size).toBe(s.used.length);
    expect(s.rounds).toBe(6);
    expect(draw.nextDeadline(s)).toBeNull();
  });

  it("the drawer walking out ends the round; with nobody left the game ends; one plays alone", () => {
    const s = drawing(0);
    const r = draw.removePlayer(s, s.drawer, 1000);
    expect(r.s.phase).toBe("reveal");
    const two = draw.init(people("a", "b"), {}, 1, 0);
    const one = draw.removePlayer(two, "a", 0).s;
    expect(one.phase).not.toBe("over");
    expect(draw.removePlayer(one, "b", 0).s.phase).toBe("over");
    const alone = draw.init(people("a"), {}, 1, 0);
    expect(alone.phase).toBe("choosing");
    expect(alone.drawer).toBe("a");
  });
});

describe("strokes", () => {
  it("undo takes back a whole stroke sent in pieces", () => {
    const a = { c: 0, w: 0 as const, p: [0, 0, 1, 1] };
    const b1 = { c: 1, w: 1 as const, p: [5, 5, 6, 6] };
    const b2 = { ...b1, p: [6, 6, 7, 7], j: 1 as const };
    expect(draw.undoStrokes([a, b1, b2])).toEqual([a]);
    expect(draw.undoStrokes([a])).toEqual([]);
    expect(draw.undoStrokes([])).toEqual([]);
  });
});
