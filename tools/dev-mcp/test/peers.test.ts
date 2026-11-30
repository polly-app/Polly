import { inMeetingHall, MEETING_HALL_RECT, hqLocal, parseClientMessage, parseMeetingClientMessage, PROTOCOL_VERSION } from "@polly/net";
import { describe, expect, it } from "vitest";
import { Bot, type BotSocket, checkedClient, checkedMeeting } from "../src/peers/bot.ts";
import { HALL_SPOT, hqWorld, lobbySpot, OUTSIDE_HALL, seatPose, walkLength, walkPose } from "../src/peers/paths.ts";
import { toStep } from "../src/peers/tools.ts";

type Listener = (e: never) => void;

/** A socket that records what is sent and lets the test play the server. */
class FakeSocket implements BotSocket {
  readyState = 0;
  sent: string[] = [];
  closed: { code?: number; reason?: string } | null = null;
  private on: Record<string, Listener[]> = {};
  addEventListener(type: string, fn: Listener) {
    (this.on[type] ??= []).push(fn);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number, reason?: string) {
    this.closed = { code, reason };
    this.readyState = 3;
  }
  emit(type: string, e: unknown = {}) {
    for (const fn of this.on[type] ?? []) fn(e as never);
  }
  open() {
    this.readyState = 1;
    this.emit("open");
  }
  serve(msg: object) {
    this.emit("message", { data: JSON.stringify(msg) });
  }
  json(): Array<{ t: string } & Record<string, unknown>> {
    return this.sent.filter((s) => s !== "ping").map((s) => JSON.parse(s));
  }
  states() {
    return this.json().filter((m) => m.t === "state") as Array<{ t: "state"; s: { p: number[]; seq: number; anim: string; sp: unknown } }>;
  }
}

const RESUME = "r".repeat(32);
const welcome = (selfId = "self01", peers: unknown[] = []) => ({ t: "welcome", selfId, resume: RESUME, peers, serverTime: 1 });

function makeBot(sock = new FakeSocket(), lookup?: (id: string) => string) {
  const [x, z] = lobbySpot(0);
  const bot = new Bot({
    id: "b1",
    name: "Ava",
    avatar: "Female_Adult_03",
    server: "http://localhost:8787",
    code: "0123456789ABCDEF",
    start: { x, y: 4.27, z, yaw: 0, anim: "idle", spd: 0, air: 0, sp: { k: "building", id: "hq", level: 0 } },
    open: () => sock,
    lookup,
    now: () => 0,
  });
  bot.connect(false);
  sock.open();
  return { bot, sock };
}

describe("messages", () => {
  it("says hello with the protocol version, name and look, and the resume token on a reconnect", () => {
    const { bot, sock } = makeBot();
    expect(sock.json()[0]).toEqual({ t: "hello", v: PROTOCOL_VERSION, name: "Ava", look: { avatar: "Female_Adult_03" } });
    expect(parseClientMessage(sock.sent[0])).not.toBeNull();
    sock.serve(welcome());
    expect(bot.status).toBe("live");
    expect(bot.selfId).toBe("self01");
    sock.emit("close", { code: 1006, reason: "" });
    expect(bot.status).toBe("reconnecting");
    sock.open();
    expect(sock.json().at(-1)).toMatchObject({ t: "hello", resume: RESUME });
  });

  it("fails locally on a message the server would drop", () => {
    expect(() => checkedClient({ t: "hello", v: 1, name: "  ", look: { avatar: "x" } })).toThrow(/drop/);
    expect(() => checkedClient({ t: "hello", v: 1, name: "Ok", look: { avatar: "https://evil/x.glb" } })).toThrow(/drop/);
    expect(() => checkedMeeting({ t: "meeting-start", title: "   ", invited: [] })).toThrow(/drop/);
    expect(() => checkedClient({ t: "screen-claim", screen: 7 as never })).toThrow(/drop/);
    const ok = checkedMeeting({ t: "meeting-start", title: "Standup", invited: ["abc123"] });
    expect(parseMeetingClientMessage(ok)).toEqual({ t: "meeting-start", title: "Standup", invited: ["abc123"] });
  });

  it("refuses a bad bot before it opens a socket", () => {
    const bot = new Bot({ id: "b9", name: "\u0000", avatar: "Female_Adult_03", server: "http://localhost:8787", code: "X", start: { x: 0, y: 0, z: 0, yaw: 0, anim: "idle", spd: 0, air: 0, sp: { k: "island" } }, open: () => new FakeSocket() });
    expect(() => bot.connect(false)).toThrow(/drop/);
  });

  it("keeps what it hears: people, their moves, who left, the meeting and asks", () => {
    const { bot, sock } = makeBot();
    sock.serve(welcome("self01", [{ id: "p2", name: "Ben", look: { avatar: "Male_Adult_02" }, s: null }]));
    sock.serve({ t: "joined", peer: { id: "p3", name: "Chloe", look: { avatar: "Female_Adult_08" }, s: null } });
    const s = { p: [1, 2, 3], yaw: 0, anim: "walk", spd: 3.3, air: 0, sp: { k: "building", id: "hq", level: 0 }, seq: 4 };
    sock.serve({ t: "batch", serverTime: 2, states: [["p2", s]] });
    sock.serve({ t: "batch", serverTime: 3, states: [["p2", { ...s, p: [9, 9, 9], seq: 3 }]] }); // older: ignored
    sock.serve({ t: "left", id: "p3" });
    sock.serve({ t: "meeting-asked", id: "p2", name: "Ben" });
    sock.serve({ t: "screen", holder: "p2" });
    sock.serve({ t: "g-lobby", whatever: 1 });
    expect(bot.peers.get("p2")?.s?.p).toEqual([1, 2, 3]);
    expect(bot.peers.has("p3")).toBe(false);
    expect(bot.asked).toEqual([{ id: "p2", name: "Ben" }]);
    expect(bot.screenHolder).toBe("p2");
    expect(bot.otherHeard.get("g-lobby")).toBe(1);
  });

  it("stops for good on a final close, without reconnecting", () => {
    const { bot, sock } = makeBot();
    sock.serve({ t: "error", code: "full" });
    sock.emit("close", { code: 4003, reason: "full" });
    expect(bot.status).toBe("refused");
    expect(bot.error).toMatch(/full/);
    expect(sock.closed).not.toBeNull();
  });
});

describe("the change-only state loop", () => {
  it("sends once on welcome, nothing while standing still, and at most every 100 ms while walking", () => {
    const { bot, sock } = makeBot();
    bot.tick(0);
    expect(sock.states()).toHaveLength(0); // not welcomed yet
    sock.serve(welcome());
    bot.tick(0);
    expect(sock.states()).toHaveLength(1);
    for (let t = 25; t <= 1000; t += 25) bot.tick(t);
    expect(sock.states()).toHaveLength(1); // still: nothing
    const [x, z] = [bot.draft.x, bot.draft.z];
    bot.do([{ walk: [[x + 3.3, z]] }]);
    for (let t = 1000; t <= 2500; t += 25) bot.tick(t);
    const states = sock.states();
    const walking = states.slice(1);
    // 1 s of walking at 3.3 m/s, one state per 100 ms at most, then the stop.
    expect(walking.length).toBeGreaterThanOrEqual(9);
    expect(walking.length).toBeLessThanOrEqual(12);
    expect(walking.at(-1)!.s.anim).toBe("idle");
    expect(walking.at(-1)!.s.p[0]).toBeCloseTo(x + 3.3, 1);
    // seq always grows and every state passes the server's guard.
    for (let i = 1; i < states.length; i++) expect(states[i].s.seq).toBeGreaterThan(states[i - 1].s.seq);
    for (const raw of sock.sent.filter((r) => r.includes('"state"'))) expect(parseClientMessage(raw)).not.toBeNull();
    const n = states.length;
    for (let t = 2500; t <= 4000; t += 25) bot.tick(t);
    expect(sock.states()).toHaveLength(n); // stopped: quiet again
  });

  it("pings every 2 s", () => {
    const { bot, sock } = makeBot();
    sock.serve(welcome());
    for (let t = 0; t <= 4000; t += 25) bot.tick(t);
    expect(sock.sent.filter((s) => s === "ping")).toHaveLength(2); // at 2 s and 4 s
  });

  it("rides the lift: stands still, then the space changes", () => {
    const { bot, sock } = makeBot();
    sock.serve(welcome());
    bot.do([{ floor: 28 }]);
    for (let t = 0; t <= 1000; t += 25) bot.tick(t);
    expect(bot.draft.sp).toEqual({ k: "building", id: "hq", level: 0 });
    for (let t = 1000; t <= 2000; t += 25) bot.tick(t);
    expect(bot.draft.sp).toEqual({ k: "building", id: "hq", level: 28 });
    expect(sock.states().at(-1)!.s.sp).toEqual({ k: "building", id: "hq", level: 28 });
  });

  it("joins a meeting by walking into the hall and sitting in the seat the room gives", () => {
    const { bot, sock } = makeBot(new FakeSocket(), (id) => (id === "b2" ? "p2" : id));
    sock.serve(welcome());
    bot.do([{ meeting: "start", title: "Standup", invite: ["b2"] }, { meeting: "join" }]);
    let t = 0;
    for (; t <= 8000; t += 25) {
      bot.tick(t);
      // Play the room: once the bot is in the hall, it is present in seat 5.
      if (inMeetingHall({ p: [bot.draft.x, bot.draft.y, bot.draft.z], sp: bot.draft.sp }) && !bot.meeting?.present.length) {
        sock.serve({ t: "meeting", m: { id: "0123456789abcdef", title: "Standup", hostId: "self01", invited: ["self01", "p2"], present: [{ id: "self01", seat: 5, since: t }], startedAt: 0, screens: [] } });
      }
    }
    expect(sock.json().find((m) => m.t === "meeting-start")).toEqual({ t: "meeting-start", title: "Standup", invited: ["p2"] });
    expect(bot.draft.anim).toBe("sit");
    const seat = seatPose(5);
    expect(bot.draft.x).toBeCloseTo(seat.x, 2);
    expect(bot.draft.z).toBeCloseTo(seat.z, 2);
    expect(bot.idle).toBe(true);
    bot.do([{ meeting: "leave" }]);
    for (t = 8000; t <= 16000; t += 25) bot.tick(t);
    expect(bot.draft.anim).toBe("idle");
    expect(inMeetingHall({ p: [bot.draft.x, 0, bot.draft.z], sp: bot.draft.sp })).toBe(false);
  });

  it("asks to join only after the state that puts it on the Meeting floor has gone out", () => {
    const { bot, sock } = makeBot();
    sock.serve(welcome());
    bot.do([{ meeting: "ask" }]);
    for (let t = 0; t <= 3000; t += 25) bot.tick(t);
    const msgs = sock.json().filter((m) => m.t === "state" || m.t === "meeting-ask-join");
    const ask = msgs.findIndex((m) => m.t === "meeting-ask-join");
    expect(ask).toBeGreaterThan(0);
    expect((msgs[ask - 1] as unknown as { s: { sp: unknown } }).s.sp).toEqual({ k: "building", id: "hq", level: 28 });
  });

  it("a step that fails stops the queue and says why", () => {
    const { bot, sock } = makeBot();
    sock.serve(welcome());
    bot.do([{ seat: 0 }, { wait: 10 }]);
    bot.tick(0);
    expect(bot.error).toMatch(/seats are 1 to 11/);
    expect(bot.idle).toBe(true);
  });
});

describe("paths", () => {
  it("walks straight lines at the given speed", () => {
    const w = { from: [0, 0] as [number, number], points: [[3, 0], [3, 4]] as [number, number][], speed: 2, startedAt: 0 };
    expect(walkLength(w)).toBe(7);
    expect(walkPose(w, 1000, 0)).toMatchObject({ x: 2, z: 0, moving: true });
    expect(walkPose(w, 2500, 0)).toMatchObject({ x: 3, z: 2, moving: true });
    expect(walkPose(w, 5000, 0)).toMatchObject({ x: 3, z: 4, done: true });
    expect(walkPose(w, 2500, 0).yaw).toBeCloseTo(0, 5); // +z
  });

  it("puts the hall spots and seats where the room counts them", () => {
    const floor = { k: "building" as const, id: "hq", level: 28 };
    expect(inMeetingHall({ p: [HALL_SPOT[0], 0, HALL_SPOT[1]], sp: floor })).toBe(true);
    expect(inMeetingHall({ p: [OUTSIDE_HALL[0], 0, OUTSIDE_HALL[1]], sp: floor })).toBe(false);
    for (let s = 1; s <= 11; s++) {
      const p = seatPose(s);
      expect(inMeetingHall({ p: [p.x, 0, p.z], sp: floor })).toBe(true);
    }
    const [lx, lz] = hqLocal(...hqWorld(1.5, 2.5));
    expect(lx).toBeCloseTo(1.5, 9);
    expect(lz).toBeCloseTo(2.5, 9);
    expect(MEETING_HALL_RECT.z1).toBeGreaterThan(14);
  });
});

describe("tool steps", () => {
  it("takes exactly one action per step", () => {
    expect(toStep({ walk: [[1, 2]], run: true })).toEqual({ walk: [[1, 2]], run: true, speed: undefined });
    expect(toStep({ meeting: "let-in", ids: ["b2"] })).toEqual({ meeting: "let-in", ids: ["b2"] });
    expect(() => toStep({ walk: [[1, 2]], talk: true })).toThrow(/exactly one/);
    expect(() => toStep({})).toThrow(/exactly one/);
    expect(() => toStep({ meeting: "invite" })).toThrow(/needs ids/);
  });
});
