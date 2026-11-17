import { describe, expect, it } from "vitest";
import type { Agent } from "../../hub/contract";
import { accessRows, cellLabel, decidingGrant, peopleWithAccess } from "../accessRows";
import { type Box, nextIndex } from "../appsKeys";
import { EMPTY_APPS, readAppsEvent, reduce } from "../appsState";
import { appLine, CLASS_LABEL, explain, keyLine, levelFor, optionHint } from "../askText";
import { type App, type AppAsk, type Grant, isAppAskId, type OnceUse } from "../types";

const agent = (id: string, patch: Partial<Agent> = {}): Agent => ({
  id,
  name: id,
  appearance: "",
  harness: "kiro",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state: "idle",
  currentTask: "",
  ...patch,
});
const app = (slug: string, patch: Partial<App> = {}): App => ({ slug, name: slug[0].toUpperCase() + slug.slice(1), state: "linked", account: null, error: null, linkUrl: null, opened: false, ...patch });
const grant = (id: string, kind: "agent" | "team", who: string, appSlug: string, patch: Partial<Grant> = {}): Grant => ({
  id,
  subject: { kind, id: who },
  app: appSlug,
  level: "read",
  scope: "always",
  createdAt: 0,
  ...patch,
});
const once = (id: string, agentId: string, appSlug: string, patch: Partial<OnceUse> = {}): OnceUse => ({ id, agentId, app: appSlug, action: "X", summary: "Send email", createdAt: 0, usedAt: 1, ...patch });
const ask = (patch: Partial<AppAsk> = {}): AppAsk => ({
  id: "appask-1",
  agentId: "mia",
  agentName: "Mia",
  kind: "permit",
  app: "gmail",
  appName: "Gmail",
  action: "GMAIL_FETCH_EMAILS",
  actionName: "Fetch emails",
  actionClass: "read",
  title: "Mia wants to fetch emails in Gmail",
  detail: "",
  fields: [],
  projectName: "",
  connecting: false,
  linkError: null,
  ts: 0,
  ...patch,
});

describe("apps store reducer", () => {
  it("follows an app through linking", () => {
    let s = reduce(EMPTY_APPS, { type: "app.state", app: app("gmail", { state: "not_linked" }) });
    s = reduce(s, { type: "app.state", app: app("notion") });
    s = reduce(s, { type: "app.state", app: app("gmail", { state: "linking", linkUrl: "https://x", opened: true }) });
    expect(s.apps.map((a) => [a.slug, a.state])).toEqual([
      ["gmail", "linking"],
      ["notion", "linked"],
    ]);
    s = reduce(s, { type: "app.state", app: app("gmail", { account: "me@example.com" }) });
    expect(s.apps[0]).toMatchObject({ state: "linked", account: "me@example.com", linkUrl: null });
  });

  it("keeps one grant per subject and app, and drops a removed one", () => {
    let s = reduce(EMPTY_APPS, { type: "grant.added", grant: grant("g1", "agent", "mia", "gmail") });
    s = reduce(s, { type: "grant.added", grant: grant("g2", "team", "launch", "gmail") });
    // A wider grant for the same agent and app takes the first one's place.
    s = reduce(s, { type: "grant.added", grant: grant("g3", "agent", "mia", "gmail", { level: "write" }) });
    expect(s.grants.map((g) => g.id)).toEqual(["g2", "g3"]);
    expect(reduce(s, { type: "grant.removed", id: "g2" }).grants.map((g) => g.id)).toEqual(["g3"]);
    // Removing something unknown changes nothing (same object, so nothing re-renders).
    expect(reduce(s, { type: "grant.removed", id: "nope" })).toBe(s);
  });

  it("keeps an ask until its approval is resolved, and updates it in place", () => {
    let s = reduce(EMPTY_APPS, { type: "app.ask", ask: ask({ kind: "connect" }) });
    s = reduce(s, { type: "app.ask", ask: ask({ kind: "connect", connecting: true }) });
    expect(Object.keys(s.asks)).toEqual(["appask-1"]);
    expect(s.asks["appask-1"].connecting).toBe(true);
    // Another approval being resolved is none of ours.
    expect(reduce(s, { type: "approval.resolved", id: "apr-9" })).toBe(s);
    expect(reduce(s, { type: "approval.resolved", id: "appask-1" }).asks).toEqual({});
  });

  it("notes once answers, updating one in place when it is used", () => {
    let s = reduce(EMPTY_APPS, { type: "grant.once", once: once("o1", "mia", "gmail", { usedAt: null }) });
    s = reduce(s, { type: "grant.once", once: once("o1", "mia", "gmail", { usedAt: 5 }) });
    expect(s.once).toEqual([once("o1", "mia", "gmail", { usedAt: 5 })]);
  });

  it("reads only its own events from the stream", () => {
    expect(readAppsEvent({ type: "agent.message", agentId: "a" })).toBeNull();
    expect(readAppsEvent({ type: "grant.removed", id: "g1", grant: {} })).toEqual({ type: "grant.removed", id: "g1" });
    expect(readAppsEvent({ type: "approval.resolved", id: "x", approvalId: "appask-1" })).toEqual({ type: "approval.resolved", id: "appask-1" });
    expect(readAppsEvent({ type: "approval.resolved" })).toBeNull();
    expect(readAppsEvent({ type: "app.state", app: app("gmail") })).toMatchObject({ type: "app.state" });
    expect(isAppAskId("appask-12ab")).toBe(true);
    expect(isAppAskId("apr-12ab")).toBe(false);
    expect(isAppAskId("signoff-1")).toBe(false);
  });
});

describe("access rows", () => {
  const apps = [app("gmail"), app("notion"), app("slack", { state: "not_linked" })];
  const staff = [
    agent("chief", { name: "Chief of Staff", role: "chief" }),
    agent("zed", { name: "Zed" }),
    agent("mia", { name: "Mia", teamId: "launch" }),
    agent("ada", { name: "Ada", teamId: "launch", role: "lead" }),
  ];
  const grants = [
    grant("g1", "team", "launch", "gmail", { scope: "project" }),
    grant("g2", "agent", "mia", "gmail", { level: "write" }),
    grant("g3", "agent", "zed", "notion", { scope: "project" }),
    grant("g4", "agent", "gone", "gmail"),
  ];
  const groups = accessRows(staff, [{ id: "launch", name: "Launch" }], apps, grants, [once("o1", "mia", "slack", { createdAt: 1 }), once("o2", "mia", "slack", { createdAt: 2, usedAt: null })]);

  it("lists each team with its default and members, then the people on their own", () => {
    expect(groups.map((g) => [g.title, g.rows.map((r) => r.name)])).toEqual([
      ["Launch", ["Everyone on Launch", "Ada", "Mia"]],
      ["On their own", ["Chief of Staff", "Zed"]],
    ]);
    expect(groups[0].rows.map((r) => r.note)).toEqual(["Team default", "Lead", ""]);
    expect(groups[0].rows[0].kind).toBe("team");
    // Every row has one cell per app, in the apps' order, linked or not.
    for (const row of groups.flatMap((g) => g.rows)) expect(row.cells.map((c) => c.app)).toEqual(["gmail", "notion", "slack"]);
  });

  it("shows the grant that decides: a member's own, else the team's, marked as the team's", () => {
    const [team, ada, mia] = groups[0].rows;
    expect([team.cells[0].grant?.id, team.cells[0].inherited]).toEqual(["g1", false]);
    expect([ada.cells[0].grant?.id, ada.cells[0].inherited]).toEqual(["g1", true]);
    expect([mia.cells[0].grant?.id, mia.cells[0].inherited]).toEqual(["g2", false]);
    expect(ada.cells[1].grant).toBeNull();
    expect(decidingGrant(grants, { id: "zed", teamId: null }, "gmail")).toEqual({ grant: null, inherited: false });
  });

  it("marks once answers on the agent's cell, newest first, and never on a team row", () => {
    const [team, , mia] = groups[0].rows;
    expect(mia.cells[2].once.map((o) => o.id)).toEqual(["o2", "o1"]);
    expect(team.cells[2].once).toEqual([]);
  });

  it("words a cell and counts who would lose access", () => {
    const [team, ada, mia] = groups[0].rows;
    expect(cellLabel(team, team.cells[0], "Gmail")).toBe("Everyone on Launch: read in Gmail, this project");
    expect(cellLabel(ada, ada.cells[0], "Gmail")).toBe("Ada: read in Gmail, from the team default");
    expect(cellLabel(mia, mia.cells[0], "Gmail")).toBe("Mia: read and write in Gmail, always");
    expect(cellLabel(ada, ada.cells[1], "Notion")).toBe("Ada: no access to Notion");
    expect(peopleWithAccess(staff, grants, "gmail")).toBe(2);
    expect(peopleWithAccess(staff, grants, "notion")).toBe(1);
    expect(peopleWithAccess(staff, grants, "slack")).toBe(0);
  });

  it("has no group title when nobody is on a team, and no rows for nobody", () => {
    expect(accessRows([agent("zed")], [], apps, [], []).map((g) => g.title)).toEqual([""]);
    expect(accessRows([], [], apps, grants, [])).toEqual([]);
    // A team an agent names but the backend did not list still gets its rows.
    expect(accessRows([agent("mia", { teamId: "t9" })], [], apps, [], [])[0].rows[0].name).toBe("Everyone on Team");
  });
});

describe("ask and app wording", () => {
  it("says what kind of thing is asked for", () => {
    expect(CLASS_LABEL.ask).toBe("Asks every time");
    expect(explain(ask())).toBe("This only reads. Nothing in Gmail changes.");
    expect(explain(ask({ actionClass: "write" }))).toContain("does not send or delete");
    expect(explain(ask({ actionClass: "ask", kind: "confirm" }))).toContain("every time");
    expect(explain(ask({ kind: "connect" }))).toBe("Gmail is not connected yet.");
    expect(levelFor(ask())).toBe("read");
    expect(levelFor(ask({ actionClass: "write" }))).toBe("write");
  });

  it("says what each answer does, for a team member and for someone on their own", () => {
    const onTeam = ask({ projectName: "Launch" });
    expect(optionHint(onTeam, "once")).toBe("Just this one time. Mia asks again next time.");
    expect(optionHint(onTeam, "project")).toBe("Everyone on Launch may read Gmail until the team is dismissed.");
    expect(optionHint(onTeam, "always")).toBe("Mia may read Gmail from now on, on any team.");
    expect(optionHint(onTeam, "deny")).toBe("Mia is told no and carries on without it.");
    expect(optionHint(ask({ actionClass: "write" }), "project")).toContain("Mia may read and change things in Gmail from now on.");
    expect(optionHint(ask({ kind: "confirm", actionClass: "ask" }), "once")).toBe("Mia does this one thing. Next time you are asked again.");
    expect(optionHint(ask({ kind: "connect" }), "connect:gmail")).toContain("Mia goes on with this one request");
    // Connecting for a send never sends by itself.
    expect(optionHint(ask({ kind: "connect", actionClass: "ask" }), "connect:gmail")).toContain("asked about this again");
    expect(optionHint(ask(), "something-else")).toBe("");
  });

  it("words an app's state and the key's", () => {
    expect(appLine(app("gmail", { account: "me@example.com" }))).toBe("Signed in as me@example.com");
    expect(appLine(app("gmail"))).toBe("Signed in");
    expect(appLine(app("gmail", { state: "not_linked" }))).toBe("Your agents cannot use it yet.");
    expect(appLine(app("gmail", { state: "linking", opened: true }))).toContain("Finish signing in in your browser");
    expect(appLine(app("gmail", { state: "linking", opened: false }))).toContain("Open the sign-in page");
    expect(appLine(app("gmail", { state: "error", error: "The sign-in was cancelled." }))).toBe("The sign-in was cancelled.");
    expect(keyLine(null)).toBe("");
    expect(keyLine({ hasKey: false, source: null, fake: false })).toContain("No key yet");
    expect(keyLine({ hasKey: true, source: "env", fake: false })).toContain("environment");
    expect(keyLine({ hasKey: true, source: "file", fake: false })).toBe("A key is set.");
    expect(keyLine({ hasKey: true, source: "fake", fake: true })).toContain("stand-in");
  });
});

describe("arrow keys", () => {
  // A list (three rows, the middle one with two buttons) and a 2 by 3 grid under it.
  const box = (x: number, y: number, w = 80, h = 30): Box => ({ x, y, w, h });
  const list = [box(300, 0), box(220, 40), box(300, 40), box(300, 80)];
  const grid = [box(0, 200), box(100, 200), box(200, 200), box(0, 240), box(100, 240), box(200, 240)];

  it("moves along a row with left and right and stops at its ends", () => {
    expect(nextIndex(list, 1, "right")).toBe(2);
    expect(nextIndex(list, 2, "left")).toBe(1);
    expect(nextIndex(list, 2, "right")).toBe(-1);
    expect(nextIndex(list, 0, "left")).toBe(-1);
    expect(nextIndex(grid, 4, "left")).toBe(3);
    expect(nextIndex(grid, 4, "right")).toBe(5);
  });

  it("moves to the nearest row with up and down, staying in the column", () => {
    expect(nextIndex(list, 0, "down")).toBe(2);
    expect(nextIndex(list, 2, "down")).toBe(3);
    expect(nextIndex(list, 3, "up")).toBe(2);
    expect(nextIndex(list, 0, "up")).toBe(-1);
    expect(nextIndex(grid, 1, "down")).toBe(4);
    expect(nextIndex(grid, 5, "up")).toBe(2);
    expect(nextIndex(grid, 5, "down")).toBe(-1);
  });

  it("crosses a gap to the closest control when nothing is straight ahead", () => {
    const all = [...list, ...grid];
    // From the last list row down into the grid: the cell nearest below.
    expect(all[nextIndex(all, 3, "down")]).toEqual(grid[2]);
    expect(nextIndex([box(0, 0)], 0, "down")).toBe(-1);
    expect(nextIndex([], 0, "down")).toBe(-1);
  });
});
