import { describe, expect, it } from "vitest";
import { brand } from "../../../shared/brand";
import kitJs from "../kit/spaceKit.js?raw";
import { readStateMessage, STATE_LIMIT } from "../frameMessages";
import { scriptJson, SPACE_POLICY, spaceDocument } from "../spaceDoc";
import { readScreens, readSpace, readSpaceMeta } from "../wire";

describe("a space's document", () => {
  it("blocks the network and allows only the page's own inline code", () => {
    expect(SPACE_POLICY).toContain("default-src 'none'");
    expect(SPACE_POLICY).toContain("script-src 'unsafe-inline'");
    expect(SPACE_POLICY).not.toMatch(/https?:|\*|connect-src(?! 'none')/);
    const doc = spaceDocument("<p>Hi</p>");
    // The policy comes first, before anything the page brings.
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<style"));
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<p>Hi</p>"));
  });

  it("carries the kit, the brand colours and the page as written, in that order", () => {
    const page = '<h1>Board</h1><script>Polly.state.set("a", 1)</script>';
    const doc = spaceDocument(page, {}, "screen");
    expect(doc).toContain(`--accent:${brand.purple}`);
    expect(doc).toContain('data-surface="screen"');
    expect(doc).toContain(".polly-chart");
    expect(doc).toContain("polly.space.state");
    const kit = doc.indexOf("window.Polly");
    expect(kit).toBeGreaterThan(0);
    expect(doc.indexOf(page)).toBeGreaterThan(kit);
    expect(spaceDocument("x")).toContain('data-surface="tablet"');
  });

  it("puts the saved state in as JSON that no value can break out of", () => {
    const state = { note: "</script><script>alert(1)</script>", line: "a\u2028b" };
    const json = scriptJson(state);
    expect(json).not.toContain("<");
    expect(JSON.parse(json)).toEqual(state);
    const doc = spaceDocument("<p>x</p>", state);
    expect(doc.match(/<\/script>/g)?.length).toBe(2);
    expect(kitJs).not.toMatch(/<\/script/i);
  });
});

describe("messages from a space's frame", () => {
  const frame = { contentWindow: { id: "frame" } };
  const ok = (state: unknown, source: unknown = frame.contentWindow) => readStateMessage({ source, data: { type: "polly.space.state", state } }, frame);

  it("are its saved state, from its own window only", () => {
    expect(ok({ ticked: { a: true } })).toEqual({ ticked: { a: true } });
    expect(ok({ a: 1 }, { id: "another" })).toBeNull();
    expect(readStateMessage({ source: frame.contentWindow, data: { type: "polly.space.state", state: {} } }, null)).toBeNull();
  });

  it("are refused in any other shape or when too large", () => {
    expect(ok([1, 2])).toBeNull();
    expect(ok("text")).toBeNull();
    expect(ok(null)).toBeNull();
    expect(readStateMessage({ source: frame.contentWindow, data: { type: "polly.other", state: {} } }, frame)).toBeNull();
    expect(readStateMessage({ source: frame.contentWindow, data: "polly.space.state" }, frame)).toBeNull();
    expect(ok({ big: "x".repeat(STATE_LIMIT) })).toBeNull();
  });
});

describe("what the backend sends", () => {
  it("is read with anything missing filled in", () => {
    const meta = readSpaceMeta({ id: "agent-1", kind: "group", title: 3, highlights: [{ label: "A", value: "1" }, { label: 2 }], history: [{ version: 2, note: "n" }] });
    expect(meta).toMatchObject({ id: "agent-1", kind: "group", ownerId: "agent-1", title: "", highlights: [{ label: "A", value: "1" }], history: [{ version: 2, at: 0, by: "", note: "n" }] });
    expect(readSpaceMeta({ kind: "agent" })).toBeNull();
    expect(readSpace({ id: "x", html: "<p>", state: [1] })).toMatchObject({ html: "<p>", state: {} });
    expect(readScreens({ "hq:L1-S1": "x", "hq:L1-S2": 3 })).toEqual({ "hq:L1-S1": "x" });
  });
});
