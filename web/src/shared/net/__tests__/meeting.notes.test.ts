// Captions and notes on the wire (spec meeting-notes): guards, the room's caption rule, who stopped
// captions, who the host's page hears.
import { describe, expect, it } from "vitest";
import {
  CAPTION_LATE_MS,
  CAPTION_MAX,
  captionTargets,
  captionVerdict,
  NOTES_MAX,
  notesLeft,
  NOTES_WAIT_MS,
  parseMeetingClientMessage,
  parseMeetingServerMessage,
  setNoCaptions,
  shownLine,
} from "../index";

const send = (m: unknown) => parseMeetingClientMessage(JSON.stringify(m));
const recv = (m: unknown) => parseMeetingServerMessage(JSON.stringify(m));

describe("caption messages", () => {
  it("reads a caption, cut to 500 characters, and refuses bad ones", () => {
    expect(send({ t: "caption", speaker: "p1", text: "  We ship\non Friday ", at: 5 })).toEqual({ t: "caption", speaker: "p1", text: "We ship on Friday", at: 5 });
    const long = send({ t: "caption", speaker: "p1", text: "x".repeat(900), at: 5 });
    expect(long && "text" in long ? long.text.length : 0).toBe(CAPTION_MAX);
    expect(send({ t: "caption", speaker: "bad id!", text: "x", at: 5 })).toBeNull();
    expect(send({ t: "caption", speaker: "p1", text: "   ", at: 5 })).toBeNull();
    expect(send({ t: "caption", speaker: "p1", text: "x", at: "now" })).toBeNull();
    expect(send({ t: "caption-stop", on: true })).toEqual({ t: "caption-stop", on: true });
    expect(send({ t: "caption-stop" })).toBeNull();
  });

  it("reads caption lines from the room", () => {
    expect(recv({ t: "caption-line", speaker: "p1", name: "Theo", text: "Agreed.", at: 9 })).toEqual({ t: "caption-line", speaker: "p1", name: "Theo", text: "Agreed.", at: 9 });
    expect(recv({ t: "caption-line", speaker: "p1", name: "", text: "Agreed.", at: 9 })).toBeNull();
  });

  it("reads the new settings and the end without waiting", () => {
    expect(send({ t: "meeting-settings", transcript: true, liveCaptions: false })).toEqual({ t: "meeting-settings", transcript: true, liveCaptions: false });
    expect(send({ t: "meeting-settings" })).toBeNull();
    expect(send({ t: "meeting-end", now: true })).toEqual({ t: "meeting-end", now: true });
    expect(send({ t: "meeting-end", now: "yes" })).toEqual({ t: "meeting-end" });
  });
});

describe("notes messages", () => {
  it("keeps the notes' lines and caps them at 64 KB", () => {
    const notes = "## Summary\nWe agreed.\n\n\n\n## Action items\n- [ ] Theo: budget (Friday)";
    expect(send({ t: "meeting-notes", title: "Launch", notes })).toEqual({ t: "meeting-notes", title: "Launch", notes: "## Summary\nWe agreed.\n\n## Action items\n- [ ] Theo: budget (Friday)" });
    const big = send({ t: "meeting-notes", title: "Launch", notes: "a".repeat(NOTES_MAX + 10) });
    expect(big && "notes" in big ? Array.from(big.notes).length : 0).toBe(NOTES_MAX);
    expect(send({ t: "meeting-notes", title: "", notes })).toBeNull();
    expect(recv({ t: "meeting-notes", title: "Launch", notes, by: "Ava" })).toMatchObject({ t: "meeting-notes", by: "Ava" });
  });

  it("reads a still's chat line and screen", () => {
    expect(send({ t: "agent-shown", screen: 3 })).toEqual({ t: "agent-shown", screen: 3 });
    expect(send({ t: "agent-shown", screen: 5 })).toBeNull();
    expect(shownLine("Maya", 2)).toBe("Maya showed the agent screen 2");
    expect(recv({ t: "meeting-chat-line", line: { id: "abc", from: "p1", name: "Maya", text: "Maya showed the agent screen 2", at: 1, kind: "note" } })).toMatchObject({ line: { kind: "note" } });
  });

  it("counts down the wait for notes", () => {
    expect(notesLeft(null, 100)).toBe(0);
    expect(notesLeft(1000, 1000)).toBe(NOTES_WAIT_MS);
    expect(notesLeft(1000, 1000 + NOTES_WAIT_MS + 5)).toBe(0);
  });
});

describe("caption rules", () => {
  const view = { hostId: "h", present: [{ id: "h" }, { id: "p1" }, { id: "p2" }], agent: {}, transcript: true, noCaptions: ["p2"] };

  it("passes the host's caption about someone present who did not stop", () => {
    expect(captionVerdict(view, "h", "p1", 900, 1000)).toEqual({ ok: true, at: 900 });
    expect(captionVerdict(view, "h", "p1", 2000, 1000)).toEqual({ ok: true, at: 1000 });
    expect(captionVerdict(view, "h", "p1", 1000 - CAPTION_LATE_MS - 1, 1000)).toEqual({ ok: true, at: 1000 });
    expect(captionVerdict(view, "p1", "p1", 900, 1000)).toEqual({ ok: false, why: "not-host" });
    expect(captionVerdict(view, "h", "p2", 900, 1000)).toEqual({ ok: false, why: "stopped" });
    expect(captionVerdict(view, "h", "x", 900, 1000)).toEqual({ ok: false, why: "absent" });
    expect(captionVerdict({ ...view, agent: null }, "h", "p1", 900, 1000)).toEqual({ ok: false, why: "no-agent" });
    expect(captionVerdict({ ...view, transcript: false }, "h", "p1", 900, 1000)).toEqual({ ok: false, why: "off" });
  });

  it("keeps who stopped captions, once each", () => {
    expect(setNoCaptions([], "a", true)).toEqual(["a"]);
    expect(setNoCaptions(["a"], "a", true)).toEqual(["a"]);
    expect(setNoCaptions(["a", "b"], "a", false)).toEqual(["b"]);
  });

  it("hears present people who did not stop, but not the floor's holder", () => {
    expect(captionTargets(view, null)).toEqual(["h", "p1"]);
    expect(captionTargets(view, "p1")).toEqual(["h"]);
    expect(captionTargets({ ...view, transcript: false }, null)).toEqual([]);
  });
});
