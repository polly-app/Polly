// meeting-notes on the page: the caption segmenter (an energy gate over 16 kHz PCM), the fake
// hearer seam, the notes read back for display and the downloaded file, caption lines kept per
// meeting, the screen menu's "Show the agent this screen", and the still's size rule.
import { describe, expect, it, vi } from "vitest";
import type { MeetingView } from "../../../shared/net";

// The record's reader lives beside the backend calls; the tablet's source is not needed here.
vi.mock("../../hub/hubStore", () => ({ hubStore: { get: () => ({ status: { source: "fake" } }), request: async () => null, subscribe: () => () => undefined } }));
import { createSegmenter, pcmBase64, RATE, SEGMENTS } from "../captionSegments";
import { inlineRuns, noteSections, notesFile, notesFileName, stillSize } from "../notesData";
import { addCaption, liveLines, NOTES_START } from "../notesStore";
import { readPast, readRecord } from "../meetingBackend";
import { screenMenu } from "../screenRules";

/** `ms` of a tone at `level` (0..1 RMS-ish), or of silence. */
function pcm(ms: number, level = 0): Int16Array {
  const n = Math.round((RATE * ms) / 1000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((i / RATE) * 2 * Math.PI * 220) * level * Math.SQRT2 * 32767);
  return out;
}

describe("caption segmenter", () => {
  it("cuts speech out from silence, with a little audio from before it", () => {
    const seg = createSegmenter();
    let t = 0;
    const feed = (chunk: Int16Array) => {
      t += (chunk.length / RATE) * 1000;
      return seg(chunk, t);
    };
    expect(feed(pcm(500))).toEqual([]);
    expect(feed(pcm(1200, 0.1))).toEqual([]);
    const out = feed(pcm(1000));
    expect(out).toHaveLength(1);
    // Pre-roll (200 ms) + speech (1200 ms) + the quiet that ended it (700 ms).
    expect(out[0].ms).toBeGreaterThan(1900);
    expect(out[0].ms).toBeLessThan(2200);
    expect(out[0].startMs).toBeCloseTo(300, -2);
  });

  it("drops a click too short to be speech and cuts a long run at 15 s", () => {
    const seg = createSegmenter();
    expect(seg(pcm(100, 0.2), 100)).toEqual([]);
    expect(seg(pcm(1000), 1100)).toEqual([]);
    const long = seg(pcm(16_000, 0.1), 17_100);
    expect(long).toHaveLength(1);
    expect(long[0].ms).toBeCloseTo(SEGMENTS.maxMs, -2);
  });

  it("keeps its place across odd-sized chunks", () => {
    const seg = createSegmenter();
    const speech = pcm(900, 0.1);
    const got = [];
    let t = 0;
    for (let i = 0; i < speech.length; i += 777) {
      const c = speech.subarray(i, i + 777);
      t += (c.length / RATE) * 1000;
      got.push(...seg(c, t));
    }
    got.push(...seg(pcm(800), t + 800));
    expect(got).toHaveLength(1);
  });

  it("sends PCM as base64 bytes", () => {
    expect(pcmBase64(Int16Array.from([1, -1]))).toBe(btoa(String.fromCharCode(1, 0, 255, 255)));
  });
});

const NOTES = `## Summary
We met about the **launch**.

It went well.

## Decisions
- Launch on the 12th
- None

## Action items
- [ ] Theo: Send the budget (Friday)
- [x] **Maya**: Book the review (due: next Tuesday)
- [ ] Check the pricing page
`;

describe("notes for display", () => {
  it("reads the sections the way the backend does", () => {
    const s = noteSections(NOTES);
    expect(s.summary).toEqual(["We met about the **launch**.", "It went well."]);
    expect(s.decisions).toEqual(["Launch on the 12th"]);
    expect(s.actions).toEqual([
      { n: 1, owner: "Theo", text: "Send the budget", due: "Friday", done: false },
      { n: 2, owner: "Maya", text: "Book the review", due: "next Tuesday", done: true },
      { n: 3, owner: "", text: "Check the pricing page", due: "", done: false },
    ]);
    expect(inlineRuns("We met about the **launch** and `v2`.")).toEqual([
      { kind: "text", text: "We met about the " },
      { kind: "bold", text: "launch" },
      { kind: "text", text: " and " },
      { kind: "code", text: "v2" },
      { kind: "text", text: "." },
    ]);
  });

  it("builds the download with a title, the meeting's line and who came", () => {
    const file = notesFile("Q4 review", NOTES, { at: Date.UTC(2026, 10, 24, 10), by: "Ava", people: ["Maya", "Theo"] });
    expect(file.startsWith("# Meeting notes: Q4 review\n\n")).toBe(true);
    expect(file).toContain("Written by Ava");
    expect(file).toContain("Who came: Maya, Theo");
    expect(file).toContain("- [ ] Theo: Send the budget (Friday)");
    expect(notesFileName('Q4: "launch" / review', new Date(2026, 10, 24).getTime())).toBe("Meeting notes - Q4 launch review - 2026-11-24.md");
  });

  it("keeps caption lines per meeting and shows the last few", () => {
    let s = addCaption(NOTES_START, "m1", { speaker: "a", name: "Maya", text: "one", at: 1000 });
    s = addCaption(s, "m1", { speaker: "b", name: "Theo", text: "two", at: 5000 });
    s = addCaption(s, "m1", { speaker: "a", name: "Maya", text: "three", at: 9000 });
    expect(liveLines(s.captions, 10_000).map((c) => c.text)).toEqual(["two", "three"]);
    expect(liveLines(s.captions, 30_000)).toEqual([]);
    expect(addCaption(s, "m2", { speaker: "a", name: "Maya", text: "new", at: 1 }).captions).toHaveLength(1);
  });

  it("reads the record's notes parts and the past list", () => {
    const rec = readRecord({
      id: "0123456789abcdef",
      captions: { ready: false, why: "Captions need a Gemini key in Settings, Voice." },
      canSee: true,
      came: [{ id: "p1", name: "Maya" }],
      notes: { markdown: NOTES, spaceId: "meeting-x", actions: [{ n: 1, owner: "Theo", text: "Send", due: "Friday", taskAgentId: "agent-1", taskAgentName: "Otto", taskAt: 5 }] },
    })!;
    expect(rec.captions).toEqual({ ready: false, why: "Captions need a Gemini key in Settings, Voice." });
    expect(rec.canSee).toBe(true);
    expect(rec.notes?.actions[0]).toMatchObject({ taskAgentName: "Otto", done: false });
    expect(readRecord({ id: "x" })?.notes).toBeNull();
    const past = readPast([{ id: "a", title: "", startedAt: 1, endedAt: 2, people: ["Maya", 3] }, { id: "b", endedAt: null }]);
    expect(past).toHaveLength(1);
    expect(past[0]).toMatchObject({ title: "Untitled meeting", people: ["Maya"], actions: 0 });
  });
});

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Sync",
  hostId: "host",
  invited: ["host", "theo"],
  present: [
    { id: "host", seat: 1, since: 1 },
    { id: "theo", seat: 5, since: 2 },
  ],
  startedAt: 0,
  screens: [{ kind: "share", holder: "theo" }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }],
  twoShares: false,
  agent: { name: "Ava", look: "Business_Female_02", words: "", voice: false },
  askPolicy: "everyone",
  agenda: [],
  transcript: true,
  liveCaptions: false,
  noCaptions: [],
  endingAt: null,
  ...over,
});

describe("show the agent this screen", () => {
  const name = (id: string) => (id === "theo" ? "Theo" : "Maya");
  it("is the host's, on a share, with an agent in", () => {
    const row = screenMenu(view(), "host", 1, name).find((i) => i.id === "show");
    expect(row).toEqual({ id: "show", label: "Show the agent this screen", note: "One still of it goes to Ava", enabled: true });
    expect(screenMenu(view(), "theo", 1, name).some((i) => i.id === "show")).toBe(false);
    expect(screenMenu(view(), "host", 2, name).some((i) => i.id === "show")).toBe(false);
    expect(screenMenu(view({ agent: null }), "host", 1, name).some((i) => i.id === "show")).toBe(false);
    const blind = screenMenu(view(), "host", 1, name, true, false).find((i) => i.id === "show");
    expect(blind).toMatchObject({ enabled: false, note: "Ava can't see images with this harness" });
  });

  it("draws the still no wider than asked, keeping its shape", () => {
    expect(stillSize(2560, 1600, 1920)).toEqual({ w: 1920, h: 1200 });
    expect(stillSize(1280, 720, 1920)).toEqual({ w: 1280, h: 720 });
    expect(stillSize(0, 720, 1920)).toEqual({ w: 0, h: 0 });
  });
});
