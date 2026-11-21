import { describe, expect, it } from "vitest";
import { fromSnapshot, notesOf, readDepartmentEvent, reduce } from "../departmentState";
import { analyse, loudnessWord } from "../editors/media";
import { editedClip, editLabel, elementAt, elementsAt, elementsUnder, fitted, isDraft, markers, marksBox, notesLine, notesNow, noteStateWord, orderNotes, pinAt, sceneAt, snapTime, spotAt, thin, tracksOf } from "../editors/notes";
import { frameSrcAllowed, readSnapshot } from "../editors/sandboxFrame";
import { mediaWall, screenAt } from "../interior/screenLayout";
import type { Item, Note, RenderReport } from "../types";
import { clock, groupOf, groupSummary, normalKind, timecode, waitingByGroup, worksOf } from "../work";

const note = (id: string, patch: Partial<Note> = {}): Note => ({ id, itemId: "i1", at: 1, x: 0.5, y: 0.5, element: null, still: "", text: id, state: "open", createdAt: 1, ...patch });

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id,
  jobId: "j1",
  departmentId: "d1",
  kind: "video",
  brief: id,
  group: id,
  version: 1,
  versionOf: null,
  file: `${id}.mp4`,
  state: "review",
  comment: "",
  reason: "",
  madeBy: "",
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});

const report: RenderReport = {
  width: 1920,
  height: 1080,
  duration: 6,
  fps: 30,
  scenes: [
    { from: 0, to: 3, title: "Title", elements: [
      { id: "card", label: "Card", box: [0.1, 0.1, 0.8, 0.8] },
      { id: "title", label: "Title", box: [0.2, 0.4, 0.4, 0.1] },
      { id: "gone", label: "Off screen", box: null },
    ] },
    { from: 3, to: 6, title: "End", elements: [] },
  ],
};

describe("notes on a picture", () => {
  it("finds the picture inside its letterboxed box and turns clicks into spots", () => {
    // A 16:9 video in a square box has bars above and below.
    expect(fitted({ width: 160, height: 160 }, { width: 16, height: 9 })).toEqual({ left: 0, top: 35, width: 160, height: 90 });
    expect(spotAt({ x: 80, y: 80 }, { width: 160, height: 160 }, { width: 16, height: 9 })).toEqual({ x: 0.5, y: 0.5 });
    expect(spotAt({ x: 80, y: 10 }, { width: 160, height: 160 }, { width: 16, height: 9 })).toBeNull();
    expect(pinAt({ x: 0.5, y: 0 }, { width: 160, height: 160 }, { width: 16, height: 9 })).toEqual({ x: 80, y: 35 });
  });

  it("orders, shows and marks notes by their moment", () => {
    const list = [note("late", { at: 4 }), note("poster", { at: null }), note("early", { at: 0.5, createdAt: 2 })];
    expect(orderNotes(list).map((n) => n.id)).toEqual(["poster", "early", "late"]);
    expect(notesNow(list, 4.3).map((n) => n.id)).toEqual(["late", "poster"]);
    expect(markers(list, 8).map((m) => [m.note.id, m.left])).toEqual([
      ["early", 0.0625],
      ["late", 0.5],
    ]);
    expect(markers(list, 0)).toEqual([]);
    expect(notesLine([])).toBe("No notes yet");
    expect(notesLine([note("a"), note("b", { state: "dealt" })])).toBe("2 notes, 1 open");
  });

  it("points a note at the smallest element under it in that scene", () => {
    expect(sceneAt(report, 4)?.title).toBe("End");
    expect(sceneAt(report, 99)?.title).toBe("End");
    expect(elementAt(report, 1, { x: 0.3, y: 0.45 })?.id).toBe("title");
    expect(elementAt(report, 1, { x: 0.15, y: 0.15 })?.id).toBe("card");
    expect(elementAt(report, 4, { x: 0.3, y: 0.45 })).toBeNull();
    expect(elementAt(null, 1, { x: 0.3, y: 0.45 })).toBeNull();
  });
});

describe("kinds of work", () => {
  it("groups kinds into the four editors and reads an old picture as a poster", () => {
    expect(normalKind("image")).toBe("poster");
    expect(groupOf("image")).toBe("posters");
    expect(groupOf("clip")).toBe("video");
    expect(groupOf("audio")).toBe("audio");
    expect(groupOf("game")).toBe("games");
    expect(clock(75)).toBe("1:15");
    expect(clock(3.25, true)).toBe("0:03.3");
    expect(timecode(61.5, 30)).toBe("00:01:01:15");
  });

  it("lists each piece with its versions, waiting work first, and sums up a group", () => {
    const data = fromSnapshot({
      kinds: [],
      departments: [{ id: "d1", kindId: "k", plotId: "p", name: "Studio", status: "ready", residentIds: [], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 1 }],
      jobs: [],
      items: [
        item("a", { state: "approved", updatedAt: 9 }),
        item("b1", { group: "b", state: "commented" }),
        item("b2", { group: "b", version: 2, versionOf: "b1", state: "review", updatedAt: 5 }),
        item("c", { state: "making", file: "" }),
        item("p", { kind: "poster" }),
      ],
      images: { ready: true, provider: "", model: "", message: "" },
      motion: false,
      progress: [{ itemId: "c", done: 0.5, stage: "render" }],
    });
    const works = worksOf(data, "d1", "video");
    expect(works.map((w) => [w.group, w.newest.id, w.versions.length])).toEqual([
      ["b", "b2", 2],
      ["c", "c", 1],
      ["a", "a", 1],
    ]);
    const s = groupSummary(data, "d1", "video");
    expect(s.waiting.map((i) => i.id)).toEqual(["b2"]);
    expect(s.making.map((m) => [m.item.id, m.progress?.done])).toEqual([["c", 0.5]]);
    expect(s.newest?.id).toBe("a");
    expect(waitingByGroup(data, "d1")).toEqual({ video: 1, posters: 1, audio: 0, games: 0 });
  });
});

describe("review tools and the timeline", () => {
  const timed: RenderReport = {
    width: 1000,
    height: 500,
    duration: 8,
    fps: 30,
    scenes: [
      {
        id: "intro",
        from: 0,
        to: 4,
        title: "Intro",
        elements: [
          { id: "card", label: "Card", from: 0, to: 4, tag: "div", track: 1, box: [0, 0, 0.5, 0.5] },
          // Sampled boxes (pixels) win over the one box, nearest moment first.
          { id: "title", label: "Title", from: 1, to: 4, tag: "h1", track: 2, box: [0.9, 0.9, 0.05, 0.05], boxes: [{ at: 1, box: [100, 50, 200, 100] }, { at: 3, box: [500, 250, 200, 100] }] },
        ],
      },
      { id: "end", from: 4, to: 8, title: "End", elements: [{ id: "logo", label: "Logo", from: 4, to: 8, tag: "img", track: 1, box: [0.4, 0.4, 0.2, 0.2] }] },
    ],
    elements: [
      { id: "intro", label: "Intro", from: 0, to: 4, scene: true, track: 0 },
      { id: "card", label: "Card", from: 0, to: 4, tag: "div", track: 1 },
      { id: "title", label: "Title", from: 1, to: 4, tag: "h1", track: 2 },
      { id: "logo", label: "Logo", from: 4, to: 8, tag: "img", track: 1 },
      { id: "music", label: "Music", from: 0, to: 8, tag: "audio", track: null },
    ],
  };

  it("finds what is on the picture at a moment, smallest first, so Select can cycle outwards", () => {
    expect(elementsAt(timed, 0.5).map((e) => e.id)).toEqual(["card"]);
    expect(elementsAt(timed, 1.2).find((e) => e.id === "title")?.box).toEqual([0.1, 0.1, 0.2, 0.2]);
    expect(elementsAt(timed, 2.9).find((e) => e.id === "title")?.box).toEqual([0.5, 0.5, 0.2, 0.2]);
    expect(elementsUnder(timed, 1.2, { x: 0.15, y: 0.15 }).map((e) => e.id)).toEqual(["title", "card"]);
    expect(elementsUnder(timed, 5, { x: 0.5, y: 0.5 }).map((e) => e.id)).toEqual(["logo"]);
    expect(elementsAt(null, 1)).toEqual([]);
  });

  it("keeps drawings small and knows the box around them", () => {
    const line = thin([[0, 0], [0.001, 0.001], [0.01, 0], [0.0101, 0], [0.5, 0.5]]);
    expect(line).toEqual([[0, 0], [0.01, 0], [0.5, 0.5]]);
    const box = marksBox([[[0.2, 0.3], [0.4, 0.1]], [[0.5, 0.2]]])!;
    [0.2, 0.1, 0.3, 0.2].forEach((v, i) => expect(box[i]).toBeCloseTo(v));
    expect(marksBox([])).toBeNull();
  });

  it("lays the elements out as tracks and draws hand edits on their clips", () => {
    const tracks = tracksOf(timed);
    expect(tracks.map((t) => [t.track, t.clips.map((c) => c.id)])).toEqual([
      [1, ["card", "logo"]],
      [2, ["title"]],
      // No track index: the first track where it does not overlap anything.
      [3, ["music"]],
    ]);
    // An older report without `elements` is read from its scenes.
    expect(tracksOf({ ...timed, elements: undefined }).flatMap((t) => t.clips.map((c) => c.id)).sort()).toEqual(["card", "logo", "title"]);
    const title = tracks[1].clips[0];
    const edits = [
      note("m", { edit: { op: "move", element: "title", start: 2, end: 5 } }),
      note("s", { at: 3, edit: { op: "split", element: "title" } }),
      note("v", { edit: { op: "volume", element: "title", value: 0.5 } }),
      note("other", { edit: { op: "delete", element: "logo" } }),
    ];
    expect(editedClip(title, edits)).toEqual({ from: 2, to: 5, deleted: false, cuts: [3], badge: "50%" });
    expect(editedClip(tracks[0].clips[1], edits).deleted).toBe(true);
    expect(editLabel({ op: "move", element: "title", start: 2, end: 5 }, 2, "Title")).toBe("Move Title to 0:02.0 – 0:05.0");
    expect(editLabel({ op: "split", element: "title" }, 3.2, "Title")).toBe("Split Title at 0:03.2");
    expect(editLabel({ op: "speed", element: "phone", value: 1.5 }, 0)).toBe("Play phone at 1.5× speed");
    // Snapping: the nearest target within reach, else a tenth of a second.
    expect(snapTime(2.04, [0, 2, 4], 0.1)).toBe(2);
    expect(snapTime(2.34, [0, 2, 4], 0.1)).toBe(2.3);
  });

  it("keeps edits and stretches off the picture and says where a note stands", () => {
    const list = [note("spot", { at: 2 }), note("edit", { at: 2, edit: { op: "delete", element: "a" } }), note("stretch", { at: 2, to: 4 })];
    expect(notesNow(list, 2).map((n) => n.id)).toEqual(["spot"]);
    expect(noteStateWord(note("a", { versionId: "v2" }))).toBe("Sent");
    expect(noteStateWord(note("a", { state: "dealt", versionId: "v2" }))).toBe("Dealt with");
    expect(isDraft(note("a"))).toBe(true);
    expect(isDraft(note("a", { versionId: "v2" }))).toBe(false);
  });
});

describe("notes and renders in the page's data", () => {
  it("takes note and progress events, and drops progress when the render ends", () => {
    expect(readDepartmentEvent({ type: "note.added" })).toBeNull();
    expect(readDepartmentEvent({ type: "note.added", note: { id: "n" } })).not.toBeNull();
    expect(readDepartmentEvent({ type: "render.progress", progress: { itemId: "c" } })).toBeNull();
    let data = fromSnapshot({ kinds: [], departments: [], jobs: [], items: [item("c", { state: "making" })], images: { ready: true, provider: "", model: "", message: "" }, motion: false });
    data = reduce(data, { type: "note.added", note: note("n2", { itemId: "c", createdAt: 2 }) });
    data = reduce(data, { type: "note.added", note: note("n1", { itemId: "c" }) });
    data = reduce(data, { type: "note.updated", note: note("n1", { itemId: "c", state: "dealt" }) });
    expect(notesOf(data, "c").map((n) => [n.id, n.state])).toEqual([
      ["n1", "dealt"],
      ["n2", "open"],
    ]);
    expect(readDepartmentEvent({ type: "note.removed" })).toBeNull();
    const removed = readDepartmentEvent({ type: "note.removed", noteId: "n2", itemId: "c" });
    expect(removed).not.toBeNull();
    data = reduce(data, removed!);
    expect(notesOf(data, "c").map((n) => n.id)).toEqual(["n1"]);
    data = reduce(data, { type: "render.progress", progress: { itemId: "c", done: 0.3, stage: "render" } });
    expect(data.progress.c.done).toBe(0.3);
    data = reduce(data, { type: "item.state", item: item("c", { state: "review" }) });
    expect(data.progress.c).toBeUndefined();
    data = reduce(data, { type: "render.progress", progress: { itemId: "c", done: 0.9, stage: "file_checks" } });
    expect(readDepartmentEvent({ type: "render.done", itemId: "c" })).not.toBeNull();
    data = reduce(data, { type: "render.done", itemId: "c" });
    expect(data.progress.c).toBeUndefined();
    // Snapshots from an older backend have no engine, notes or progress.
    expect(fromSnapshot({ kinds: [], departments: [], jobs: [], items: [], images: { ready: false, provider: "", model: "", message: "" }, motion: false }).engine.ready).toBe(false);
  });
});

describe("the media wall", () => {
  it("fits four 16:9 screens in the one wall spot, Video and Posters on top", () => {
    const wall = mediaWall(4.8, 2.7);
    expect(wall.map((s) => s.group)).toEqual(["video", "posters", "audio", "games"]);
    for (const s of wall) {
      expect(s.w / s.h).toBeCloseTo(16 / 9, 5);
      expect(Math.abs(s.dx) + s.w / 2).toBeLessThanOrEqual(2.4 + 1e-9);
      expect(Math.abs(s.dy) + s.h / 2).toBeLessThanOrEqual(1.35 + 1e-9);
    }
    expect(wall[0].dx).toBeLessThan(0);
    expect(wall[0].dy).toBeGreaterThan(0);
    // The same on every floor: it depends on the spot's size only.
    expect(mediaWall(4.8, 2.7)).toEqual(wall);
    expect(screenAt(wall, -1, 0.5)).toBe("video");
    expect(screenAt(wall, 1, -0.5)).toBe("games");
    expect(screenAt(wall, 9, 0.1)).toBe("posters");
  });
});

describe("frames for agent-made pages", () => {
  it("opens only signed local addresses and the demo's pages", () => {
    expect(frameSrcAllowed("http://127.0.0.1:8765/signed/abc/index.html")).toBe(true);
    expect(frameSrcAllowed("data:text/html;charset=utf-8,x")).toBe(true);
    expect(frameSrcAllowed("http://127.0.0.1:8765/items/x/file")).toBe(false);
    expect(frameSrcAllowed("https://example.com/signed/abc")).toBe(false);
    expect(frameSrcAllowed("javascript:alert(1)")).toBe(false);
  });

  it("trusts a snapshot only from its own frame and only as a picture", () => {
    const win = {} as Window;
    const frame = { contentWindow: win } as HTMLIFrameElement;
    const msg = (source: unknown, data: unknown) => ({ source, data }) as MessageEvent;
    expect(readSnapshot(msg(win, { type: "polly.paused", image: "data:image/png;base64,AAAA" }), frame)).toEqual({ type: "polly.paused", image: "data:image/png;base64,AAAA" });
    expect(readSnapshot(msg({}, { type: "polly.paused", image: "data:image/png;base64,AAAA" }), frame)).toBeNull();
    expect(readSnapshot(msg(win, { type: "snapshot", image: "data:image/png;base64,AAAA" }), frame)).toBeNull();
    expect(readSnapshot(msg(win, { type: "polly.paused", image: "data:," }), frame)).toBeNull();
    expect(readSnapshot(msg(win, { type: "polly.paused", image: "javascript:alert(1)" }), frame)).toBeNull();
    expect(readSnapshot(msg(win, "snapshot"), frame)).toBeNull();
  });
});

describe("sound", () => {
  it("finds peaks and says how loud it is in plain words", () => {
    const tone = Float32Array.from({ length: 4000 }, (_, i) => 0.3 * Math.sin(i / 5));
    const { peaks, rmsDb } = analyse(tone, 10);
    expect(peaks).toHaveLength(10);
    expect(Math.max(...peaks)).toBeCloseTo(0.3, 1);
    expect(loudnessWord(rmsDb).word).toBe("Good");
    expect(loudnessWord(-40).word).toBe("Too quiet");
    expect(loudnessWord(-5).word).toBe("Too loud");
    expect(loudnessWord(Number.NEGATIVE_INFINITY).tone).toBe("warn");
  });
});
