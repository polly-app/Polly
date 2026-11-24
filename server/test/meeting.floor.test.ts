// The agent floor in the office room (spec meeting-agent-voice): one person at a time may talk to
// the agent out loud. Granted to someone present when the agent can talk and "Who can ask" allows
// it; refused as busy with who holds it; let go on release, when the holder leaves the hall or the
// office, when the agent leaves, and after 60 s on the ghost alarm. The host's page writes the
// spoken exchange into the chat.
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { type AgentFloor, HQ_FRAME, type MeetingServerMessage, type MeetingView, PROTOCOL_VERSION, type PeerState, type ServerMessage, type Space } from "@polly/net";
import { open, ORIGIN, type Sock } from "./sock";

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

const world = (x: number, z: number): [number, number, number] => {
  const c = Math.cos(HQ_FRAME.ry);
  const s = Math.sin(HQ_FRAME.ry);
  return [HQ_FRAME.x + c * x + s * z, 120, HQ_FRAME.z - s * x + c * z];
};
function moveTo(p: Person, x: number, z: number) {
  p.seq += 1;
  const s: PeerState = { p: world(x, z), yaw: 0, anim: "idle", spd: 0, air: 0, sp: MEETING_FLOOR, seq: p.seq };
  p.s.send({ t: "state", s });
}
const intoHall = (p: Person, x = 0) => moveTo(p, x, 6);
const toFoyer = (p: Person) => moveTo(p, 0, -4);

const view = async (p: Person, where: (m: MeetingView | null) => boolean = () => true, ms = 3000): Promise<MeetingView | null> =>
  (await p.s.next("meeting", ms, (m) => where(m.m))).m;
const floorOf = async (p: Person, where: (holder: string | null) => boolean = () => true) => (await p.s.next("agent-floor", 3000, (m) => where(m.holder))).holder;
const stubOf = (code: string) => env.Office.get(env.Office.idFromName(code));

/** Ada hosts, Bo and Cy are in the hall; Ada's agent Ava is in and can talk (unless `voice` is false). */
async function meeting(voice = true) {
  const code = await makeOffice();
  const a = await join(code, "Ada");
  const b = await join(code, "Bo");
  const c = await join(code, "Cy");
  a.s.send({ t: "meeting-start", title: "Voice", invited: [b.id, c.id] });
  await view(a, (v) => v !== null);
  intoHall(a, -1);
  intoHall(b, 0);
  intoHall(c, 1);
  await view(a, (v) => v?.present.length === 3);
  a.s.send({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice } });
  await view(b, (v) => v?.agent?.name === "Ava");
  return { code, a, b, c };
}

describe("agent floor", () => {
  it("gives the floor to one person at a time and tells everyone who holds it", async () => {
    const { a, b, c } = await meeting();
    expect((await view(c, (v) => v?.agent !== null))?.agent?.voice).toBe(true);
    b.s.send({ t: "agent-floor-claim" });
    expect(await floorOf(a)).toBe(b.id);
    expect(await floorOf(c)).toBe(b.id);

    // Cy is refused while Bo holds it, and is told who does; nobody else hears of it.
    c.s.send({ t: "agent-floor-claim" });
    expect(await floorOf(c)).toBe(b.id);
    expect(await a.s.collect("agent-floor", 250)).toEqual([]);

    // Only the holder lets go.
    c.s.send({ t: "agent-floor-release" });
    expect(await a.s.collect("agent-floor", 250)).toEqual([]);
    b.s.send({ t: "agent-floor-release" });
    expect(await floorOf(a)).toBeNull();
    c.s.send({ t: "agent-floor-claim" });
    expect(await floorOf(b, (h) => h === c.id)).toBe(c.id);
  });

  it("refuses with a note when the agent cannot talk, under Only me, and to someone not present", async () => {
    const { code, a, b } = await meeting(false);
    b.s.send({ t: "agent-floor-claim" });
    expect((await b.s.next("meeting-note")).text).toBe("Agent voice needs a Gemini key in the host's Settings.");
    a.s.send({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice: true } });
    await view(b, (v) => v?.agent?.voice === true);
    a.s.send({ t: "meeting-settings", askPolicy: "host" });
    await view(b, (v) => v?.askPolicy === "host");
    b.s.send({ t: "agent-floor-claim" });
    expect((await b.s.next("meeting-note")).text).toBe("Only Ada can ask Ava in this meeting.");
    const d = await join(code, "Di");
    d.s.send({ t: "agent-floor-claim" });
    expect((await d.s.next("meeting-note")).text).toMatch(/Take a seat/);
    // The host may still talk.
    a.s.send({ t: "agent-floor-claim" });
    expect(await floorOf(b)).toBe(a.id);
  });

  it("lets go when the holder leaves the hall or the office, or the agent leaves", async () => {
    const { code, a, b, c } = await meeting();
    b.s.send({ t: "agent-floor-claim" });
    await floorOf(a, (h) => h === b.id);
    toFoyer(b);
    expect(await floorOf(a)).toBeNull();

    c.s.send({ t: "agent-floor-claim" });
    await floorOf(a, (h) => h === c.id);
    c.s.ws.close();
    expect(await floorOf(a)).toBeNull();

    intoHall(b, 0);
    await view(a, (v) => v?.present.some((p) => p.id === b.id) ?? false);
    b.s.send({ t: "agent-floor-claim" });
    await floorOf(a, (h) => h === b.id);
    // A joiner learns who holds it.
    const d = await join(code, "Di");
    expect(await floorOf(d)).toBe(b.id);
    a.s.send({ t: "meeting-agent", agent: null });
    expect(await floorOf(b, (h) => h === null)).toBeNull();
  });

  it("lets go after 60 s on the ghost alarm, and keeps the floor through a restart", async () => {
    const { code, a, b } = await meeting();
    b.s.send({ t: "agent-floor-claim" });
    await floorOf(a, (h) => h === b.id);
    const stub = stubOf(code);
    // Inside the cap the alarm leaves it; a fresh object reads it from storage.
    await runDurableObjectAlarm(stub);
    expect(await a.s.collect("agent-floor", 200)).toEqual([]);
    await runInDurableObject(stub, async (room, state) => {
      const st = (await state.storage.get<{ floor: AgentFloor | null }>("meeting"))!;
      expect(st.floor?.holder).toBe(b.id);
      await state.storage.put("meeting", { ...st, floor: { holder: b.id, since: Date.now() - 61_000 } });
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void>; floor: AgentFloor | null } | null };
      await r.meetingKeeper!.load(Date.now() - 2000);
      expect(r.meetingKeeper!.floor?.holder).toBe(b.id);
    });
    await runDurableObjectAlarm(stub);
    expect(await floorOf(a)).toBeNull();
  });

  it("writes the spoken exchange into the chat in each person's name", async () => {
    const { code, a, b, c } = await meeting();
    a.s.send({ t: "agent-heard", from: b.id, text: "What did we decide on pricing?" });
    const asked = (await c.s.next("meeting-chat-line")).line;
    expect(asked).toMatchObject({ from: b.id, name: "Bo", kind: "ask", voice: true, text: "What did we decide on pricing?" });
    a.s.send({ t: "agent-say", text: "Annual plans at 20 percent off.", askId: asked.id, voice: true });
    const said = (await c.s.next("meeting-chat-line")).line;
    expect(said).toMatchObject({ from: "agent", name: "Ava", kind: "agent", voice: true, askId: asked.id });

    // Only the host writes them, and only for someone present.
    b.s.send({ t: "agent-heard", from: c.id, text: "Fake" });
    const d = await join(code, "Di");
    a.s.send({ t: "agent-heard", from: d.id, text: "Not here" });
    expect(await c.s.collect("meeting-chat-line", 300)).toEqual([]);
  });
});
