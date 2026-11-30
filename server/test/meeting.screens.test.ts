// The meeting's screens (spec meeting-screens): a share lock per screen, one share at a time (two
// with the host's setting), refusals that say who is sharing, the default screen, a board pushed
// aside and put back, release on stop, leaving the hall, leaving the office and the end, the host's
// clear, move and settings, and the boardroom's lock left as it was.
import { env, runInDurableObject, SELF } from "./harness";
import { describe, expect, it } from "vitest";
import { HQ_FRAME, type MeetingServerMessage, type MeetingView, PROTOCOL_VERSION, type PeerState, type ServerMessage, type Space } from "@polly/net";
import { open, ORIGIN, type Sock } from "./sock";

const MEETING_FLOOR: Space = { k: "building", id: "hq", level: 28 };
const BOARDROOM_FLOOR: Space = { k: "building", id: "hq", level: 27 };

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

function moveTo(p: Person, x: number, z: number, sp: Space = MEETING_FLOOR) {
  p.seq += 1;
  const s: PeerState = { p: world(x, z), yaw: 0, anim: "idle", spd: 0, air: 0, sp, seq: p.seq };
  p.s.send({ t: "state", s });
}
const intoHall = (p: Person, x = 0) => moveTo(p, x, 6);
const toFoyer = (p: Person) => moveTo(p, 0, -4);

const view = async (p: Person, where: (m: MeetingView | null) => boolean = () => true, ms = 3000): Promise<MeetingView | null> =>
  (await p.s.next("meeting", ms, (m) => where(m.m))).m;

/** Sends and returns the next view the sender gets (older ones in the inbox are dropped first). */
async function ask(p: Person, msg: unknown): Promise<MeetingView | null> {
  p.s.inbox.splice(0);
  p.s.send(msg);
  return view(p);
}

const stubOf = (code: string) => env.Office.get(env.Office.idFromName(code));
const kinds = (v: MeetingView | null) => v?.screens.map((c) => (c.kind === "share" ? `share:${c.holder}` : c.kind === "board" ? `board:${c.boardId}` : "empty"));

/** An office with a meeting hosted by Ada, Bo and Cy invited, all three in the hall. */
async function meeting() {
  const code = await makeOffice();
  const a = await join(code, "Ada");
  const b = await join(code, "Bo");
  const c = await join(code, "Cy");
  a.s.send({ t: "meeting-start", title: "Screens", invited: [b.id, c.id] });
  await view(a, (v) => v !== null);
  intoHall(a, -1);
  intoHall(b, 0);
  intoHall(c, 1);
  await view(a, (v) => v?.present.length === 3);
  return { code, a, b, c };
}

describe("meeting screens", () => {
  it("starts with four empty screens and one share at a time", async () => {
    const { a, b } = await meeting();
    a.s.send({ t: "screen-claim", screen: 2 });
    let m = await view(b, (v) => v?.screens[1].kind === "share");
    expect(kinds(m)).toEqual(["empty", `share:${a.id}`, "empty", "empty"]);
    expect(m!.twoShares).toBe(false);

    // A second share, on another screen: refused, the view comes back unchanged and names Ada.
    m = await ask(b, { t: "screen-claim", screen: 3 });
    expect(kinds(m)).toEqual(["empty", `share:${a.id}`, "empty", "empty"]);
    // On the same screen: refused too.
    expect(kinds(await ask(b, { t: "screen-claim", screen: 2 }))).toEqual(["empty", `share:${a.id}`, "empty", "empty"]);
    // Ada cannot hold a second screen.
    expect(kinds(await ask(a, { t: "screen-claim", screen: 4 }))).toEqual(["empty", `share:${a.id}`, "empty", "empty"]);
  });

  it("allows two shares with the host's setting, and only the host may change it", async () => {
    const { a, b, c } = await meeting();
    expect((await ask(b, { t: "meeting-settings", twoShares: true }))?.twoShares).toBe(false);
    a.s.send({ t: "meeting-settings", twoShares: true });
    await view(b, (v) => v?.twoShares === true);
    a.s.send({ t: "screen-claim", screen: 1 });
    await view(c, (v) => v?.screens[0].kind === "share");
    b.s.send({ t: "screen-claim", screen: 3 });
    expect(kinds(await view(c, (v) => v?.screens[2].kind === "share"))).toEqual([`share:${a.id}`, "empty", `share:${b.id}`, "empty"]);
    // A third is past the limit.
    expect(kinds(await ask(c, { t: "screen-claim", screen: 4 }))).toEqual([`share:${a.id}`, "empty", `share:${b.id}`, "empty"]);
    // Turning it off leaves both running.
    a.s.send({ t: "meeting-settings", twoShares: false });
    expect(kinds(await view(c, (v) => v?.twoShares === false))).toEqual([`share:${a.id}`, "empty", `share:${b.id}`, "empty"]);
  });

  it("sends a claim with no screen from someone in the meeting to Screen 1, else the first free screen", async () => {
    const { a, b, c } = await meeting();
    a.s.send({ t: "meeting-settings", twoShares: true });
    await view(c, (v) => v?.twoShares === true);
    b.s.send({ t: "screen-claim" });
    await view(c, (v) => v?.screens[0].kind === "share");
    c.s.send({ t: "screen-claim" });
    expect(kinds(await view(c, (v) => v?.screens[1].kind === "share"))).toEqual([`share:${b.id}`, `share:${c.id}`, "empty", "empty"]);
    // No boardroom `screen` broadcast for either.
    expect(await a.s.collect("screen", 150)).toEqual([]);
  });

  it("refuses someone invited who is not in the hall, and anyone with no meeting", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    expect(await ask(a, { t: "screen-claim", screen: 1 })).toBeNull();
    a.s.send({ t: "meeting-start", title: "Away", invited: [b.id] });
    await view(a, (v) => v !== null);
    intoHall(a);
    await view(a, (v) => v?.present.length === 1);
    expect(kinds(await ask(b, { t: "screen-claim", screen: 1 }))).toEqual(["empty", "empty", "empty", "empty"]);
  });

  it("ends a share on release, and only the holder's release counts", async () => {
    const { a, b } = await meeting();
    a.s.send({ t: "screen-claim", screen: 1 });
    await view(b, (v) => v?.screens[0].kind === "share");
    b.s.send({ t: "screen-release", screen: 1 });
    expect(await b.s.collect("meeting", 150)).toEqual([]);
    a.s.send({ t: "screen-release", screen: 1 });
    expect(kinds(await view(b, (v) => v?.screens[0].kind === "empty"))).toEqual(["empty", "empty", "empty", "empty"]);
    // A release with no screen finds the share wherever it is.
    a.s.send({ t: "screen-claim", screen: 3 });
    await view(b, (v) => v?.screens[2].kind === "share");
    a.s.send({ t: "screen-release" });
    await view(b, (v) => v?.screens[2].kind === "empty");
  });

  it("ends a share when its holder leaves the hall, leaves the office, or the meeting ends", async () => {
    const { a, b, c } = await meeting();
    b.s.send({ t: "screen-claim", screen: 2 });
    await view(a, (v) => v?.screens[1].kind === "share");
    // Views from before the share are still in the inbox: only a newer one says it ended.
    a.s.inbox.splice(0);
    toFoyer(b);
    expect(kinds(await view(a, (v) => v?.screens[1].kind === "empty"))).toEqual(["empty", "empty", "empty", "empty"]);

    c.s.send({ t: "screen-claim", screen: 4 });
    await view(a, (v) => v?.screens[3].kind === "share");
    c.s.ws.close();
    await view(a, (v) => v?.screens[3].kind === "empty");

    a.s.send({ t: "screen-claim", screen: 1 });
    await view(b, (v) => v?.screens[0].kind === "share");
    a.s.send({ t: "meeting-end" });
    expect(await view(b, (v) => v === null)).toBeNull();
  });

  it("lets only the host clear and move, and a move swaps", async () => {
    const { a, b, c } = await meeting();
    b.s.send({ t: "screen-claim", screen: 1 });
    await view(c, (v) => v?.screens[0].kind === "share");
    expect(kinds(await ask(c, { t: "screen-move", from: 1, to: 3 }))).toEqual([`share:${b.id}`, "empty", "empty", "empty"]);
    expect(kinds(await ask(c, { t: "screen-clear", screen: 1 }))).toEqual([`share:${b.id}`, "empty", "empty", "empty"]);

    a.s.send({ t: "screen-move", from: 1, to: 3 });
    expect(kinds(await view(c, (v) => v?.screens[2].kind === "share"))).toEqual(["empty", "empty", `share:${b.id}`, "empty"]);
    // Bo's release still finds it on Screen 3.
    a.s.send({ t: "screen-clear", screen: 3 });
    expect(kinds(await view(b, (v) => v?.screens[2].kind === "empty"))).toEqual(["empty", "empty", "empty", "empty"]);
  });

  it("pushes a board aside under a share and puts it back when the share ends; clear then removes it", async () => {
    const { code, a, b } = await meeting();
    const stub = stubOf(code);
    // meeting-agent puts boards up; here one is written straight into the stored meeting.
    await runInDurableObject(stub, async (room, state) => {
      const st = (await state.storage.get<{ view: MeetingView; emptySince: number | null; under: unknown[] }>("meeting"))!;
      st.view.screens[1] = { kind: "board", boardId: "b-1", title: "Roadmap" };
      await state.storage.put("meeting", st);
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void> } | null };
      await r.meetingKeeper!.load(Date.now());
    });
    b.s.send({ t: "screen-claim", screen: 2 });
    expect(kinds(await view(a, (v) => v?.screens[1].kind === "share"))).toEqual(["empty", `share:${b.id}`, "empty", "empty"]);
    // Moving the share takes the board under it along.
    a.s.send({ t: "screen-move", from: 2, to: 4 });
    expect(kinds(await view(a, (v) => v?.screens[3].kind === "share"))).toEqual(["empty", "empty", "empty", `share:${b.id}`]);
    b.s.send({ t: "screen-release", screen: 4 });
    const m = await view(a, (v) => v?.screens[3].kind === "board");
    expect(m!.screens[3]).toEqual({ kind: "board", boardId: "b-1", title: "Roadmap" });
    a.s.send({ t: "screen-clear", screen: 4 });
    expect(kinds(await view(a, (v) => v?.screens[3].kind === "empty"))).toEqual(["empty", "empty", "empty", "empty"]);
  });

  it("keeps screens through a restart, and reads a meeting stored before screens as four empty ones", async () => {
    const { code, a, b } = await meeting();
    b.s.send({ t: "screen-claim", screen: 2 });
    await view(a, (v) => v?.screens[1].kind === "share");
    const stub = stubOf(code);
    await runInDurableObject(stub, async (room, state) => {
      const r = room as unknown as { meetingKeeper: { load(now: number): Promise<void>; view: MeetingView | null } | null };
      await r.meetingKeeper!.load(Date.now());
      expect(kinds(r.meetingKeeper!.view)).toEqual(["empty", `share:${b.id}`, "empty", "empty"]);
      const st = (await state.storage.get<{ view: Partial<MeetingView>; emptySince: number | null; under?: unknown }>("meeting"))!;
      delete st.view.screens;
      delete st.view.twoShares;
      delete st.under;
      await state.storage.put("meeting", st);
      await r.meetingKeeper!.load(Date.now());
      expect(r.meetingKeeper!.view).toMatchObject({ screens: [{ kind: "empty" }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }], twoShares: false });
    });
  });

  it("leaves the boardroom's lock as it was", async () => {
    const { code, a } = await meeting();
    const d = await join(code, "Di");
    moveTo(d, 0, 0, BOARDROOM_FLOOR);
    await d.s.next("batch", 3000, () => true).catch(() => null);
    d.s.send({ t: "screen-claim" });
    expect(await d.s.next("screen")).toEqual({ t: "screen", holder: d.id });
    // A meeting share does not touch it, and the boardroom holder's release goes to the boardroom.
    a.s.send({ t: "screen-claim", screen: 1 });
    await view(d, (v) => v?.screens[0].kind === "share");
    d.s.send({ t: "screen-release" });
    expect(await d.s.next("screen")).toEqual({ t: "screen", holder: null });
  });
});
