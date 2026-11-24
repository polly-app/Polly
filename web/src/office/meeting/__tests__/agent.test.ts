// The meeting agent on the page (spec meeting-agent): the bridge forwards both ways (a fake office
// socket and a fake backend `/ws`), the chat store, the agent's rules, a board's picture, and the
// board templates' classes in the kit.
// The examples the agent reads live with the backend; the kit's styles here.
import boardsPy from "../../../../../backend/src/polly_backend/meetings/boards.py?raw";
import boardsCss from "../../spaces/kit/boards.css?raw";
import kitCss from "../../spaces/kit/spaceKit.css?raw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingView } from "../../../shared/net";

// --- Fakes: the office socket (session.ts) and the tablet's source (hubStore.ts) ---------------
const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const sent: Record<string, unknown>[] = [];
  const requests: { method: string; path: string; body?: unknown }[] = [];
  const events = new Set<(e: { type: string }) => void>();
  const presenceState = { selfId: "host", status: "live", people: [{ id: "bo", name: "Bo", avatar: "a" }] };
  const answers: Record<string, unknown> = {};
  return { listeners, sent, requests, events, presenceState, answers, extra: new Set<(raw: unknown) => void>() };
});

vi.mock("../../multiplayer/session", () => ({
  presence: { get: () => fake.presenceState, subscribe: (l: () => void) => (fake.listeners.add(l), () => fake.listeners.delete(l)) },
  peers: new Map(),
  savedName: () => "Ada",
  extraHandlers: fake.extra,
  sendExtra: (msg: Record<string, unknown>) => (fake.sent.push(msg), true),
}));
vi.mock("../../hub/hubStore", () => ({
  hubStore: {
    get: () => ({ status: { source: "backend", online: true }, data: { agents: [] } }),
    subscribe: () => () => undefined,
    onEvent: (l: (e: { type: string }) => void) => (fake.events.add(l), () => fake.events.delete(l)),
    request: async (method: string, path: string, body?: unknown) => {
      fake.requests.push({ method, path, body });
      const key = `${method} ${path.replace(/\/meetings\/[^/]+/, "/meetings/:id")}`;
      return fake.answers[key] ?? { id: "0123456789abcdef", title: "Sync", attachments: [] };
    },
  },
}));

import { AskLine, boardPayload, roomFor, screenWords, startAgentBridge } from "../agentBridge";
import { agentTagWords, canAsk, chatHint, lineKind, mentionFor, turnToward, TURN_MAX } from "../agentRules";
import { addBoard, addLine, agentRoom, askWords, forMeeting, AGENT_ROOM_START } from "../agentStore";
import { boardCard } from "../boardRules";
import { readRecord } from "../meetingBackend";
import { meetingStore } from "../meetingStore";

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Sync",
  hostId: "host",
  invited: ["host", "bo"],
  present: [
    { id: "host", seat: 1, since: 1 },
    { id: "bo", seat: 5, since: 2 },
  ],
  startedAt: 1,
  screens: [{ kind: "empty" }, { kind: "share", holder: "bo" }, { kind: "board", boardId: "b1", title: "Road to launch" }, { kind: "empty" }],
  twoShares: false,
  agent: { name: "Ava", look: "Business_Female_02", words: "", voice: false },
  askPolicy: "everyone",
  agenda: [],
  transcript: false,
  liveCaptions: false,
  noCaptions: [],
  endingAt: null,
  ...over,
});

const room = (raw: unknown) => fake.extra.forEach((h) => h(JSON.stringify(raw)));
const flush = () => new Promise((r) => setTimeout(r, 0));
const wsEvent = (e: Record<string, unknown>) => fake.events.forEach((l) => l(e as { type: string }));

describe("the bridge (host's page)", () => {
  beforeEach(() => {
    fake.sent.length = 0;
    fake.requests.length = 0;
  });

  it("opens the record, tells the agent who is here, and forwards asks and answers both ways", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    startAgentBridge();
    room({ t: "meeting", m: view() });
    await vi.advanceTimersByTimeAsync(10);
    expect(fake.requests.find((r) => r.method === "POST" && r.path === "/meetings")?.body).toEqual({ id: "0123456789abcdef", title: "Sync" });
    await vi.advanceTimersByTimeAsync(500);
    const put = fake.requests.find((r) => r.path.endsWith("/room"));
    expect(put?.body).toEqual({
      people: [
        { id: "host", name: "Ada" },
        { id: "bo", name: "Bo" },
      ],
      screens: ["Empty", "Bo's shared screen", "Board: Road to launch", "Empty"],
      hostId: "host",
    });
    vi.useRealTimers();

    // Room -> backend: an ask, queued behind another.
    fake.answers["POST /meetings/:id/asks"] = { askId: "ask-1", queued: false, position: 0 };
    room({ t: "agent-asked", askId: "r1", from: "bo", name: "Bo", text: "put the timeline up" });
    await flush();
    await flush();
    expect(fake.requests.find((r) => r.path.endsWith("/asks"))?.body).toEqual({ from: "bo", name: "Bo", text: "put the timeline up" });
    expect(fake.sent).toContainEqual({ t: "ask-status", askId: "r1", status: "working" });
    fake.answers["POST /meetings/:id/asks"] = { askId: "ask-2", queued: true, position: 1 };
    room({ t: "agent-asked", askId: "r2", from: "host", name: "Ada", text: "and the takeaways" });
    await flush();
    await flush();
    expect(fake.sent).toContainEqual({ t: "ask-status", askId: "r2", status: "queued" });

    // Backend -> room: state words, the answer (the next ask now works), a board, a clear.
    fake.sent.length = 0;
    wsEvent({ type: "meeting.agent.state", meetingId: "0123456789abcdef", words: "Putting up a timeline", busy: true });
    wsEvent({ type: "meeting.agent.answer", meetingId: "0123456789abcdef", askId: "ask-1", text: "The timeline is on screen 2." });
    wsEvent({ type: "meeting.board.put", meetingId: "0123456789abcdef", screen: 2, boardId: "b-7", title: "Road to launch", kind: "timeline", html: "<h1>x</h1>", picture: { title: "Road to launch", summary: "", highlights: [] } });
    wsEvent({ type: "meeting.board.clear", meetingId: "0123456789abcdef", screen: 4 });
    wsEvent({ type: "meeting.agent.state", meetingId: "someone-elses", words: "Nope", busy: false });
    expect(fake.sent).toEqual([
      { t: "agent-state", words: "Putting up a timeline" },
      { t: "agent-say", text: "The timeline is on screen 2.", askId: "r1" },
      { t: "ask-status", askId: "r1", status: "answered" },
      { t: "ask-status", askId: "r2", status: "working" },
      { t: "board-put", screen: 2, boardId: "b-7", title: "Road to launch", html: "<h1>x</h1>", picture: { title: "Road to launch", summary: "", highlights: [], kind: "timeline" } },
      { t: "board-clear", screen: 4 },
    ]);

    // People's chat lines go to the agent's context; asks and the agent's own lines do not.
    fake.requests.length = 0;
    room({ t: "meeting-chat-line", line: { id: "l1", from: "bo", name: "Bo", text: "Morning", at: 1, kind: "say" } });
    room({ t: "meeting-chat-line", line: { id: "l2", from: "bo", name: "Bo", text: "@Ava hi", at: 2, kind: "ask", askId: "l2" } });
    room({ t: "meeting-chat-line", line: { id: "l3", from: "agent", name: "Ava", text: "Hi", at: 3, kind: "agent" } });
    await flush();
    expect(fake.requests.filter((r) => r.path.endsWith("/chat")).map((r) => r.body)).toEqual([{ from: "bo", name: "Bo", text: "Morning" }]);

    // The host hands over: the agent leaves and the record ends.
    fake.requests.length = 0;
    room({ t: "meeting", m: view({ hostId: "bo", agent: null }) });
    await flush();
    expect(fake.requests.map((r) => `${r.method} ${r.path.replace(/\/meetings\/[^/]+/, "/meetings/:id")}`)).toEqual(expect.arrayContaining(["DELETE /meetings/:id/agent", "POST /meetings/:id/end"]));
    meetingStore.reset();
  });

  it("keeps asks in order and maps the backend's ids to the room's", () => {
    const line = new AskLine();
    line.add("r1");
    line.add("r2");
    line.add("r3");
    line.link("r1", "a1");
    line.link("r2", "a2");
    expect(line.answered("a2")).toEqual({ room: "r2", next: null });
    expect(line.answered("a1")).toEqual({ room: "r1", next: "r3" });
    expect(line.answered("nope")).toEqual({ room: null, next: null });
    expect(line.size).toBe(1);
  });

  it("says the room in words and refuses boards over 200 KB", () => {
    const v = view();
    expect(screenWords(v.screens[1], () => "Bo")).toBe("Bo's shared screen");
    expect(roomFor(v, (id) => id.toUpperCase()).people[1]).toEqual({ id: "bo", name: "BO" });
    const ok = boardPayload({ type: "meeting.board.put", meetingId: "m", screen: 3, boardId: "b", title: "t", kind: null, html: "x", picture: { title: "", summary: "", highlights: [] } });
    expect(ok).toEqual({ ok: true, screen: 3 });
    const big = boardPayload({ type: "meeting.board.put", meetingId: "m", screen: 3, boardId: "b", title: "t", kind: null, html: "x".repeat(201 * 1024), picture: { title: "", summary: "", highlights: [] } });
    expect(big).toEqual({ ok: false, why: "the board is 201 KB" });
    expect(boardPayload({ type: "meeting.board.put", meetingId: "m", screen: 9, boardId: "b", title: "t", kind: null, html: "x", picture: { title: "", summary: "", highlights: [] } }).ok).toBe(false);
  });
});

describe("the chat store", () => {
  it("counts unread lines while the chat is closed, never mine, and drops all on a new meeting", () => {
    const line = (id: string, from = "bo") => ({ id, from, name: "Bo", text: "x", at: 1, kind: "say" as const });
    let s = forMeeting(AGENT_ROOM_START, "m1");
    s = addLine(s, line("a"), false);
    s = addLine(s, line("a"), false);
    s = addLine(s, line("b", "me"), true);
    expect(s.chat.map((l) => l.id)).toEqual(["a", "b"]);
    expect(s.unread).toBe(1);
    s = addLine({ ...s, tab: "chat" }, line("c"), false);
    expect(s.unread).toBe(1);
    s = addBoard(s, { screen: 1, boardId: "b1", title: "t", html: "", picture: { title: "", summary: "", highlights: [], kind: null } });
    expect(forMeeting(s, "m1")).toBe(s);
    const next = forMeeting(s, "m2");
    expect(next.chat).toEqual([]);
    expect(next.boards.size).toBe(0);
    expect(next.tab).toBe("chat");
    expect(askWords("queued")).toBe("Queued");
    expect(askWords("answered")).toBeNull();
    agentRoom.reset();
  });
});

describe("the agent's rules", () => {
  it("says its state in words, never empty", () => {
    expect(agentTagWords("")).toEqual({ text: "Ready", busy: false });
    expect(agentTagWords("Putting up a timeline")).toEqual({ text: "Putting up a timeline", busy: true });
  });

  it("turns toward an asker, at most a third of a half turn", () => {
    const seat = { x: 0, z: 0, yaw: 0 };
    expect(turnToward(seat, { x: 0, z: 5 })).toBeCloseTo(0);
    expect(turnToward(seat, { x: 1, z: 1 })).toBeCloseTo(Math.PI / 4);
    expect(turnToward(seat, { x: 5, z: -1 })).toBeCloseTo(TURN_MAX);
    expect(turnToward(seat, { x: -5, z: -1 })).toBeCloseTo(-TURN_MAX);
  });

  it("reads a line as an ask only with the agent in, and hints who may ask", () => {
    const v = view();
    expect(lineKind("@Ava timeline please", v)).toBe("ask");
    expect(lineKind("@Ava timeline please", view({ agent: null }))).toBe("say");
    expect(canAsk(view({ askPolicy: "host" }), "bo")).toBe(false);
    expect(chatHint(view({ askPolicy: "host" }), "bo", "Ada")).toBe("Message everyone · only Ada can ask Ava");
    expect(chatHint(v, "bo", "Ada")).toBe("Message everyone, or @Ava to ask");
    expect(mentionFor("@a", "Ava")).toBe("@Ava ");
    expect(mentionFor("@", "Ava")).toBe("@Ava ");
    expect(mentionFor("@b", "Ava")).toBeNull();
    expect(mentionFor("@Ava hi", "Ava")).toBeNull();
  });

  it("draws a board's picture as the space card, said for a board", () => {
    const card = boardCard({ screen: 2, boardId: "b", title: "Plan", html: "", picture: { title: "Road to launch", summary: "Beta is done", highlights: [{ label: "Open", value: "3" }], kind: "timeline" } }, "Ava", 2);
    expect(card).toMatchObject({ title: "Road to launch", owner: "Ava, agent", word: "Timeline", letters: "A", updated: "Screen 2", summary: "Beta is done" });
    expect(card.foot).toMatch(/^Board/);
  });

  it("reads a record from the backend, with what an older one leaves out", () => {
    expect(readRecord({ id: "m", attachments: [{ id: "a", kind: "space", ref: "s", label: "Q3" }, { id: "b", kind: "vault", ref: "x" }] })).toMatchObject({ id: "m", agentId: null, askPolicy: "everyone", attachments: [{ id: "a", kind: "space", label: "Q3", detail: "" }] });
    expect(readRecord(null)).toBeNull();
  });
});

describe("the board templates", () => {
  it("are styled by the kit: every class the agent's examples use", () => {
    const examples = boardsPy;
    const css = boardsCss + kitCss;
    const used = new Set([...examples.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
    expect(used.size).toBeGreaterThan(20);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c.replace(/-/g, "\\-")}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
    for (const kind of ["dashboard", "timeline", "takeaways", "actions", "decisions", "compare", "agenda"]) expect(examples).toContain(`data-board="${kind}"`);
  });
});
