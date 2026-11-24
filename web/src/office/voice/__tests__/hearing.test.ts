import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { specialLayout } from "../../interior/specialLayout";
import { MEETING_HALL as LAYOUT_HALL } from "../../interior/meetingFloor";
import { BOARDROOM, type Boardroom, gainAt, MEETING_HALL_ROOM, roomOf, type VoiceRoom, HEARING, hearing, inBoardroom, LINK_START, type LinkState, linkStep, type PeerPlace, type Place, type Space } from "../hearing";

const lobby: Space = { k: "building", id: "hq", level: 0 };
const top: Space = { k: "building", id: "hq", level: 27 };
const island: Space = { k: "island" };

/** The HQ boardroom with world = HQ-local, so positions below read as room coordinates. */
const room: Boardroom = { building: BOARDROOM.building, level: BOARDROOM.level, rect: BOARDROOM.rect, toLocal: (x, z) => [x, z] };

const at = (x: number, z: number, sp: Space = lobby): Place => ({ p: [x, 0, z], sp });
const peer = (id: string, x: number, z: number, sp: Space = lobby): PeerPlace => ({ id, ...at(x, z, sp) });
const none = new Set<string>();
const one = (me: Place, p: PeerPlace, subscribed: ReadonlySet<string> = none) => hearing(me, [p], room, subscribed).peers[0];

describe("gain", () => {
  it("is full up to 2 m and silent from 8 m", () => {
    expect(gainAt(0)).toBe(1);
    expect(gainAt(2)).toBe(1);
    expect(gainAt(8)).toBe(0);
    expect(gainAt(20)).toBe(0);
    expect(gainAt(5)).toBeCloseTo(0.5, 5);
  });

  it("never rises with distance and stays within 0..1", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 20, noNaN: true }), fc.double({ min: 0, max: 20, noNaN: true }), (a, b) => {
        const [near, far] = a <= b ? [a, b] : [b, a];
        expect(gainAt(far)).toBeLessThanOrEqual(gainAt(near));
        expect(gainAt(a)).toBeGreaterThanOrEqual(0);
        expect(gainAt(a)).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("has no jumps: a 1 cm step changes the gain by under 1%", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 10, noNaN: true }), (d) => {
        expect(Math.abs(gainAt(d + 0.01) - gainAt(d))).toBeLessThan(0.01);
      }),
    );
  });
});

describe("open-space hearing", () => {
  it("subscribes within 8 m at the curve's gain", () => {
    const h = one(at(0, 0), peer("a", 5, 0));
    expect(h).toMatchObject({ id: "a", subscribe: true, camera: true, d: 5 });
    expect(h.gain).toBeCloseTo(gainAt(5), 10);
  });

  it("uses the floor plane only", () => {
    const h = hearing({ p: [0, 0, 0], sp: lobby }, [{ id: "a", p: [3, 4, 4], sp: lobby }], room, none).peers[0];
    expect(h.d).toBe(5);
  });

  it("has a dead band: a new peer past 8 m is not subscribed, a subscribed one is kept to 9 m", () => {
    expect(one(at(0, 0), peer("a", 8.5, 0)).subscribe).toBe(false);
    const kept = one(at(0, 0), peer("a", 8.5, 0), new Set(["a"]));
    expect(kept.subscribe).toBe(true);
    expect(kept.gain).toBe(0);
    expect(one(at(0, 0), peer("a", 9.01, 0), new Set(["a"])).subscribe).toBe(false);
  });

  it("never hears a peer in another space, however close", () => {
    for (const sp of [island, top, { k: "building", id: "dept-1", level: 0 } as Space, { k: "building", id: "hq", level: 3 } as Space]) {
      const h = one(at(0, 0), peer("a", 0.5, 0, sp), new Set(["a"]));
      expect(h).toMatchObject({ gain: 0, subscribe: false, camera: false, d: Infinity });
    }
  });

  it("is symmetric: two people hear each other at the same gain", () => {
    fc.assert(
      fc.property(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), (ax, az, bx, bz) => {
        const ab = one(at(ax, az), peer("b", bx, bz));
        const ba = one(at(bx, bz), peer("a", ax, az));
        expect(ab.subscribe).toBe(ba.subscribe);
        expect(ab.gain).toBeCloseTo(ba.gain, 10);
      }),
    );
  });

  it("walking past fades in and out smoothly, with one subscribe and one unsubscribe", () => {
    // Two people pass 1 m apart in the lobby; one walks along x at 1.4 m/s, read at 10 Hz.
    let subscribed = new Set<string>();
    let changes = 0;
    let last = 0;
    let maxStep = 0;
    for (let t = 0; t <= 200; t++) {
      const x = -14 + t * 0.14;
      const h = one(at(0, 0), peer("a", x, 1), subscribed);
      if (h.subscribe !== subscribed.has("a")) changes++;
      subscribed = h.subscribe ? new Set(["a"]) : new Set();
      maxStep = Math.max(maxStep, Math.abs(h.gain - last));
      last = h.gain;
    }
    expect(changes).toBe(2);
    expect(maxStep).toBeLessThan(0.1);
  });
});

describe("boardroom", () => {
  it("is the CEO office meeting room: the rect and display match the layout", () => {
    const ceo = specialLayout(27);
    const zone = ceo.zones.find((z) => z.cell === "boardroom");
    expect(zone?.rect).toEqual(BOARDROOM.rect);
    const displays = (ceo.features ?? []).filter((f) => f.finish === "display");
    expect(displays).toHaveLength(1);
    const d = displays[0];
    expect((d.rect.x0 + d.rect.x1) / 2).toBeCloseTo(BOARDROOM.display.x, 6);
    expect((d.y0 + d.y1) / 2).toBeCloseTo(BOARDROOM.display.y, 6);
    expect(d.rect.x1 - d.rect.x0).toBeCloseTo(BOARDROOM.display.width, 6);
    expect(d.y1 - d.y0).toBeCloseTo(BOARDROOM.display.height, 6);
    // Faces +z (into the room); the plane sits 1 cm off the display's face.
    expect(BOARDROOM.display.z - d.rect.z1).toBeCloseTo(0.01, 6);
    expect(d.rect.z1).toBeGreaterThan(BOARDROOM.rect.z0 - 0.1);
  });

  it("counts only its building and level, and not the doorway", () => {
    expect(inBoardroom(at(7.45, 1, top), room)).toBe(true);
    expect(inBoardroom(at(7.45, 1, lobby), room)).toBe(false);
    expect(inBoardroom(at(7.45, 1, { k: "building", id: "dept-1", level: 27 }), room)).toBe(false);
    expect(inBoardroom(at(7.45, 1, island), room)).toBe(false);
    // The doorway is in the west wall (x 5.0, z 1.95 to 3.6).
    expect(inBoardroom(at(5.1, 2.8, top), room)).toBe(false);
    expect(inBoardroom(at(5.4, 2.8, top), room)).toBe(true);
    expect(inBoardroom(at(4.5, 2.8, top), room)).toBe(false);
  });

  it("uses the building frame from toLocal", () => {
    // A frame shifted 100 m along world x.
    const shifted: Boardroom = { ...room, toLocal: (x, z) => [x - 100, z] };
    expect(inBoardroom(at(107.45, 1, top), shifted)).toBe(true);
    expect(inBoardroom(at(7.45, 1, top), shifted)).toBe(false);
  });

  it("everyone inside hears everyone at full volume, whatever the distance", () => {
    const h = one(at(5.4, -1.4, top), peer("a", 9.6, 3.2, top));
    expect(h).toMatchObject({ gain: 1, subscribe: true, camera: true });
    expect(h.d).toBeGreaterThan(HEARING.full);
  });

  it("inside and outside do not hear each other, even through the glass", () => {
    const inside = at(5.4, 0, top);
    const outside = peer("a", 4.6, 0, top);
    expect(one(inside, outside, new Set(["a"]))).toMatchObject({ gain: 0, subscribe: false, camera: false });
    expect(one(at(4.6, 0, top), peer("b", 5.4, 0, top), new Set(["b"]))).toMatchObject({ gain: 0, subscribe: false });
  });
});

describe("company", () => {
  it("counts a hearable peer within 10 m (a head start before the 8 m range)", () => {
    const h = hearing(at(0, 0), [peer("a", 9.5, 0)], room, none);
    expect(h.company).toBe(true);
    expect(h.peers[0].subscribe).toBe(false);
    expect(hearing(at(0, 0), [peer("a", 10.5, 0)], room, none).company).toBe(false);
    expect(hearing(at(0, 0), [peer("a", 1, 0, island)], room, none).company).toBe(false);
  });

  it("in the boardroom counts only others in the boardroom", () => {
    expect(hearing(at(6, 0, top), [peer("a", 4.5, 0, top)], room, none)).toMatchObject({ inBoardroom: true, company: false });
    expect(hearing(at(6, 0, top), [peer("a", 9, 3, top)], room, none)).toMatchObject({ inBoardroom: true, company: true });
  });
});

describe("connect and idle disconnect", () => {
  type Step = { t: number; inBoardroom?: boolean; company?: boolean };
  /** Runs the steps (seconds) and returns `want` after each one. */
  const run = (steps: Step[], start: LinkState = LINK_START) => {
    let s = start;
    return steps.map((st) => {
      s = linkStep(s, { now: st.t * 1000, inRoom: st.inBoardroom ?? false, company: st.company ?? false });
      return s.want;
    });
  };

  it("never connects for nobody", () => {
    expect(run([{ t: 0 }, { t: 10 }, { t: 100 }])).toEqual([false, false, false]);
  });

  it("connects with company and drops 30 s after the last of it", () => {
    expect(run([{ t: 0 }, { t: 1, company: true }, { t: 5, company: true }, { t: 6 }, { t: 34.9 }, { t: 35 }, { t: 40 }])).toEqual([false, true, true, true, true, false, false]);
  });

  it("company coming back restarts the 30 s", () => {
    expect(run([{ t: 0, company: true }, { t: 20 }, { t: 25, company: true }, { t: 50 }, { t: 55 }])).toEqual([true, true, true, true, false]);
  });

  it("walking into the boardroom connects; alone for 30 s drops it and it stays off", () => {
    expect(run([{ t: 0 }, { t: 1, inBoardroom: true }, { t: 30.9, inBoardroom: true }, { t: 31, inBoardroom: true }, { t: 90, inBoardroom: true }])).toEqual([false, true, true, false, false]);
  });

  it("after dropping alone, someone coming in reconnects", () => {
    expect(run([{ t: 0, inBoardroom: true }, { t: 31, inBoardroom: true }, { t: 40, inBoardroom: true, company: true }])).toEqual([true, false, true]);
  });

  it("after dropping alone, leaving and coming back connects again", () => {
    expect(run([{ t: 0, inBoardroom: true }, { t: 31, inBoardroom: true }, { t: 32 }, { t: 33, inBoardroom: true }])).toEqual([true, false, false, true]);
  });

  it("the last one left in the boardroom drops 30 s after the others went", () => {
    expect(run([{ t: 0, inBoardroom: true, company: true }, { t: 600, inBoardroom: true, company: true }, { t: 601, inBoardroom: true }, { t: 629.9, inBoardroom: true }, { t: 630, inBoardroom: true }])).toEqual([true, true, true, true, false]);
  });

  it("walking out of a meeting keeps the 30 s tail from the last company", () => {
    expect(run([{ t: 0, inBoardroom: true, company: true }, { t: 10 }, { t: 29.9 }, { t: 30 }])).toEqual([true, true, true, false]);
  });

  it("is only on with company, a boardroom visit, or within the tails after them", () => {
    const step = fc.record({ dt: fc.double({ min: 0, max: 40_000, noNaN: true }), inBoardroom: fc.boolean(), company: fc.boolean() });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        let s = LINK_START;
        let now = 0;
        let lastReason = -Infinity;
        let wasIn = false;
        for (const st of steps) {
          now += st.dt;
          if (st.company || (st.inBoardroom && !wasIn)) lastReason = now;
          wasIn = st.inBoardroom;
          s = linkStep(s, { now, inRoom: st.inBoardroom, company: st.company });
          if (st.company) expect(s.want).toBe(true);
          if (s.want) expect(now - lastReason).toBeLessThan(Math.max(HEARING.idleMs, HEARING.aloneMs));
        }
      }),
    );
  });
});

// --- Rooms (spec meetings): the boardroom and the meeting hall ---------------------------------

describe("rooms", () => {
  const floor28: Space = { k: "building", id: "hq", level: 28 };
  const board: VoiceRoom = { id: "boardroom", ...room };
  const hall = (members?: string[]): VoiceRoom => ({ id: "meeting-hall", ...MEETING_HALL_ROOM, toLocal: (x, z) => [x, z], ...(members ? { members: new Set(members) } : {}) });
  const at28 = (x: number, z: number): Place => at(x, z, floor28);
  const p28 = (id: string, x: number, z: number): PeerPlace => peer(id, x, z, floor28);
  const rooms = (members?: string[]) => [board, hall(members)];

  it("uses the same hall rect as the floor's layout", () => {
    expect(MEETING_HALL_ROOM.rect).toEqual(LAYOUT_HALL);
  });

  it("lets everyone in the meeting hear everyone in the hall at full volume, at any distance", () => {
    const h = hearing({ ...at28(-5, 2), id: "me" }, [p28("a", 5, 15), p28("b", 0, 8)], rooms(["me", "a", "b"]), none);
    expect(h).toMatchObject({ room: "meeting-hall", inBoardroom: false, shut: false, company: true });
    expect(h.peers.map((x) => [x.gain, x.subscribe, x.camera])).toEqual([
      [1, true, true],
      [1, true, true],
    ]);
  });

  it("keeps the foyer and the huddle corner on proximity voice, out of the hall", () => {
    // Foyer by the hall's back screen, huddle past its east screen; nobody hears across the walls.
    const foyer = at28(0, -1);
    const huddle = p28("h", 12, 9);
    const inHall = p28("in", 0, 2.5);
    const h = hearing({ ...foyer, id: "me" }, [inHall, p28("f", 1.5, -1.5), huddle], rooms(["me", "in"]), none);
    expect(h.room).toBeNull();
    expect(h.peers[0]).toMatchObject({ gain: 0, subscribe: false });
    expect(h.peers[1].gain).toBe(1);
    expect(h.peers[2].subscribe).toBe(false);
    // In the huddle corner: proximity with the person beside you.
    const hh = hearing({ ...at28(12.5, 9), id: "me" }, [huddle], rooms(["me"]), none);
    expect(hh.room).toBeNull();
    expect(hh.peers[0].gain).toBeGreaterThan(0.9);
  });

  it("shuts out someone in the hall who is not in the meeting, both ways", () => {
    const members = ["a", "b"];
    const outsider = hearing({ ...at28(0, 6), id: "x" }, [p28("a", 0.5, 6), p28("b", 2, 8)], rooms(members), none);
    expect(outsider).toMatchObject({ room: null, shut: true, company: false });
    expect(outsider.peers.every((p) => p.gain === 0 && !p.subscribe)).toBe(true);
    const member = hearing({ ...at28(0.5, 6), id: "a" }, [p28("x", 0, 6), p28("b", 2, 8)], rooms(members), none);
    expect(member.peers.map((p) => p.subscribe)).toEqual([false, true]);
  });

  it("with no meeting, anyone in the hall hears anyone in it", () => {
    const h = hearing({ ...at28(-5, 3), id: "me" }, [p28("a", 5, 14)], rooms(), none);
    expect(h.room).toBe("meeting-hall");
    expect(h.peers[0].gain).toBe(1);
  });

  it("keeps the boardroom as it was, and never mixes the two rooms", () => {
    const h = hearing({ ...at(6, 0, top), id: "me" }, [peer("a", 9, 3, top), p28("b", 0, 8)], rooms(["b"]), none);
    expect(h).toMatchObject({ room: "boardroom", inBoardroom: true, company: true });
    expect(h.peers.map((p) => p.gain)).toEqual([1, 0]);
  });

  it("finds the room of a place", () => {
    expect(roomOf(at28(0, 8), rooms())?.id).toBe("meeting-hall");
    expect(roomOf(at(7.45, 1, top), rooms())?.id).toBe("boardroom");
    expect(roomOf(at28(0, -4), rooms())).toBeNull();
  });

  it("counts another present person as company, and alone in the hall drops like the boardroom", () => {
    let s: LinkState = LINK_START;
    const h = hearing({ ...at28(0, 6), id: "me" }, [p28("a", 2, 9)], rooms(["me", "a"]), none);
    s = linkStep(s, { now: 0, inRoom: h.room !== null, company: h.company });
    expect(s.want).toBe(true);
    const alone = hearing({ ...at28(0, 6), id: "me" }, [], rooms(["me"]), none);
    s = linkStep(s, { now: 1000, inRoom: alone.room !== null, company: alone.company });
    expect(s.want).toBe(true);
    s = linkStep(s, { now: 31_001, inRoom: true, company: false });
    expect(s.want).toBe(false);
  });
});
