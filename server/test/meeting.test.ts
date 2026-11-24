// The office's meeting (spec meetings): start, one at a time, invite, ask and let in, seats from
// presence, host-only actions, hand-off when the host leaves, the 60 s empty grace on the ghost
// alarm, and state across a restart.
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { HQ_FRAME, type MeetingServerMessage, type MeetingView, PROTOCOL_VERSION, type PeerState, type ServerMessage, type Space } from "@polly/net";
import { open, ORIGIN, type Sock, sleep } from "./sock";

const MEETING_FLOOR: Space = { k: "building", id: "hq", level: 28 };

async function makeOffice(): Promise<string> {
  const res = await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  return ((await res.json()) as { code: string }).code;
}

type Msg = ServerMessage | MeetingServerMessage;
type Person = { s: Sock<Msg>; id: string; seq: number };

async function join(code: string, name: string): Promise<Person> {
  const s = await open<Msg>(`/parties/office/${code}`);
  s.send({ t: "hello", v: PROTOCOL_VERSION, name, look: { avatar: "Business_Male_02" } });
  const w = await s.next("welcome");
  return { s, id: w.selfId, seq: 0 };
}

/** World position of an HQ-local point. */
const world = (x: number, z: number): [number, number, number] => {
  const c = Math.cos(HQ_FRAME.ry);
  const s = Math.sin(HQ_FRAME.ry);
  return [HQ_FRAME.x + c * x + s * z, 120, HQ_FRAME.z - s * x + c * z];
};

/** Moves a person to HQ-local (x, z) on a space. */
function moveTo(p: Person, x: number, z: number, sp: Space = MEETING_FLOOR) {
  p.seq += 1;
  const s: PeerState = { p: world(x, z), yaw: 0, anim: "idle", spd: 0, air: 0, sp, seq: p.seq };
  p.s.send({ t: "state", s });
}
const intoHall = (p: Person, x = 0) => moveTo(p, x, 6);
const toFoyer = (p: Person) => moveTo(p, 0, -4);

/** The next `meeting` view that passes `where`. */
const view = async (p: Person, where: (m: MeetingView | null) => boolean = () => true, ms = 3000): Promise<MeetingView | null> =>
  (await p.s.next("meeting", ms, (m) => where(m.m))).m;

const stubOf = (code: string) => env.Office.get(env.Office.idFromName(code));

describe("meetings", () => {
  it("starts with the starter as host, invites only people in the office, and allows one at a time", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    a.s.send({ t: "meeting-start", title: "  Weekly   sync ", invited: [b.id, "nobody00", a.id] });
    const m = await view(b, (v) => v !== null);
    expect(m).toMatchObject({ title: "Weekly sync", hostId: a.id, invited: [a.id, b.id], present: [] });
    expect(m!.id).toMatch(/^[0-9a-f]{16}$/);

    // A second start is refused: the sender gets the running one back.
    b.s.send({ t: "meeting-start", title: "Another", invited: [] });
    expect((await view(b))?.title).toBe("Weekly sync");

    // Someone joining later learns it.
    const c = await join(code, "Cy");
    expect((await view(c))?.id).toBe(m!.id);
  });

  it("seats people as they walk into the hall, spread round the table, never the agent's seat, and frees a seat on leaving", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    a.s.send({ t: "meeting-start", title: "Seats", invited: [b.id] });
    await view(a, (v) => v !== null);
    intoHall(b);
    let m = await view(a, (v) => (v?.present.length ?? 0) === 1);
    expect(m!.present[0]).toMatchObject({ id: b.id, seat: 1 });
    intoHall(a, 1);
    m = await view(a, (v) => (v?.present.length ?? 0) === 2);
    expect(m!.present.map((p) => [p.id, p.seat])).toEqual([
      [b.id, 1],
      [a.id, 5],
    ]);
    // Standing in the foyer is not in the meeting.
    toFoyer(b);
    m = await view(a, (v) => (v?.present.length ?? 0) === 1);
    expect(m!.present[0]).toMatchObject({ id: a.id, seat: 5 });
  });

  it("does not count someone in the hall who was not invited", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    a.s.send({ t: "meeting-start", title: "Private", invited: [] });
    await view(b, (v) => v !== null);
    intoHall(b);
    intoHall(a, 1);
    const m = await view(b, (v) => (v?.present.length ?? 0) > 0);
    expect(m!.present.map((p) => p.id)).toEqual([a.id]);
  });

  it("passes an ask to join to the host, at most once per 10 s, and lets the person in", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    a.s.send({ t: "meeting-start", title: "Ask", invited: [] });
    await view(b, (v) => v !== null);
    // Not from another floor.
    b.s.send({ t: "meeting-ask-join" });
    expect((await view(b))?.invited).toEqual([a.id]);
    toFoyer(b);
    await sleep(50);
    b.s.send({ t: "meeting-ask-join" });
    expect(await a.s.next("meeting-asked")).toEqual({ t: "meeting-asked", id: b.id, name: "Bo" });
    b.s.send({ t: "meeting-ask-join" });
    expect(await a.s.collect("meeting-asked", 300)).toEqual([]);
    a.s.send({ t: "meeting-let-in", id: b.id });
    expect((await view(b, (v) => (v?.invited.length ?? 0) === 2))?.invited).toEqual([a.id, b.id]);
  });

  it("refuses host-only actions from anyone else", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    const c = await join(code, "Cy");
    a.s.send({ t: "meeting-start", title: "Rules", invited: [b.id] });
    const started = await view(a, (v) => v !== null);
    await view(b, (v) => v !== null);
    for (const msg of [{ t: "meeting-end" }, { t: "meeting-invite", ids: [c.id] }, { t: "meeting-let-in", id: c.id }, { t: "meeting-host", id: b.id }]) {
      b.s.send(msg);
      expect(await view(b)).toEqual(started);
    }
    // Nothing reached the others.
    expect(await a.s.collect("meeting", 200)).toEqual([]);
  });

  it("lets the host invite more, hand over to someone present, and end it for everyone", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    const c = await join(code, "Cy");
    a.s.send({ t: "meeting-start", title: "Hand-off", invited: [] });
    await view(c, (v) => v !== null);
    a.s.send({ t: "meeting-invite", ids: [b.id, c.id] });
    expect((await view(c, (v) => (v?.invited.length ?? 0) === 3))?.invited).toEqual([a.id, b.id, c.id]);
    // Only to someone present.
    a.s.send({ t: "meeting-host", id: b.id });
    expect((await view(a))?.hostId).toBe(a.id);
    intoHall(b);
    await view(a, (v) => (v?.present.length ?? 0) === 1);
    a.s.send({ t: "meeting-host", id: b.id });
    expect((await view(c, (v) => v?.hostId === b.id))?.hostId).toBe(b.id);
    b.s.send({ t: "meeting-end" });
    expect(await view(c, (v) => v === null)).toBeNull();
    const stored = await runInDurableObject(stubOf(code), (_o, state) => state.storage.get("meeting"));
    expect(stored).toBeUndefined();
  });

  it("hands the host role on when the host leaves the office, and ends when nobody is left to take it", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    const c = await join(code, "Cy");
    a.s.send({ t: "meeting-start", title: "Leaving", invited: [b.id, c.id] });
    await view(a, (v) => v !== null);
    intoHall(c);
    await view(a, (v) => (v?.present.length ?? 0) === 1);
    intoHall(b, 1);
    await view(a, (v) => (v?.present.length ?? 0) === 2);
    a.s.ws.close(1000, "bye");
    // Cy came in first.
    expect((await view(b, (v) => v?.hostId === c.id))?.hostId).toBe(c.id);
    c.s.ws.close(1000, "bye");
    expect((await view(b, (v) => v?.hostId === b.id))?.hostId).toBe(b.id);
    const d = await join(code, "Di");
    b.s.ws.close(1000, "bye");
    expect(await view(d, (v) => v === null)).toBeNull();
  });

  it("ends 60 s after the hall empties, on the ghost alarm, and keeps it through a restart", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    a.s.send({ t: "meeting-start", title: "Grace", invited: [] });
    await view(a, (v) => v !== null);
    intoHall(a);
    await view(a, (v) => (v?.present.length ?? 0) === 1);
    toFoyer(a);
    await view(a, (v) => v?.present.length === 0);
    const stub = stubOf(code);
    const stored = await runInDurableObject(stub, (_o, state) => state.storage.get<{ view: MeetingView; emptySince: number | null }>("meeting"));
    expect(stored?.view.title).toBe("Grace");
    expect(typeof stored?.emptySince).toBe("number");

    // Inside the grace period the alarm leaves it.
    await runDurableObjectAlarm(stub);
    expect(await a.s.collect("meeting", 200)).toEqual([]);

    // A restart (a fresh object reads storage) keeps the meeting.
    await runInDurableObject(stub, async (room) => {
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void>; view: MeetingView | null } | null };
      await r.meetingKeeper!.load(Date.now());
      expect(r.meetingKeeper!.view?.title).toBe("Grace");
    });

    // Past 60 s: the next alarm ends it and clears its state.
    await runInDurableObject(stub, async (room, state) => {
      const st = (await state.storage.get<{ view: MeetingView; emptySince: number }>("meeting"))!;
      await state.storage.put("meeting", { ...st, emptySince: Date.now() - 61_000 });
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void> } | null };
      await r.meetingKeeper!.load(Date.now() - 1);
    });
    await runDurableObjectAlarm(stub);
    expect(await view(a, (v) => v === null)).toBeNull();
    expect(await runInDurableObject(stub, (_o, state) => state.storage.get("meeting"))).toBeUndefined();
  });
});
