import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { emptyScreens, HQ_FRAME, MEETING_HALL_RECT, type MeetingView } from "../../../shared/net";
import { DISC_TOP_SEATED, hallFromWalls, MEETING_HALL, MEETING_SCREENS, MEETING_SEATS, meetingLayout, seatAcross, TABLE } from "../../interior/meetingFloor";
import { distanceToBlocker } from "../../interior/footprint";
import { LOTS } from "../../world/city";
import { arcLayout, fitName } from "../discName";
import { boardFor, handOverTo, inviteShows, isPresent, meetingKeyAction, namesLine, notInvited, roleOf, runningFor, seatOf, signLine } from "../meetingRules";
import { applyAsk, applyView, MEETING_START, type MeetingState } from "../meetingStore";
import { PERSON_COLOURS, personColour } from "../personColour";
import { peopleLines } from "../screens/emptyPicture";
import { doorwayDistance, HALL_DOORWAYS, HALL_ENTRY, inHall, personPath, SEATED_DISC_TOP, screenByNumber, screenShot, STAND_RADIUS, tableShot, userSeatFor } from "../seatPlaces";

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Weekly sync",
  hostId: "h",
  invited: ["h", "a", "b"],
  present: [],
  startedAt: 0,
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

describe("the shared hall and frame", () => {
  it("is the same rect in the wire module, the layout and the walls", () => {
    expect(MEETING_HALL).toEqual(MEETING_HALL_RECT);
    const w = hallFromWalls();
    for (const k of ["x0", "z0", "x1", "z1"] as const) expect(w[k]).toBeCloseTo(MEETING_HALL_RECT[k], 9);
    expect(meetingLayout().meetingHall).toEqual(MEETING_HALL);
  });
  it("puts the HQ where the island puts it", () => {
    expect(LOTS[0].x).toBe(HQ_FRAME.x);
    expect(LOTS[0].z).toBe(HQ_FRAME.z);
    expect(LOTS[0].ry).toBeCloseTo(HQ_FRAME.ry, 12);
  });
  it("has its doorways where the walls leave gaps", () => {
    const layout = meetingLayout();
    const walls = (layout.features ?? []).filter((f) => f.finish !== "display");
    for (const [ax, az, bx, bz] of HALL_DOORWAYS) {
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      // The middle of each doorway is clear of every wall and screen.
      expect(walls.some((f) => mx >= f.rect.x0 && mx <= f.rect.x1 && mz >= f.rect.z0 && mz <= f.rect.z1)).toBe(false);
      expect(doorwayDistance(mx, mz)).toBe(0);
    }
    expect(inHall(...HALL_ENTRY)).toBe(true);
  });
});

describe("rules", () => {
  it("knows the host, the invited and everyone else", () => {
    const v = view();
    expect(roleOf(v, "h")).toBe("host");
    expect(roleOf(v, "a")).toBe("invited");
    expect(roleOf(v, "z")).toBe("none");
    expect(roleOf(null, "h")).toBe("none");
    expect(roleOf(v, null)).toBe("none");
  });
  it("shows the invite to the invited, not to the host, not once in the hall, not after Not now", () => {
    const v = view({ present: [{ id: "b", seat: 1, since: 0 }] });
    expect(inviteShows(v, "a", null, false)).toBe(true);
    expect(inviteShows(v, "h", null, false)).toBe(false);
    expect(inviteShows(v, "b", null, false)).toBe(false);
    expect(inviteShows(v, "a", v.id, false)).toBe(false);
    expect(inviteShows(v, "a", null, true)).toBe(false);
    expect(inviteShows(v, "z", null, false)).toBe(false);
  });
  it("reads seats, presence and who the host can hand over to", () => {
    const v = view({ present: [{ id: "b", seat: 2, since: 5 }, { id: "h", seat: 1, since: 1 }, { id: "a", seat: null, since: 3 }] });
    expect(isPresent(v, "a")).toBe(true);
    expect(seatOf(v, "b")).toBe(2);
    expect(seatOf(v, "a")).toBeNull();
    expect(handOverTo(v)).toEqual(["a", "b"]);
    expect(notInvited(v, [{ id: "a" }, { id: "z" }])).toEqual([{ id: "z" }]);
  });
  it("says names and times in words", () => {
    expect(namesLine([])).toBe("");
    expect(namesLine(["Ada"])).toBe("Ada");
    expect(namesLine(["Ada", "Bo"])).toBe("Ada and Bo");
    expect(namesLine(["Ada", "Bo", "Cy"])).toBe("Ada, Bo and Cy");
    expect(namesLine(["Ada", "Bo", "Cy", "Di", "Ed"])).toBe("Ada, Bo and 3 others");
    expect(runningFor(0, 30_000)).toBe("Just started");
    expect(runningFor(0, 12 * 60_000)).toBe("12 min");
    expect(runningFor(0, 65 * 60_000)).toBe("1 h 05 min");
  });
});

describe("the store", () => {
  const s0: MeetingState = { ...MEETING_START, view: view(), hiddenFor: view().id, askedAt: 5, asks: [{ id: "z", name: "Zo", at: 1 }, { id: "y", name: "Yu", at: 2 }], look: 3 };
  it("keeps what belongs to the same meeting, drops asks from people now let in", () => {
    const next = applyView(s0, view({ invited: ["h", "a", "b", "z"] }));
    expect(next.asks.map((a) => a.id)).toEqual(["y"]);
    expect(next.hiddenFor).toBe(view().id);
    expect(next.askedAt).toBe(5);
    expect(next.look).toBe(3);
  });
  it("drops everything of an ended or another meeting", () => {
    expect(applyView(s0, null)).toMatchObject({ view: null, asks: [], hiddenFor: null, askedAt: null, look: 0 });
    expect(applyView(s0, view({ id: "fedcba9876543210" }))).toMatchObject({ asks: [], hiddenFor: null, askedAt: null });
  });
  it("keeps one ask per person, newest last, and none from someone already invited", () => {
    const a = applyAsk(s0, { id: "z", name: "Zo", at: 9 });
    expect(a.asks.map((x) => [x.id, x.at])).toEqual([
      ["y", 2],
      ["z", 9],
    ]);
    expect(applyAsk(s0, { id: "a", name: "A", at: 9 })).toBe(s0);
  });
});

describe("keys", () => {
  const seated: MeetingState = { ...MEETING_START, view: view(), phase: "seated", seat: 1 };
  it("turns to screens 1 to 4 and back to the table with 0, only while seated", () => {
    expect(meetingKeyAction("Digit3", seated)).toEqual({ kind: "look", look: 3 });
    expect(meetingKeyAction("Digit0", seated)).toEqual({ kind: "look", look: 0 });
    expect(meetingKeyAction("Digit5", seated)).toBeNull();
    expect(meetingKeyAction("Digit1", { ...seated, phase: "off" })).toBeNull();
  });
  it("stands up with Esc or E, stops a walk with Esc, asks with E at a door", () => {
    expect(meetingKeyAction("Escape", seated)).toEqual({ kind: "stand" });
    expect(meetingKeyAction("KeyE", seated)).toEqual({ kind: "stand" });
    expect(meetingKeyAction("Escape", { ...seated, phase: "walk" })).toEqual({ kind: "cancel" });
    expect(meetingKeyAction("KeyE", { ...MEETING_START, view: view(), atGate: true })).toEqual({ kind: "ask" });
    expect(meetingKeyAction("KeyE", { ...MEETING_START, view: view(), atGate: true, askedAt: 1 })).toBeNull();
    expect(meetingKeyAction("KeyE", MEETING_START)).toBeNull();
    expect(meetingKeyAction("Escape", MEETING_START)).toBeNull();
  });
});

describe("seats and views", () => {
  it("sits facing the table, stands behind the chair, steps out to the seat's approach", () => {
    for (const s of MEETING_SEATS) {
      const u = userSeatFor(s.id);
      expect(Math.hypot(u.stand[0] - TABLE.x, u.stand[1] - TABLE.z)).toBeCloseTo(STAND_RADIUS, 6);
      expect(Math.hypot(u.out[0] - TABLE.x, u.out[1] - TABLE.z)).toBeGreaterThan(STAND_RADIUS);
      // Facing the table's centre.
      const toCentre = Math.atan2(TABLE.x - s.x, TABLE.z - s.z);
      expect(Math.abs(Math.atan2(Math.sin(u.yaw - toCentre), Math.cos(u.yaw - toCentre)))).toBeLessThan(1e-9);
    }
  });
  it("puts a seated disc's top at the floor's DISC_TOP_SEATED", () => {
    expect(SEATED_DISC_TOP).toBeCloseTo(DISC_TOP_SEATED, 9);
  });
  it("frames the table from just behind the seat, looking across to the seat opposite", () => {
    for (const s of MEETING_SEATS.filter((x) => !x.agent)) {
      const shot = tableShot(s.id);
      const across = seatAcross(s);
      const look = Math.atan2(shot.look[0] - shot.pos[0], shot.look[2] - shot.pos[2]);
      const toAcross = Math.atan2(across.x - shot.pos[0], across.z - shot.pos[2]);
      expect(Math.abs(Math.atan2(Math.sin(look - toAcross), Math.cos(look - toAcross)))).toBeLessThan(0.05);
      // Behind the person's head, above it, and inside the hall.
      expect(Math.hypot(shot.pos[0] - TABLE.x, shot.pos[2] - TABLE.z)).toBeGreaterThan(Math.hypot(s.x - TABLE.x, s.z - TABLE.z));
      expect(shot.pos[1]).toBeGreaterThan(1.6);
      expect(inHall(shot.pos[0], shot.pos[2])).toBe(true);
    }
  });
  it("fits each screen in theater view, straight on, from inside the hall", () => {
    fc.assert(
      fc.property(fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<1 | 2 | 3 | 4>, fc.double({ min: 1.2, max: 2.4, noNaN: true }), (n, aspect) => {
        const sc = screenByNumber(n);
        const vfov = (42 * Math.PI) / 180;
        const shot = screenShot(sc, vfov, aspect);
        const d = Math.hypot(shot.pos[0] - sc.x, shot.pos[2] - sc.z);
        const t = Math.tan(vfov / 2);
        // The whole picture is in view: its half height and half width fit.
        return d * t >= sc.height / 2 && d * t * aspect >= sc.width / 2 - 1e-9 && inHall(shot.pos[0], shot.pos[2]) && Math.abs(shot.pos[1] - sc.y) < 1e-9;
      }),
      { numRuns: 100 },
    );
    expect(MEETING_SCREENS.map((s) => s.n)).toEqual([1, 2, 3, 4]);
  });
});

describe("camera discs", () => {
  it("lays the name along the bottom, left to right, centred on the bottom", () => {
    const a = arcLayout([10, 10, 10], 100);
    expect(a[0]).toBeGreaterThan(Math.PI / 2);
    expect(a[2]).toBeLessThan(Math.PI / 2);
    expect(a[1]).toBeCloseTo(Math.PI / 2, 9);
  });
  it("trims a long name to fit", () => {
    const measure = (s: string) => s.length * 10;
    expect(fitName("Ada", measure, 100)).toBe("Ada");
    const t = fitName("Bartholomew Montgomery", measure, 100);
    expect(t.endsWith("…")).toBe(true);
    expect(measure(t)).toBeLessThanOrEqual(100);
  });
  it("gives each person a steady colour, never pink", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), (id) => personColour(id) === personColour(id) && PERSON_COLOURS.includes(personColour(id))),
      { numRuns: 100 },
    );
    for (const c of PERSON_COLOURS) {
      const n = parseInt(c.slice(1), 16);
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      // Pink: red high, blue well over green.
      expect(r > 200 && b > g + 30).toBe(false);
    }
  });
});

describe("the sign and the screens", () => {
  it("says the meeting with names from the office, me by my name", () => {
    const v = view({ present: [{ id: "a", seat: 1, since: 0 }, { id: "me", seat: 2, since: 1 }], hostId: "me" });
    const b = boardFor(v, [{ id: "a", name: "Ada" }], "me", "Sam");
    expect(b).toEqual({ title: "Weekly sync", host: "Sam", here: ["Ada", "Sam"] });
    expect(boardFor(null, [], null, "")).toBeNull();
    expect(signLine(b!)).toBe("Hosted by Sam · Ada and Sam inside");
    expect(signLine({ ...b!, here: [] })).toBe("Hosted by Sam · nobody inside yet");
  });
  it("fits the people line in two lines, then says how many more", () => {
    const measure = (s: string) => s.length * 10;
    const names = Array.from({ length: 11 }, (_, i) => `Name${i}`);
    const lines = peopleLines(names, measure, 200);
    expect(lines.length).toBeLessThanOrEqual(2);
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(200);
    expect(lines.at(-1)).toMatch(/\+\d+ more$/);
    expect(peopleLines(["Ada", "Bo"], measure, 200)).toEqual(["Ada · Bo"]);
  });
});

describe("a person's walk to a seat", () => {
  const layout = meetingLayout();
  const clearance = (path: readonly [number, number][]): number => {
    let worst = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i];
      const [bx, bz] = path[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.05));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        for (const b of layout.walkable.blockers) worst = Math.min(worst, distanceToBlocker(b, x, z));
      }
    }
    return worst;
  };
  const starts: [number, number][] = [HALL_ENTRY, [3.15, 2.6], [0, -3], [-8, 0], [9, 6]];
  it("keeps the body clear of every chair and wall, and turns in curves", () => {
    for (const from of starts)
      for (const s of MEETING_SEATS) {
        if (s.agent) continue;
        const seat = userSeatFor(s.id);
        const path = personPath(layout, from, seat.out, [seat.stand]);
        expect(path, `seat ${s.id} from ${from}`).not.toBeNull();
        // Up to the approach point behind the chair; the last step in to the chair's back is radial.
        expect(clearance(path!.slice(0, -1)), `seat ${s.id} from ${from}`).toBeGreaterThanOrEqual(0.3);
        expect(path!.at(-1)).toEqual(seat.stand);
        // No turn sharper than 50 degrees at one point (rounded corners are many small turns).
        for (let i = 1; i < path!.length - 1; i++) {
          const [ax, az] = path![i - 1];
          const [bx, bz] = path![i];
          const [cx, cz] = path![i + 1];
          const a = Math.atan2(bx - ax, bz - az);
          const b = Math.atan2(cx - bx, cz - bz);
          let d = Math.abs(b - a) % (2 * Math.PI);
          if (d > Math.PI) d = 2 * Math.PI - d;
          if (Math.hypot(bx - ax, bz - az) > 0.3 && Math.hypot(cx - bx, cz - bz) > 0.3) expect(d, `seat ${s.id} from ${from} at ${i}`).toBeLessThan((50 * Math.PI) / 180);
        }
      }
  });
});

describe("a disc's initials", () => {
  it("takes the first and last word, or one letter for one word", async () => {
    const { initialsOf } = await import("../discBadges");
    expect(initialsOf("Mia Chen")).toBe("MC");
    expect(initialsOf("Adithya")).toBe("A");
    expect(initialsOf("  ana maria lopez ")).toBe("AL");
    expect(initialsOf("")).toBe("?");
  });
});
