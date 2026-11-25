import { describe, expect, it } from "vitest";
import type { ChatBlock as Block } from "../../hub/chat/agui";
import type { Agent } from "../../hub/contract";
import type { DeskId } from "../../interior/types";
import type { Team } from "../../teams/types";
import { changesBy, withSpaceCards } from "../chatCards";
import { ago, ownerOf } from "../owners";
import { automatic, hqScreen, peopledLevels, screenLabel, screenSpace, studioScreen } from "../screens/screenChoice";
import type { SpaceMeta } from "../types";

const meta = (id: string, history: { version: number; at: number; by: string; note?: string }[] = [], kind: SpaceMeta["kind"] = "agent"): SpaceMeta => ({
  id,
  kind,
  ownerId: id,
  main: true,
  title: `${id} board`,
  summary: "",
  highlights: [],
  version: history[0]?.version ?? 1,
  createdAt: 0,
  updatedAt: history[0]?.at ?? 0,
  updatedBy: history[0]?.by ?? "",
  size: 1,
  history: history.map((h) => ({ note: "", ...h })),
});

const user = (id: string, ts: number): Block => ({ kind: "user", id, text: "hi", ts });
const reply = (id: string, ts: number): Block => ({ kind: "reply", id, text: "ok", streaming: false, ts, images: [] });

describe("space cards in a chat", () => {
  // Messages in milliseconds; the backend's changes in seconds.
  const T = 1_800_000_000;
  const list = [user("u1", (T + 100) * 1000), reply("r1", (T + 110) * 1000), user("u2", (T + 200) * 1000), reply("r2", (T + 230) * 1000)];

  it("go where the change happened, one per turn, the newest version", () => {
    const space = meta("ava", [
      { version: 3, at: T + 220, by: "ava", note: "Third" },
      { version: 2, at: T + 210, by: "ava", note: "Second" },
      { version: 1, at: T + 105, by: "ava", note: "First" },
    ]);
    const out = withSpaceCards(list, changesBy("ava", [space]), true);
    expect(out.map((b) => b.id)).toEqual(["u1", "space-ava-1", "r1", "u2", "space-ava-3", "r2"]);
    const first = out[1] as Extract<(typeof out)[number], { kind: "space" }>;
    expect(first.made).toBe(true);
    expect((out[4] as typeof first).made).toBe(false);
    expect((out[4] as typeof first).note).toBe("Third");
  });

  it("leave out what others changed and what came before the conversation", () => {
    const space = meta("team-1", [
      { version: 2, at: T + 120, by: "bo" },
      { version: 1, at: T + 50, by: "ava" },
    ]);
    expect(withSpaceCards(list, changesBy("ava", [space]), true).map((b) => b.id)).toEqual(["u1", "r1", "u2", "r2"]);
  });

  it("in the demo, with no times, put the newest change at the end", () => {
    const space = meta("ava", [
      { version: 2, at: 900, by: "ava" },
      { version: 1, at: 800, by: "ava" },
    ]);
    const plain = [user("u1", 0), reply("r1", 1)];
    const out = withSpaceCards(plain, changesBy("ava", [space]), false);
    expect(out.map((b) => b.id)).toEqual(["u1", "r1", "space-ava-2"]);
    expect(withSpaceCards(plain, [], false)).toEqual(plain);
  });
});

describe("who keeps a space", () => {
  const ava = { id: "ava", name: "Ava", role: "member" } as Agent;
  const lead = { id: "lead", name: "Lea", role: "lead" } as Agent;
  const team = { id: "team-1", name: "Growth team", leadId: "lead", people: [{ id: "lead", name: "Lea", role: "lead", title: "" }] } as unknown as Team;
  const departments = {
    kinds: [{ id: "k", residents: [{ name: "Theo" }, { name: "Mira" }] }],
    departments: { "dept-1": { id: "dept-1", kindId: "k", name: "Media Studio", residentIds: ["agent-theo", "agent-mira"] } },
  } as never;
  const ctx = { agents: [ava, lead], teams: [team], departments };

  it("is an agent, a team (asked through its Lead) or a department", () => {
    expect(ownerOf("ava", ctx)).toMatchObject({ kind: "agent", label: "Ava's space", askId: "ava" });
    expect(ownerOf("team-1", ctx)).toMatchObject({ kind: "team", name: "Growth team", word: "Team", askId: "lead", askName: "Lea" });
    // A resident the tablet does not have as an agent: named, but not asked from here.
    expect(ownerOf("dept-1", ctx)).toMatchObject({ kind: "department", word: "Studio", askId: null, askName: "Theo" });
    expect(ownerOf("agent-mira", ctx)).toMatchObject({ kind: "agent", name: "Mira", askId: null });
    expect(ownerOf("nobody", ctx).kind).toBe("gone");
  });

  it("says when in plain words", () => {
    const now = 1_000_000_000_000;
    expect(ago(now / 1000 - 20, now)).toBe("just now");
    expect(ago(now / 1000 - 600, now)).toBe("10 min ago");
    expect(ago(now / 1000 - 7200, now)).toBe("2h ago");
    expect(ago(now / 1000 - 86400 * 3, now)).toBe("3 days ago");
  });
});

describe("what a space screen shows", () => {
  const spaces = { ava: meta("ava"), bo: meta("bo"), "team-1": meta("team-1", [], "group"), "dept-1": meta("dept-1", [], "group") };
  const assignment: Record<string, DeskId> = { bo: "L3-D02", ava: "L3-D01", cy: "L3-D05", dee: "L4-D01" };

  it("takes the desks beside it, in desk order", () => {
    const s1 = hqScreen(3, 1, assignment, null);
    expect(s1).toMatchObject({ key: "hq:L3-S1", nearby: ["ava", "bo"] });
    expect(hqScreen(3, 2, assignment, null).nearby).toEqual(["cy"]);
    expect(screenSpace(s1, {}, spaces)).toEqual({ spaceId: "ava", why: "desk" });
    // The first one with a space.
    expect(screenSpace(hqScreen(3, 2, { cy: "L3-D05", bo: "L3-D06" }, null), {}, spaces)).toEqual({ spaceId: "bo", why: "desk" });
    expect(screenSpace(hqScreen(3, 2, assignment, null), {}, spaces)).toEqual({ spaceId: null, why: "empty" });
  });

  it("puts the user's choice first, then the team's space; a studio floor shows only its team's", () => {
    const s1 = hqScreen(3, 1, assignment, "team-1");
    expect(screenSpace(s1, {}, spaces)).toEqual({ spaceId: "team-1", why: "team" });
    expect(screenSpace(s1, { "hq:L3-S1": "bo" }, spaces)).toEqual({ spaceId: "bo", why: "chosen" });
    expect(screenSpace(s1, { "hq:L3-S1": "" }, spaces)).toEqual({ spaceId: null, why: "nothing" });
    // A choice of a space that is gone falls back.
    expect(screenSpace(s1, { "hq:L3-S1": "gone" }, spaces)).toEqual({ spaceId: "team-1", why: "team" });
    const places = new Map([["agent-mira", { level: 1, desk: 1 }], ["agent-theo", { level: 1, desk: 0 }], ["agent-june", { level: 2, desk: 0 }]]);
    const studio = studioScreen("dept-1", 1, places);
    expect(studio).toMatchObject({ key: "dept-1:L1-S1", nearby: ["agent-theo", "agent-mira"] });
    // Not the studio's own space, nor its residents': nothing until the user chooses.
    expect(automatic(studio, spaces)).toEqual({ spaceId: null, why: "empty" });
    // A team's floor in the tower: the team's space.
    expect(automatic(studioScreen("dept-1", 1, places, "team-1"), spaces)).toEqual({ spaceId: "team-1", why: "team" });
  });

  it("names its floor and screen, and lists the floors with people", () => {
    expect(screenLabel(3, "L3-S2")).toBe("Floor 3, screen 2");
    expect(screenLabel(1, "L1-S1", true)).toBe("Floor 1, second screen");
    expect(peopledLevels(assignment, [7, 26])).toEqual([3, 4, 7]);
  });
});
