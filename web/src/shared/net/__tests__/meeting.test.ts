import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cleanTitle,
  emptyScreens,
  freeSeat,
  hqLocal,
  HQ_FRAME,
  inMeetingHall,
  MAX_PEOPLE,
  MEETING_AGENT_SEAT,
  MEETING_HALL_RECT,
  MEETING_TITLE_MAX,
  type MeetingView,
  nextHost,
  nextPresent,
  parseClientMessage,
  parseMeetingClientMessage,
  parseMeetingServerMessage,
  type PeerState,
  SEAT_ORDER,
} from "../index";

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Weekly sync",
  hostId: "aaa",
  invited: ["aaa", "bbb", "ccc"],
  present: [],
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

/** World position of an HQ-local point on the Meeting floor. */
function at(x: number, z: number, level = 28): Pick<PeerState, "p" | "sp"> {
  // Inverse of hqLocal: rotate back by the frame.
  const c = Math.cos(HQ_FRAME.ry);
  const s = Math.sin(HQ_FRAME.ry);
  return { p: [HQ_FRAME.x + c * x + s * z, 100, HQ_FRAME.z - s * x + c * z], sp: { k: "building", id: "hq", level } };
}

describe("meeting client messages", () => {
  it("takes a good start and keeps the ids distinct", () => {
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-start", title: "  Plan  Q3 ", invited: ["a1", "b2", "a1"] }))).toEqual({ t: "meeting-start", title: "Plan Q3", invited: ["a1", "b2"] });
  });
  it("refuses an empty or missing title", () => {
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-start", title: "   ", invited: [] }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-start", invited: [] }))).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-start", title: "x", invited: "a" }))).toBeNull();
  });
  it("clamps titles to 80 characters and drops control characters", () => {
    expect(cleanTitle("a".repeat(200))).toHaveLength(MEETING_TITLE_MAX);
    expect(cleanTitle("Hi\u0000‮ there")).toBe("Hi there");
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (s) => {
        const t = cleanTitle(s);
        return t === null || (t.length > 0 && Array.from(t).length <= MEETING_TITLE_MAX && t === t.trim());
      }),
      { numRuns: 200 },
    );
  });
  it("caps invite lists at the office's size and skips bad ids", () => {
    const many = Array.from({ length: 40 }, (_, i) => `p${i}`);
    const m = parseMeetingClientMessage(JSON.stringify({ t: "meeting-invite", ids: ["bad id!", ...many] }));
    expect(m?.t === "meeting-invite" && m.ids.length).toBe(MAX_PEOPLE);
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-invite", ids: [] }))).toBeNull();
  });
  it("takes the small messages and refuses bad ids", () => {
    expect(parseMeetingClientMessage('{"t":"meeting-ask-join"}')).toEqual({ t: "meeting-ask-join" });
    expect(parseMeetingClientMessage('{"t":"meeting-end"}')).toEqual({ t: "meeting-end" });
    expect(parseMeetingClientMessage('{"t":"meeting-let-in","id":"abc"}')).toEqual({ t: "meeting-let-in", id: "abc" });
    expect(parseMeetingClientMessage('{"t":"meeting-host","id":"a b"}')).toBeNull();
    expect(parseMeetingClientMessage('{"t":"meeting-nope"}')).toBeNull();
    expect(parseMeetingClientMessage('{"t":"state"}')).toBeNull();
    expect(parseMeetingClientMessage("{oops")).toBeNull();
    expect(parseMeetingClientMessage(JSON.stringify({ t: "meeting-start", title: "x".repeat(2000), invited: [] }))).toBeNull();
  });
  it("is not taken by the presence parser (the room asks meetings first)", () => {
    expect(parseClientMessage('{"t":"meeting-end"}')).toBeNull();
  });
  it("never throws on junk", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        parseMeetingClientMessage(JSON.stringify(v));
        parseMeetingServerMessage(JSON.stringify(v));
        return true;
      }),
      { numRuns: 300 },
    );
  });
});

describe("meeting server messages", () => {
  it("round-trips a view and the end", () => {
    const v = view({ present: [{ id: "bbb", seat: 1, since: 5 }] });
    expect(parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: v }))).toEqual({ t: "meeting", m: v });
    expect(parseMeetingServerMessage('{"t":"meeting","m":null}')).toEqual({ t: "meeting", m: null });
  });
  it("drops a seat that is the agent's or out of range", () => {
    const v = view({ present: [{ id: "bbb", seat: MEETING_AGENT_SEAT, since: 5 }, { id: "ccc", seat: 99, since: 6 }] });
    const m = parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: v }));
    expect(m?.t === "meeting" && m.m?.present.map((p) => p.seat)).toEqual([null, null]);
  });
  it("refuses a bad view and cleans an ask", () => {
    expect(parseMeetingServerMessage(JSON.stringify({ t: "meeting", m: { ...view(), id: "nothex" } }))).toBeNull();
    expect(parseMeetingServerMessage(JSON.stringify({ t: "meeting-asked", id: "x1", name: "  Ada\u0007 " }))).toEqual({ t: "meeting-asked", id: "x1", name: "Ada" });
    expect(parseMeetingServerMessage(JSON.stringify({ t: "meeting-asked", id: "x1", name: "" }))).toBeNull();
  });
});

describe("the hall", () => {
  it("maps the frame both ways", () => {
    fc.assert(
      fc.property(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), (x, z) => {
        const s = at(x, z);
        const [lx, lz] = hqLocal(s.p[0], s.p[2]);
        return Math.abs(lx - x) < 1e-9 && Math.abs(lz - z) < 1e-9;
      }),
      { numRuns: 100 },
    );
  });
  it("is the hall on level 28 only, past the doorways", () => {
    expect(inMeetingHall(at(0, 8))).toBe(true);
    expect(inMeetingHall(at(0, 8, 27))).toBe(false);
    expect(inMeetingHall(at(0, MEETING_HALL_RECT.z0 + 0.05))).toBe(false);
    expect(inMeetingHall(at(0, -3))).toBe(false);
    expect(inMeetingHall(at(9, 8))).toBe(false);
    expect(inMeetingHall({ p: [0, 0, 0], sp: { k: "island" } })).toBe(false);
    expect(inMeetingHall(null)).toBe(false);
  });
});

describe("seats and hosts", () => {
  it("spreads seats round the table, never the agent's, and gives null when full", () => {
    expect(freeSeat([])).toBe(1);
    expect(freeSeat([1, null])).toBe(5);
    expect(freeSeat([1, 5])).toBe(9);
    expect(freeSeat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])).toBeNull();
    expect([...SEAT_ORDER].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it("keeps seats while people stay and seats newcomers in order", () => {
    const v = view({ invited: ["aaa", "bbb", "ccc", "ddd"], present: [{ id: "bbb", seat: 2, since: 1 }] });
    const next = nextPresent(v, new Set(["bbb", "ccc", "zzz"]), 9);
    expect(next).toEqual([
      { id: "bbb", seat: 2, since: 1 },
      { id: "ccc", seat: 1, since: 9 },
    ]);
    expect(nextPresent({ ...v, present: [{ id: "bbb", seat: 1, since: 1 }] }, new Set(["bbb", "ccc"]), 9)[1].seat).toBe(5);
    expect(nextPresent(v, new Set(), 9)).toEqual([]);
  });
  it("never seats two people in one place, and the twelfth person stands", () => {
    fc.assert(
      fc.property(fc.array(fc.subarray(Array.from({ length: 16 }, (_, i) => `p${i}`)), { minLength: 1, maxLength: 12 }), (steps) => {
        let v = view({ invited: Array.from({ length: 16 }, (_, i) => `p${i}`) });
        for (const inside of steps) {
          v = { ...v, present: nextPresent(v, new Set(inside), 0) };
          const seats = v.present.map((p) => p.seat).filter((s) => s !== null);
          if (new Set(seats).size !== seats.length || seats.includes(MEETING_AGENT_SEAT)) return false;
          if (v.present.length > 11 && v.present.filter((p) => p.seat === null).length !== v.present.length - 11) return false;
        }
        return true;
      }),
      { numRuns: 150 },
    );
  });
  it("hands the host role to the person present longest, then the oldest invited still here", () => {
    const v = view({ present: [{ id: "ccc", seat: 1, since: 5 }, { id: "bbb", seat: 2, since: 3 }] });
    expect(nextHost(v, new Set(["bbb", "ccc"]))).toBe("bbb");
    expect(nextHost({ ...v, present: [] }, new Set(["ccc"]))).toBe("ccc");
    expect(nextHost({ ...v, present: [] }, new Set())).toBeNull();
  });
});
