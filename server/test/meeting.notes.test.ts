// Captions and notes in the office room (spec meeting-notes): captions pass through to the host
// (and everyone with live captions on) and are never stored; "Stop my captions"; pacing per
// speaker; the transcript runs only with the agent in; the end waits for the notes, which go to the
// people present at the end; the wait runs out after 60 s; "showed the agent screen" in the chat.
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { HQ_FRAME, type MeetingServerMessage, type MeetingView, PROTOCOL_VERSION, type PeerState, type ServerMessage, type Space } from "@polly/net";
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

/** The meeting with Ava in and the transcript on. */
async function transcribed() {
  const m = await meeting();
  m.a.s.send({ t: "meeting-settings", transcript: true });
  await view(m.b, (v) => v?.transcript === true);
  return m;
}

describe("captions", () => {
  it("pass a caption to the host only, and keep none of it", async () => {
    const { code, a, b, c } = await transcribed();
    a.s.send({ t: "caption", speaker: b.id, text: "We ship on Friday.", at: Date.now() - 1500 });
    const line = await a.s.next("caption-line");
    expect(line).toMatchObject({ speaker: b.id, name: "Bo", text: "We ship on Friday." });
    expect(Date.now() - line.at).toBeGreaterThanOrEqual(1500);
    expect(await b.s.collect("caption-line", 250)).toEqual([]);
    expect(await c.s.collect("caption-line", 250)).toEqual([]);
    await runInDurableObject(stubOf(code), async (_room, state) => {
      const all = JSON.stringify([...(await state.storage.list()).entries()]);
      expect(all).not.toContain("We ship on Friday.");
    });
  });

  it("shows captions to everyone present with live captions on", async () => {
    const { a, b, c } = await transcribed();
    a.s.send({ t: "meeting-settings", liveCaptions: true });
    await view(c, (v) => v?.liveCaptions === true);
    a.s.send({ t: "caption", speaker: c.id, text: "Agreed.", at: Date.now() });
    expect((await b.s.next("caption-line")).text).toBe("Agreed.");
    expect((await c.s.next("caption-line")).text).toBe("Agreed.");
    expect((await a.s.next("caption-line")).text).toBe("Agreed.");
  });

  it("drops captions from guests, for someone who stopped theirs, and past two a second", async () => {
    const { a, b, c } = await transcribed();
    b.s.send({ t: "caption", speaker: c.id, text: "Not from a guest.", at: Date.now() });
    expect(await a.s.collect("caption-line", 250)).toEqual([]);

    c.s.send({ t: "caption-stop", on: true });
    expect((await view(a, (v) => (v?.noCaptions.length ?? 0) > 0))?.noCaptions).toEqual([c.id]);
    a.s.send({ t: "caption", speaker: c.id, text: "Stopped.", at: Date.now() });
    expect(await a.s.collect("caption-line", 250)).toEqual([]);
    c.s.send({ t: "caption-stop", on: false });
    await view(a, (v) => v?.noCaptions.length === 0);

    for (const text of ["one", "two", "three"]) a.s.send({ t: "caption", speaker: b.id, text, at: Date.now() });
    const got = await a.s.collect("caption-line", 300);
    expect(got.map((l) => l.text)).toEqual(["one"]);
  });

  it("turns the transcript off with the agent out, and refuses it with no agent", async () => {
    const { a, b } = await transcribed();
    a.s.send({ t: "meeting-agent", agent: null });
    expect((await view(b, (v) => v?.agent === null))?.transcript).toBe(false);
    a.s.send({ t: "meeting-settings", transcript: true });
    expect((await view(a))?.transcript).toBe(false);
    a.s.send({ t: "caption", speaker: b.id, text: "No agent.", at: Date.now() });
    expect(await a.s.collect("caption-line", 250)).toEqual([]);
  });
});

describe("notes", () => {
  it("waits for the notes and sends them to the people present at the end", async () => {
    const { a, b, c } = await transcribed();
    a.s.send({ t: "meeting-end" });
    const ending = await view(b, (v) => v?.endingAt !== null);
    expect(ending?.endingAt).toBeGreaterThan(0);
    // Cy leaves the hall while the notes are written: still sent the notes.
    toFoyer(c);
    await view(a, (v) => v?.present.length === 2);
    b.s.send({ t: "agent-ask", text: "@Ava one more?" });
    expect((await b.s.next("meeting-note")).text).toBe("The meeting is ending.");
    a.s.send({ t: "meeting-notes", title: "Voice", notes: "## Summary\nWe agreed.\n\n## Action items\n- [ ] Bo: ship (Friday)" });
    for (const p of [a, b, c]) {
      const n = await p.s.next("meeting-notes");
      expect(n).toMatchObject({ title: "Voice", by: "Ava" });
      expect(n.notes).toContain("- [ ] Bo: ship (Friday)");
    }
    expect(await view(b, (v) => v === null)).toBeNull();
  });

  it("ends at once with no agent, with now, and when the wait runs out", async () => {
    const { code, a, b } = await transcribed();
    a.s.send({ t: "meeting-end" });
    await view(b, (v) => v?.endingAt !== null);
    const stub = stubOf(code);
    await runInDurableObject(stub, async (room, state) => {
      const st = (await state.storage.get<{ view: MeetingView }>("meeting"))!;
      await state.storage.put("meeting", { ...st, view: { ...st.view, endingAt: Date.now() - 61_000 } });
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void> } | null };
      await r.meetingKeeper!.load(Date.now() - 2000);
    });
    await runDurableObjectAlarm(stub);
    expect(await view(b, (v) => v === null)).toBeNull();

    const m2 = await meeting();
    m2.a.s.send({ t: "meeting-end" });
    await view(m2.b, (v) => v?.endingAt !== null);
    m2.a.s.send({ t: "meeting-end", now: true });
    expect(await view(m2.b, (v) => v === null)).toBeNull();
    expect(await m2.b.s.collect("meeting-notes", 200)).toEqual([]);

    const m3 = await meeting();
    m3.a.s.send({ t: "meeting-agent", agent: null });
    await view(m3.b, (v) => v?.agent === null);
    m3.a.s.send({ t: "meeting-end" });
    expect(await view(m3.b, (v) => v === null)).toBeNull();
  });

  it("writes who showed the agent a screen into the chat", async () => {
    const { a, b } = await meeting();
    a.s.send({ t: "agent-shown", screen: 2 });
    expect((await b.s.next("meeting-chat-line")).line).toMatchObject({ from: a.id, kind: "note", text: "Ada showed the agent screen 2" });
    await a.s.next("meeting-chat-line");
    b.s.send({ t: "agent-shown", screen: 1 });
    expect(await a.s.collect("meeting-chat-line", 250)).toEqual([]);
  });
});
