// meeting-screens: the screen messages' guards (both directions), the old boardroom claim, and the
// pure rules the office room uses for the per-screen locks.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  claimTarget,
  claimVerdict,
  clearScreen,
  dropAbsentShares,
  emptyScreens,
  emptySlots,
  endShare,
  type MeetingScreens,
  type MeetingView,
  moveScreen,
  parseClientMessage,
  parseMeetingClientMessage,
  parseMeetingServerMessage,
  putShare,
  shareOf,
  sharesOn,
} from "../index";

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Weekly sync",
  hostId: "aaa",
  invited: ["aaa", "bbb", "ccc"],
  present: [
    { id: "aaa", seat: 1, since: 1 },
    { id: "bbb", seat: 5, since: 2 },
    { id: "ccc", seat: 9, since: 3 },
  ],
  startedAt: 1000,
  screens: emptyScreens(),
  twoShares: false,
  agent: null,
  askPolicy: "everyone",
  agenda: [],
  transcript: false,
  liveCaptions: false,
  noCaptions: [],
  endingAt: null,
  ...over,
});

const share = (holder: string) => ({ kind: "share" as const, holder });
const board = (boardId: string, title = "Plan") => ({ kind: "board" as const, boardId, title });

describe("screen claims on the presence socket", () => {
  it("still parses the boardroom's claim and release with no screen", () => {
    expect(parseClientMessage(JSON.stringify({ t: "screen-claim" }))).toEqual({ t: "screen-claim" });
    expect(parseClientMessage(JSON.stringify({ t: "screen-release" }))).toEqual({ t: "screen-release" });
  });

  it("takes a screen 1 to 4 and refuses anything else", () => {
    for (const n of [1, 2, 3, 4]) {
      expect(parseClientMessage(JSON.stringify({ t: "screen-claim", screen: n }))).toEqual({ t: "screen-claim", screen: n });
      expect(parseClientMessage(JSON.stringify({ t: "screen-release", screen: n }))).toEqual({ t: "screen-release", screen: n });
    }
    for (const bad of [0, 5, 1.5, "1", null, -1, [1], {}]) expect(parseClientMessage(JSON.stringify({ t: "screen-claim", screen: bad }))).toBeNull();
  });
});

describe("screen messages for the meeting", () => {
  it("takes clear, move and settings", () => {
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-clear", screen: 3 }))).toEqual({ t: "screen-clear", screen: 3 });
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-move", from: 1, to: 4 }))).toEqual({ t: "screen-move", from: 1, to: 4 });
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-settings", twoShares: true }))).toEqual({ t: "meeting-settings", twoShares: true });
  });

  it("refuses bad screens, a move onto itself and a setting that is not a boolean", () => {
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-clear", screen: 0 }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-clear" }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-move", from: 2, to: 2 }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-move", from: 2, to: 7 }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-settings", twoShares: "yes" }))).toBeNull();
  });

  it("leaves claims to the voice parser (the room parses meeting messages first)", () => {
    expect(parseMeetingClientMessage(JSON.stringify({ t: "screen-claim", screen: 1 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "screen-clear", screen: 1 }))).toBeNull();
  });

  it("round-trips screens and the setting in a view", () => {
    const v = view({ screens: [share("bbb"), board("b-1", "Roadmap"), { kind: "empty" }, share("ccc")], twoShares: true });
    expect(parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: v }))).toEqual({ t: "meeting", m: v });
  });

  it("reads a view with no screens (an older room) as four empty screens, one share per person", () => {
    const { screens: _s, twoShares: _t, ...old } = view();
    const got = parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: old }));
    expect(got).toMatchObject({ m: { screens: emptyScreens(), twoShares: false } });
    const twice = parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: { ...view(), screens: [share("bbb"), share("bbb"), { kind: "odd" }, board("x y")] } }));
    expect(got && twice && twice.t === "meeting" && twice.m?.screens).toEqual([share("bbb"), { kind: "empty" }, { kind: "empty" }, { kind: "empty" }]);
  });

  it("never throws on junk screens", () => {
    fc.assert(
      fc.property(fc.anything(), (junk) => {
        const got = parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: { ...view(), screens: junk } }));
        expect(got?.t).toBe("meeting");
        if (got?.t === "meeting") expect(got.m?.screens).toHaveLength(4);
      }),
    );
  });
});

describe("the per-screen locks", () => {
  it("sends an unnamed share to Screen 1, else the first screen with no share", () => {
    expect(claimTarget(emptyScreens())).toBe(1);
    expect(claimTarget([share("a"), board("b"), { kind: "empty" }, { kind: "empty" }])).toBe(2);
    expect(claimTarget([share("a"), share("b"), share("c"), share("d")])).toBeNull();
    expect(claimTarget([share("a"), share("b"), share("c"), share("d")], 3)).toBe(3);
  });

  it("grants one share at a time by default, two with the setting, and says who is sharing", () => {
    expect(claimVerdict(view(), "bbb", 2)).toEqual({ ok: true, screen: 2 });
    const one = view({ screens: [share("aaa"), { kind: "empty" }, { kind: "empty" }, { kind: "empty" }] });
    expect(claimVerdict(one, "bbb", 2)).toEqual({ ok: false, why: "limit", holder: "aaa", screen: 1 });
    expect(claimVerdict(one, "bbb", 1)).toEqual({ ok: false, why: "busy", holder: "aaa", screen: 1 });
    expect(claimVerdict(one, "aaa", 3)).toEqual({ ok: false, why: "sharing", holder: "aaa", screen: 1 });
    expect(claimVerdict({ ...one, twoShares: true }, "bbb", 2)).toEqual({ ok: true, screen: 2 });
    expect(claimVerdict({ ...one, twoShares: true }, "bbb")).toEqual({ ok: true, screen: 2 });
    const two = { ...one, twoShares: true, screens: [share("aaa"), share("bbb"), { kind: "empty" }, { kind: "empty" }] as MeetingScreens };
    expect(claimVerdict(two, "ccc", 3)).toMatchObject({ ok: false, why: "limit", holder: "aaa" });
  });

  it("refuses someone not present in the meeting", () => {
    expect(claimVerdict(view(), "zzz", 1)).toMatchObject({ ok: false, why: "absent" });
  });

  it("pushes a board aside under a share and puts it back when the share ends", () => {
    let s = emptySlots();
    s = { ...s, screens: [board("b1", "Roadmap"), { kind: "empty" }, { kind: "empty" }, { kind: "empty" }] };
    s = putShare(s, 1, "aaa");
    expect(s.screens[0]).toEqual(share("aaa"));
    expect(s.under[0]).toEqual(board("b1", "Roadmap"));
    s = endShare(s, 1);
    expect(s.screens[0]).toEqual(board("b1", "Roadmap"));
    expect(s.under[0]).toBeNull();
  });

  it("clears a share (back to what was under it) and then a board", () => {
    let s = putShare({ ...emptySlots(), screens: [board("b1"), { kind: "empty" }, { kind: "empty" }, { kind: "empty" }] }, 1, "aaa");
    s = clearScreen(s, 1);
    expect(s.screens[0]).toEqual(board("b1"));
    s = clearScreen(s, 1);
    expect(s.screens[0]).toEqual({ kind: "empty" });
  });

  it("moves by swapping, with what waits under each", () => {
    let s = putShare({ ...emptySlots(), screens: [board("b1"), board("b2"), { kind: "empty" }, { kind: "empty" }] }, 1, "aaa");
    s = moveScreen(s, 1, 2);
    expect(s.screens.slice(0, 2)).toEqual([board("b2"), share("aaa")]);
    expect(s.under.slice(0, 2)).toEqual([null, board("b1")]);
    expect(shareOf(s.screens, "aaa")).toBe(2);
    s = endShare(s, 2);
    expect(s.screens[1]).toEqual(board("b1"));
  });

  it("ends the shares of people no longer present", () => {
    let s = putShare(emptySlots(), 1, "aaa");
    s = putShare(s, 3, "bbb");
    s = dropAbsentShares(s, new Set(["bbb"]));
    expect(sharesOn(s.screens)).toEqual([{ screen: 3, holder: "bbb" }]);
  });

  it("never lets one person hold two screens or the count pass the limit (property)", () => {
    const ids = ["aaa", "bbb", "ccc"];
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...ids), fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<1 | 2 | 3 | 4>, fc.boolean(), fc.boolean())), (steps) => {
        let s = emptySlots();
        for (const [id, n, two, stop] of steps) {
          const v = view({ screens: s.screens, twoShares: two });
          if (stop) {
            const mine = shareOf(s.screens, id);
            if (mine) s = endShare(s, mine);
            continue;
          }
          const verdict = claimVerdict(v, id, n);
          if (verdict.ok) s = putShare(s, verdict.screen, id);
          const holders = sharesOn(s.screens).map((x) => x.holder);
          expect(new Set(holders).size).toBe(holders.length);
          expect(holders.length).toBeLessThanOrEqual(2);
          if (verdict.ok && !two) expect(holders.length).toBe(1);
        }
      }),
    );
  });
});
