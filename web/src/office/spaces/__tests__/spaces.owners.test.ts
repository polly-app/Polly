import { describe, expect, it, vi } from "vitest";
import type { HubEvent } from "../../hub/contract";
import { mainSpace, SPACES_PER_OWNER, spacesOf } from "../byOwner";
import { createFakeSpaces } from "../fake/fakeSpaces";
import { automatic, hqScreen, screenSpace, studioScreen } from "../screens/screenChoice";
import type { SpaceMeta } from "../types";
import { readSpaceMeta } from "../wire";

// The tablet's source, faked with the demo's spaces, so the store talks to the same rules the demo does.
const hub = vi.hoisted(() => {
  const listeners = new Set<(e: HubEvent) => void>();
  return {
    listeners,
    fake: null as null | { request(method: string, parts: string[], body: unknown): unknown },
    store: {
      start: async () => {},
      get: () => ({ status: { source: "demo" } }),
      subscribe: () => () => {},
      onEvent(l: (e: HubEvent) => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      async request(method: string, path: string, body?: unknown) {
        const parts = path.split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
        return structuredClone(hub.fake!.request(method, parts, body));
      },
    },
  };
});
vi.mock("../../hub/hubStore", () => ({ hubStore: hub.store }));

const { spacesStore } = await import("../spacesStore");
const settle = () => new Promise((r) => setTimeout(r, 0));

const space = (id: string, ownerId: string, main: boolean, updatedAt: number, kind: SpaceMeta["kind"] = "agent"): SpaceMeta => ({
  id,
  kind,
  ownerId,
  main,
  title: id,
  summary: "",
  highlights: [],
  version: 1,
  createdAt: updatedAt,
  updatedAt,
  updatedBy: ownerId,
  size: 1,
  history: [],
});

const byId = (...list: SpaceMeta[]) => Object.fromEntries(list.map((s) => [s.id, s]));

describe("an owner's spaces", () => {
  const spaces = byId(
    space("ava", "ava", true, 10),
    space("ava-a1b2c3", "ava", false, 30),
    space("ava-d4e5f6", "ava", false, 20),
    space("bo-000001", "bo", true, 5),
  );

  it("lists the main one first, then the newest", () => {
    expect(spacesOf(spaces, "ava").map((s) => s.id)).toEqual(["ava", "ava-a1b2c3", "ava-d4e5f6"]);
    expect(spacesOf(Object.values(spaces), "bo").map((s) => s.id)).toEqual(["bo-000001"]);
    expect(spacesOf(spaces, "cy")).toEqual([]);
  });

  it("finds the main one, else the oldest", () => {
    expect(mainSpace(spaces, "ava")?.id).toBe("ava");
    expect(mainSpace(spaces, "cy")).toBeNull();
    expect(mainSpace(spaces, null)).toBeNull();
    const unmarked = byId(space("x-2", "x", false, 9), space("x-1", "x", false, 4));
    expect(mainSpace(unmarked, "x")?.id).toBe("x-1");
  });

  it("reads `main` from the wire, and a space from an older backend as main", () => {
    expect(readSpaceMeta({ id: "ava-a1b2c3", ownerId: "ava", main: false })?.main).toBe(false);
    expect(readSpaceMeta({ id: "ava-a1b2c3", ownerId: "ava" })?.main).toBe(false);
    expect(readSpaceMeta({ id: "ava", ownerId: "ava" })?.main).toBe(true);
    expect(readSpaceMeta({ id: "ava" })?.main).toBe(true);
  });
});

describe("what a space screen shows when owners keep several", () => {
  const spaces = byId(
    // The team's main one is older than its other one: the main one shows.
    space("team-1-aaaaaa", "team-1", true, 1, "group"),
    space("team-1-bbbbbb", "team-1", false, 50, "group"),
    space("dept-1-cccccc", "dept-1", false, 60, "group"),
    space("dept-1-dddddd", "dept-1", true, 2, "group"),
    space("bo-eeeeee", "bo", false, 70),
    space("bo-ffffff", "bo", true, 3),
  );

  it("takes each owner's main space, never an owner's id", () => {
    const assignment = { ava: "L3-D01", bo: "L3-D02" } as const;
    expect(automatic(hqScreen(3, 1, assignment, "team-1"), spaces)).toEqual({ spaceId: "team-1-aaaaaa", why: "team" });
    // Ava keeps none: the next desk with a space, at its main one.
    expect(automatic(hqScreen(3, 1, assignment, null), spaces)).toEqual({ spaceId: "bo-ffffff", why: "desk" });
    // A team with no space falls through to the desks.
    expect(automatic(hqScreen(3, 1, assignment, "team-2"), spaces)).toEqual({ spaceId: "bo-ffffff", why: "desk" });
    const studio = studioScreen("dept-1", 1, new Map([["bo", { level: 1, desk: 0 }]]));
    expect(automatic(studio, spaces)).toEqual({ spaceId: null, why: "empty" });
  });

  it("shows a chosen space that is not main", () => {
    const s1 = hqScreen(3, 1, {}, "team-1");
    expect(screenSpace(s1, { "hq:L3-S1": "team-1-bbbbbb" }, spaces)).toEqual({ spaceId: "team-1-bbbbbb", why: "chosen" });
  });
});

describe("the demo's spaces", () => {
  const fresh = () => {
    const events: HubEvent[] = [];
    return { fake: createFakeSpaces((e) => events.push(e)), events };
  };
  const list = (f: ReturnType<typeof createFakeSpaces>) => f.request("GET", ["spaces"], undefined) as SpaceMeta[];

  it("seeds two spaces for the Chief and none for the demo team", () => {
    const { fake } = fresh();
    const chief = spacesOf(list(fake), "chief");
    expect(chief.map((s) => [s.id === "chief", s.main])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(chief[1].id).toMatch(/^chief-[0-9a-f]{6}$/);
    expect(list(fake).some((s) => s.ownerId.startsWith("team-"))).toBe(false);
  });

  it("keeps several per owner with one main, renamed, made main and removed", () => {
    const { fake, events } = fresh();
    const first = fake.write("agent-ava", "agent", "<p>one</p>", "agent-ava");
    const second = fake.write("agent-ava", "agent", "<p>two</p>", "agent-ava", { title: "Two" });
    expect([first.main, second.main]).toEqual([true, false]);
    expect(fake.write("agent-ava", "agent", "<p>one again</p>", "agent-ava", { spaceId: first.id }).version).toBe(2);
    expect(() => fake.write("agent-bo", "agent", "<p>x</p>", "agent-bo", { spaceId: first.id })).toThrow(/someone else/);

    events.length = 0;
    const made = fake.request("PATCH", ["spaces", second.id], { main: true, title: "  Second  " }) as SpaceMeta;
    expect(made).toMatchObject({ main: true, title: "Second" });
    expect(fake.mainOf("agent-ava")?.id).toBe(second.id);
    const flips = events.flatMap((e) => (e.type === "space.updated" ? [[e.space.id, e.space.main]] : []));
    expect(flips).toContainEqual([first.id, false]);
    expect(flips).toContainEqual([second.id, true]);
    expect(() => fake.request("PATCH", ["spaces", second.id], { title: " " })).toThrow(/needs a title/);

    // Removing the main one makes the most recently updated other one main.
    fake.request("PUT", ["space-screens", "hq:L3-S1"], { spaceId: second.id });
    fake.request("DELETE", ["spaces", second.id], undefined);
    expect(fake.mainOf("agent-ava")?.id).toBe(first.id);
    expect((fake.request("GET", ["space-screens"], undefined) as { screens: object }).screens).toEqual({});
    fake.removeOwner("agent-ava");
    expect(spacesOf(list(fake), "agent-ava")).toEqual([]);
  });

  it(`keeps at most ${SPACES_PER_OWNER} per owner`, () => {
    const { fake } = fresh();
    for (let i = 0; i < SPACES_PER_OWNER; i++) fake.write("team-1", "group", `<p>${i}</p>`, "agent-ava");
    expect(() => fake.write("team-1", "group", "<p>one more</p>", "agent-ava")).toThrow(/already 12 spaces/);
  });
});

describe("the store's changes to a space", () => {
  it("renames, makes main and removes, and follows the events", async () => {
    const fake = createFakeSpaces((e) => hub.listeners.forEach((l) => l(e)));
    hub.fake = fake;
    spacesStore.reset();
    spacesStore.start();
    await settle();
    const [main, other] = spacesOf(spacesStore.get().spaces, "chief");
    expect(main.main && !other.main).toBe(true);

    await spacesStore.rename(other.id, "Hiring");
    expect(spacesStore.get().spaces[other.id].title).toBe("Hiring");
    await spacesStore.makeMain(other.id);
    expect(mainSpace(spacesStore.get().spaces, "chief")?.id).toBe(other.id);
    expect(spacesStore.get().spaces[main.id].main).toBe(false);

    await spacesStore.remove(other.id);
    expect(spacesStore.get().spaces[other.id]).toBeUndefined();
    expect(mainSpace(spacesStore.get().spaces, "chief")?.id).toBe(main.id);
    await expect(spacesStore.rename(main.id, "")).rejects.toThrow(/needs a title/);
  });
});
