// The meeting agent's messages (spec meeting-agent): guards and sizes, chat text, @asks, the board
// rules on the screens, and the view with the agent's face.
import { describe, expect, it } from "vitest";
import {
  askBody,
  asksAgent,
  BOARD_HTML_MAX,
  cleanText,
  emptySlots,
  HOST_FRAME_MAX,
  liveBoardIds,
  mayAsk,
  parseMeetingClientMessage,
  parseMeetingServerMessage,
  putBoard,
  putShare,
  endShare,
  takeBoard,
  utf8Bytes,
} from "../index";

const raw = (m: unknown) => JSON.stringify(m);
const board = (screen: number, boardId: string, html = "<h1>Plan</h1>") => ({ t: "board-put", screen, boardId, title: "Plan", html, picture: { title: "Plan", summary: "", highlights: [], kind: "timeline" } });

describe("meeting agent messages", () => {
  it("reads chat lines and asks, up to 1,000 characters", () => {
    expect(parseMeetingClientMessage(raw({ t: "meeting-chat", text: "  Hello\r\n\n\n\nthere  " }))).toEqual({ t: "meeting-chat", text: "Hello\n\nthere" });
    expect(parseMeetingClientMessage(raw({ t: "agent-ask", text: "@Ava hi" }))).toEqual({ t: "agent-ask", text: "@Ava hi" });
    expect(parseMeetingClientMessage(raw({ t: "meeting-chat", text: "   " }))).toBeNull();
    const long = parseMeetingClientMessage(raw({ t: "meeting-chat", text: "a".repeat(1200) }));
    expect(long && "text" in long && Array.from(long.text).length).toBe(1000);
    // A chat frame over 2 KB is not read at all.
    expect(parseMeetingClientMessage(raw({ t: "meeting-chat", text: "é".repeat(1000) + " ".repeat(1500) }))).toBeNull();
    // Bidi overrides and zero-width characters are taken out.
    expect(parseMeetingClientMessage(raw({ t: "meeting-chat", text: "a‮b​c" }))).toEqual({ t: "meeting-chat", text: "a b c" });
  });

  it("reads the host's agent, state, answers and settings", () => {
    expect(parseMeetingClientMessage(raw({ t: "meeting-agent", agent: { name: "  Ava ", look: "Business_Female_02", secret: "x" } }))).toEqual({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice: false } });
    expect(parseMeetingClientMessage(raw({ t: "meeting-agent", agent: null }))).toEqual({ t: "meeting-agent", agent: null });
    expect(parseMeetingClientMessage(raw({ t: "meeting-agent", agent: { name: "Ava", look: "../x" } }))).toBeNull();
    expect(parseMeetingClientMessage(raw({ t: "agent-state", words: "Putting up a timeline for everyone right now please" }))).toEqual({ t: "agent-state", words: "Putting up a timeline for everyone right" });
    expect(parseMeetingClientMessage(raw({ t: "agent-say", text: "x".repeat(5000), askId: "abc12" }))).toMatchObject({ askId: "abc12" });
    expect(parseMeetingClientMessage(raw({ t: "ask-status", askId: "abc12", status: "queued" }))).toEqual({ t: "ask-status", askId: "abc12", status: "queued" });
    expect(parseMeetingClientMessage(raw({ t: "ask-status", askId: "abc12", status: "done" }))).toBeNull();
    expect(parseMeetingClientMessage(raw({ t: "meeting-settings", askPolicy: "host" }))).toEqual({ t: "meeting-settings", askPolicy: "host" });
    expect(parseMeetingClientMessage(raw({ t: "meeting-settings", twoShares: true }))).toEqual({ t: "meeting-settings", twoShares: true });
    expect(parseMeetingClientMessage(raw({ t: "meeting-settings", askPolicy: "nobody" }))).toBeNull();
    expect(parseMeetingClientMessage(raw({ t: "meeting-brief", title: "Sync", agenda: ["One", "", "Two", 3] }))).toEqual({ t: "meeting-brief", title: "Sync", agenda: ["One", "Two"] });
    expect(parseMeetingClientMessage(raw({ t: "suggest-context", note: "The Q3 space" }))).toEqual({ t: "suggest-context", note: "The Q3 space" });
  });

  it("takes boards up to 200 KB in UTF-8, in frames up to the host's cap", () => {
    expect(parseMeetingClientMessage(raw(board(2, "b-1")))).toMatchObject({ t: "board-put", screen: 2, boardId: "b-1", picture: { kind: "timeline" } });
    expect(parseMeetingClientMessage(raw(board(5, "b-1")))).toBeNull();
    expect(parseMeetingClientMessage(raw(board(1, "../x")))).toBeNull();
    const big = "<p>" + "é".repeat(BOARD_HTML_MAX / 2) + "</p>"; // over 200 KB in UTF-8
    expect(utf8Bytes(big)).toBeGreaterThan(BOARD_HTML_MAX);
    expect(parseMeetingClientMessage(raw(board(1, "b-2", big)))).toBeNull();
    expect(parseMeetingClientMessage(raw(board(1, "b-3", "x".repeat(HOST_FRAME_MAX))))).toBeNull();
    expect(utf8Bytes("a€😀")).toBe(1 + 3 + 4);
  });

  it("reads the server's chat, asks, boards and the view with the agent", () => {
    const line = { id: "abc12", from: "p1", name: "Bo", text: "Hi", at: 1, kind: "say" };
    expect(parseMeetingServerMessage(raw({ t: "meeting-chat-line", line }))).toEqual({ t: "meeting-chat-line", line });
    expect(parseMeetingServerMessage(raw({ t: "meeting-chat-line", line: { ...line, kind: "shout" } }))).toBeNull();
    expect(parseMeetingServerMessage(raw({ t: "meeting-chat-log", lines: [line, { bad: true }] }))).toEqual({ t: "meeting-chat-log", lines: [line] });
    expect(parseMeetingServerMessage(raw({ t: "agent-asked", askId: "abc12", from: "p1", name: "Bo", text: "timeline" }))).toMatchObject({ t: "agent-asked", text: "timeline" });
    expect(parseMeetingServerMessage(raw({ ...board(3, "b-9"), t: "board" }))).toMatchObject({ t: "board", screen: 3 });
    const view = parseMeetingServerMessage(raw({ t: "meeting", m: { id: "0123456789abcdef", title: "Sync", hostId: "h", invited: ["h"], present: [], startedAt: 1, agent: { name: "Ava", look: "Business_Female_02", words: "Thinking" }, askPolicy: "host", agenda: ["One"] } }));
    expect(view).toMatchObject({ m: { agent: { name: "Ava", words: "Thinking" }, askPolicy: "host", agenda: ["One"] } });
    const old = parseMeetingServerMessage(raw({ t: "meeting", m: { id: "0123456789abcdef", title: "Sync", hostId: "h", invited: ["h"], present: [], startedAt: 1 } }));
    expect(old).toMatchObject({ m: { agent: null, askPolicy: "everyone", agenda: [] } });
  });
});

describe("asks", () => {
  it("are lines that start with @ and the agent's name", () => {
    expect(asksAgent("@Ava put a timeline up", "Ava")).toBe(true);
    expect(asksAgent("  @ava, what's next?", "Ava")).toBe(true);
    expect(asksAgent("@Ava", "Ava")).toBe(true);
    expect(asksAgent("@Avalon hi", "Ava")).toBe(false);
    expect(asksAgent("Hey @Ava", "Ava")).toBe(false);
    expect(asksAgent("@Ava Chen hi", "Ava Chen")).toBe(true);
    expect(askBody("@Ava, put the timeline on screen 2", "Ava")).toBe("put the timeline on screen 2");
  });

  it("follow Who can ask", () => {
    expect(mayAsk("everyone", "h", "g")).toBe(true);
    expect(mayAsk("host", "h", "g")).toBe(false);
    expect(mayAsk("host", "h", "h")).toBe(true);
  });

  it("keep line breaks but not runs of blank lines", () => {
    expect(cleanText("One\n\n\n\nTwo  three", 100)).toBe("One\n\nTwo three");
    expect(cleanText("x".repeat(10), 5)).toBe("xxxx…");
  });
});

describe("boards on screens", () => {
  const b = (id: string) => ({ kind: "board" as const, boardId: id, title: id });

  it("go up on a screen, replacing the board there", () => {
    let s = putBoard(emptySlots(), 2, b("one"));
    expect(s.screens[1]).toEqual(b("one"));
    s = putBoard(s, 2, b("two"));
    expect(s.screens[1]).toEqual(b("two"));
    expect([...liveBoardIds(s)]).toEqual(["two"]);
  });

  it("wait under a share and come back when it ends", () => {
    let s = putShare(emptySlots(), 1, "p1");
    s = putBoard(s, 1, b("under"));
    expect(s.screens[0]).toEqual({ kind: "share", holder: "p1" });
    expect(s.under[0]).toEqual(b("under"));
    expect(liveBoardIds(s).has("under")).toBe(true);
    s = endShare(s, 1);
    expect(s.screens[0]).toEqual(b("under"));
  });

  it("come down: the one showing, else the one waiting", () => {
    let s = putBoard(emptySlots(), 3, b("x"));
    s = takeBoard(s, 3);
    expect(s.screens[2]).toEqual({ kind: "empty" });
    let t = putBoard(putShare(emptySlots(), 4, "p1"), 4, b("y"));
    t = takeBoard(t, 4);
    expect(t.under[3]).toBeNull();
    expect(t.screens[3]).toEqual({ kind: "share", holder: "p1" });
    expect(takeBoard(emptySlots(), 1)).toEqual(emptySlots());
  });
});
