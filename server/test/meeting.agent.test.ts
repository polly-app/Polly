// The meeting agent in the office room (spec meeting-agent): the host brings the agent's face in,
// chat goes to everyone present and to joiners, asks reach the host alone under "Who can ask",
// only the host sends the agent's state, answers and boards, the host's bigger frames, a board
// waiting under a share, the agent leaving with its host, rates, and boards gone after the end.
import { env, runInDurableObject, SELF } from "./harness";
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

const world = (x: number, z: number): [number, number, number] => {
  const c = Math.cos(HQ_FRAME.ry);
  const s = Math.sin(HQ_FRAME.ry);
  return [HQ_FRAME.x + c * x + s * z, 120, HQ_FRAME.z - s * x + c * z];
};
function intoHall(p: Person, x = 0) {
  p.seq += 1;
  const s: PeerState = { p: world(x, 6), yaw: 0, anim: "idle", spd: 0, air: 0, sp: MEETING_FLOOR, seq: p.seq };
  p.s.send({ t: "state", s });
}

const view = async (p: Person, where: (m: MeetingView | null) => boolean = () => true, ms = 3000): Promise<MeetingView | null> =>
  (await p.s.next("meeting", ms, (m) => where(m.m))).m;

const stubOf = (code: string) => env.Office.get(env.Office.idFromName(code));

/** Ada hosts, Bo and Cy are invited and in the hall; Ada's agent Ava is in. */
async function meetingWithAgent() {
  const code = await makeOffice();
  const a = await join(code, "Ada");
  const b = await join(code, "Bo");
  const c = await join(code, "Cy");
  a.s.send({ t: "meeting-start", title: "Agent", invited: [b.id, c.id] });
  await view(a, (v) => v !== null);
  intoHall(a, -1);
  intoHall(b, 0);
  intoHall(c, 1);
  await view(a, (v) => v?.present.length === 3);
  a.s.send({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02" } });
  await view(b, (v) => v?.agent?.name === "Ava");
  return { code, a, b, c };
}

const board = (screen: number, boardId: string, bytes = 400) => ({
  t: "board-put",
  screen,
  boardId,
  title: `Board ${boardId}`,
  html: `<div class="board" data-board="timeline"><h1>Plan</h1><p>${"x".repeat(bytes)}</p></div>`,
  picture: { title: "Plan", summary: "Where we are", highlights: [{ label: "Open", value: "3" }], kind: "timeline" },
});

describe("meeting agent", () => {
  it("shows the agent's face to everyone, and only the host brings it or sends its state", async () => {
    const { a, b, c } = await meetingWithAgent();
    const m = await view(c, (v) => v?.agent !== null);
    expect(m?.agent).toEqual({ name: "Ava", look: "Business_Female_02", words: "", voice: false });
    expect(m?.askPolicy).toBe("everyone");

    // State words go out on their own, and joiners read them from the view.
    a.s.send({ t: "agent-state", words: "Thinking" });
    expect((await b.s.next("agent-state")).words).toBe("Thinking");
    await c.s.next("agent-state");

    // A guest cannot bring, remove or speak for the agent.
    b.s.send({ t: "meeting-agent", agent: null });
    b.s.send({ t: "agent-state", words: "Hacked" });
    b.s.send({ t: "agent-say", text: "Not me", askId: "" });
    const states = await c.s.collect("agent-state", 400);
    expect(states).toEqual([]);
    expect((await c.s.collect("meeting-chat-line", 200)).length).toBe(0);
    a.s.send({ t: "agent-state", words: "Ready" });
    await c.s.next("agent-state", 3000, (m) => m.words === "Ready");
  });

  it("sends chat lines to everyone present and the log to joiners", async () => {
    const { code, a, b, c } = await meetingWithAgent();
    b.s.send({ t: "meeting-chat", text: "  Morning,   all  " });
    const line = (await c.s.next("meeting-chat-line")).line;
    expect(line).toMatchObject({ from: b.id, name: "Bo", text: "Morning, all", kind: "say" });
    await a.s.next("meeting-chat-line");

    // Someone in the office but not in the meeting cannot chat.
    const d = await join(code, "Di");
    d.s.send({ t: "meeting-chat", text: "Let me in" });
    expect((await d.s.next("meeting-note")).text).toMatch(/Join the meeting/);
    // ...and a person who joins the office gets the log.
    const e = await join(code, "Ed");
    const log = await e.s.next("meeting-chat-log");
    expect(log.lines.map((l) => l.text)).toEqual(["Morning, all"]);
  });

  it("forwards asks to the host only, and keeps them to the host under Only me", async () => {
    const { a, b, c } = await meetingWithAgent();
    b.s.send({ t: "agent-ask", text: "@Ava put the timeline on screen 2" });
    const asked = await a.s.next("agent-asked");
    expect(asked).toMatchObject({ from: b.id, name: "Bo", text: "put the timeline on screen 2" });
    const line = (await c.s.next("meeting-chat-line")).line;
    expect(line).toMatchObject({ kind: "ask", askId: asked.askId, text: "@Ava put the timeline on screen 2" });
    expect((await c.s.collect("agent-asked", 300)).length).toBe(0);

    // The host answers through the room: a line from the agent, and the ask's status.
    a.s.send({ t: "ask-status", askId: asked.askId, status: "working" });
    expect((await c.s.next("ask-status")).status).toBe("working");
    a.s.send({ t: "agent-say", text: "Done: the timeline is on screen 2.", askId: asked.askId });
    const answer = (await b.s.next("meeting-chat-line", 3000, (m) => m.line.kind === "agent")).line;
    expect(answer).toMatchObject({ from: "agent", name: "Ava", askId: asked.askId });

    // Only me: a guest's ask is turned away with a note; the host's still goes through.
    a.s.send({ t: "meeting-settings", askPolicy: "host" });
    await view(c, (v) => v?.askPolicy === "host");
    c.s.send({ t: "agent-ask", text: "@ava what is next?" });
    expect((await c.s.next("meeting-note")).text).toBe("Only Ada can ask Ava in this meeting.");
    expect((await a.s.collect("agent-asked", 300)).length).toBe(0);
    a.s.send({ t: "agent-ask", text: "@Ava what is next?" });
    expect((await a.s.next("agent-asked")).from).toBe(a.id);
  });

  it("paces asks and chat lines per person", async () => {
    const { a, b } = await meetingWithAgent();
    // An ask that does not name the agent is refused.
    a.s.send({ t: "agent-ask", text: "@Bob hello" });
    expect((await a.s.next("meeting-note")).text).toBe("Start an ask with @Ava.");
    b.s.send({ t: "agent-ask", text: "@Ava one" });
    await a.s.next("agent-asked");
    b.s.send({ t: "agent-ask", text: "@Ava two" });
    expect((await b.s.next("meeting-note")).text).toMatch(/every few seconds/);
    b.s.send({ t: "meeting-chat", text: "x" });
    b.s.send({ t: "meeting-chat", text: "y" });
    const lines = await a.s.collect("meeting-chat-line", 500);
    expect(lines.map((l) => l.line.text)).toEqual(["x"]);
  });

  it("takes the host's boards up to 200 KB, keeps them for joiners, and refuses guests'", async () => {
    const { code, a, b } = await meetingWithAgent();
    a.s.send(board(2, "b-one", 150 * 1024));
    const got = await b.s.next("board");
    expect(got).toMatchObject({ screen: 2, boardId: "b-one", picture: { kind: "timeline", highlights: [{ label: "Open", value: "3" }] } });
    const m = await view(b, (v) => v?.screens[1].kind === "board");
    expect(m?.screens[1]).toEqual({ kind: "board", boardId: "b-one", title: "Board b-one" });

    // Over 200 KB: not a board (the host's frame cap is 256 KB, so it is read and refused).
    a.s.send(board(3, "b-big", 210 * 1024));
    expect((await b.s.collect("board", 400)).length).toBe(0);
    // A guest's board is a big frame from a guest: dropped before it is read.
    b.s.send(board(3, "b-guest", 4 * 1024));
    expect((await a.s.collect("board", 400)).length).toBe(0);

    // A joiner gets the board with the view.
    const d = await join(code, "Di");
    expect((await d.s.next("board")).boardId).toBe("b-one");

    // The agent takes it down.
    a.s.send({ t: "board-clear", screen: 2 });
    await view(b, (v) => v?.screens[1].kind === "empty");
  });

  it("puts a board under a share and shows it when the share ends", async () => {
    const { a, b } = await meetingWithAgent();
    b.s.send({ t: "screen-claim", screen: 1 });
    await view(a, (v) => v?.screens[0].kind === "share");
    a.s.inbox.splice(0);
    a.s.send(board(1, "b-under"));
    await a.s.next("board");
    // The share stays; the board waits under it.
    expect((await view(a))?.screens[0]).toEqual({ kind: "share", holder: b.id });
    b.s.send({ t: "screen-release", screen: 1 });
    const m = await view(a, (v) => v?.screens[0].kind === "board");
    expect(m?.screens[0]).toMatchObject({ boardId: "b-under" });
  });

  it("lets the agent leave with its host, and drops boards when the meeting ends", async () => {
    const { code, a, b } = await meetingWithAgent();
    a.s.send(board(4, "b-gone"));
    await b.s.next("board");
    a.s.send({ t: "meeting-host", id: b.id });
    const m = await view(b, (v) => v?.hostId === b.id);
    expect(m?.agent).toBeNull();
    const stored = await runInDurableObject(stubOf(code), async (_obj, state) => [...(await state.storage.list({ prefix: "board:" })).keys()]);
    expect(stored).toEqual(["board:b-gone"]);

    b.s.send({ t: "meeting-end" });
    await view(a, (v) => v === null);
    await sleep(100);
    const after = await runInDurableObject(stubOf(code), async (_obj, state) => [...(await state.storage.list({ prefix: "board:" })).keys()]);
    expect(after).toEqual([]);
  });

  it("sends a guest's context note to the host alone", async () => {
    const { a, b, c } = await meetingWithAgent();
    b.s.send({ t: "suggest-context", note: "The Q3 numbers space would help" });
    expect(await a.s.next("context-suggested")).toMatchObject({ from: b.id, name: "Bo", note: "The Q3 numbers space would help" });
    expect((await b.s.next("meeting-note")).text).toBe("Sent to the host.");
    expect((await c.s.collect("context-suggested", 300)).length).toBe(0);
  });
});
