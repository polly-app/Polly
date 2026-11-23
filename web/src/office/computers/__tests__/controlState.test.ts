import { describe, expect, it } from "vitest";
import {
  ago,
  clock,
  driverLabel,
  idleCountdown,
  keyOutcome,
  type KeyLike,
  latestActions,
  agentCursor,
  networkLine,
  paneModel,
  shortUrl,
  statusLine,
  stateWord,
  stepKind,
  toScreen,
  upsertAction,
  wheelSteps,
} from "../controlState";
import type { Computer, ComputerAction } from "../types";

const computer = (patch: Partial<Computer> = {}): Computer => ({
  agentId: "a",
  state: "none",
  control: "agent",
  lastError: "",
  lastActions: [],
  available: true,
  pretend: false,
  network: "default",
  allowDomains: [],
  autoStopMinutes: 15,
  idleSeconds: 120,
  controlSince: null,
  loginAsk: null,
  ...patch,
});
const key = (key: string, code: string, patch: Partial<KeyLike> = {}): KeyLike => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch });
const action = (id: string, ts = 0, status: ComputerAction["status"] = "done"): ComputerAction => ({ id, ts, by: "agent", tool: "computer_run", text: id, status });

describe("what the pane shows", () => {
  it("has a screen and one next step for every state", () => {
    expect(paneModel(undefined, "demo")).toMatchObject({ screen: "offline", primary: null, live: false });
    expect(paneModel(undefined, "connecting").screen).toBe("loading");
    expect(paneModel(undefined, "backend").screen).toBe("loading");
    expect(paneModel(computer(), "backend")).toMatchObject({ screen: "none", primary: "start", secondary: [] });
    expect(paneModel(computer({ available: false }), "backend")).toMatchObject({ screen: "no_key", primary: "settings" });
    expect(paneModel(computer({ state: "starting" }), "backend")).toMatchObject({ screen: "starting", primary: null });
    expect(paneModel(computer({ state: "stopped" }), "backend")).toMatchObject({ screen: "stopped", primary: "start", secondary: ["delete"] });
    expect(paneModel(computer({ state: "error" }), "backend")).toMatchObject({ screen: "error", primary: "retry", secondary: ["delete"] });
  });

  it("offers Take over while the agent drives and Hand back while the user does", () => {
    expect(paneModel(computer({ state: "running" }), "backend")).toEqual({ screen: "running", primary: "takeover", secondary: ["stop", "delete"], live: true, driving: false });
    expect(paneModel(computer({ state: "running", control: "user" }), "backend")).toMatchObject({ primary: "handback", live: true, driving: true });
  });

  it("sends a stopped or broken computer with no key to Settings, not to a start that cannot work", () => {
    expect(paneModel(computer({ state: "stopped", available: false }), "backend")).toMatchObject({ primary: "settings", secondary: [] });
    expect(paneModel(computer({ state: "error", available: false }), "backend").primary).toBe("settings");
  });

  it("says who is driving and what state the computer is in", () => {
    expect(driverLabel("agent", "Mika")).toBe("Mika is driving");
    expect(driverLabel("user", "Mika")).toBe("You are driving");
    expect(stateWord(undefined)).toBe("No computer");
    expect(stateWord(computer({ state: "running" }))).toBe("On");
    expect(stateWord(computer({ state: "running", control: "user" }))).toBe("You're in control");
    expect(stateWord(computer({ state: "running", loginAsk: { id: "x", site: "github.com", why: "" } }))).toBe("Needs you");
    expect(stateWord(computer({ state: "stopped" }))).toBe("Asleep");
  });

  it("says when no network allow list is set", () => {
    expect(networkLine(computer())).toContain("default rules");
    expect(networkLine(computer({ network: "allow_list", allowDomains: ["github.com"] }))).toBe("Network: only 1 allowed site.");
  });
});

describe("the idle hand-back", () => {
  it("counts down from the last input and shows only for the last minute", () => {
    expect(idleCountdown(10_000, 10_000, 120)).toEqual({ left: 120, show: false });
    expect(idleCountdown(69_000, 10_000, 120)).toEqual({ left: 61, show: false });
    expect(idleCountdown(70_000, 10_000, 120)).toEqual({ left: 60, show: true });
    expect(idleCountdown(500_000, 10_000, 120)).toEqual({ left: 0, show: true });
    // A short idle time (tests, odd settings) still gets a quiet first half.
    expect(idleCountdown(0, 0, 20).show).toBe(false);
    expect(idleCountdown(10_000, 0, 20).show).toBe(true);
    expect(clock(75)).toBe("1:15");
    expect(clock(9)).toBe("0:09");
  });
});

describe("the actions list", () => {
  it("shows the latest first and updates an action in place", () => {
    const list = upsertAction(upsertAction([action("one")], action("two", 0, "running")), action("two"));
    expect(list.map((a) => [a.id, a.status])).toEqual([
      ["one", "done"],
      ["two", "done"],
    ]);
    expect(latestActions(list, 1).map((a) => a.id)).toEqual(["two"]);
    expect(upsertAction(list, action("three"), 2).map((a) => a.id)).toEqual(["two", "three"]);
  });

  it("says how long ago in plain words", () => {
    expect(ago(100, 101_000)).toBe("now");
    expect(ago(100, 140_000)).toBe("40 s ago");
    expect(ago(100, 400_000)).toBe("5 min ago");
    expect(ago(100, 7_300_000)).toBe("2 h ago");
  });
});

describe("input for the computer", () => {
  it("maps a point in the view to a point on the screen and keeps it inside", () => {
    const rect = { left: 100, top: 50, width: 512, height: 320 };
    expect(toScreen(100, 50, rect, 1024, 640)).toEqual({ x: 0, y: 0 });
    expect(toScreen(356, 210, rect, 1024, 640)).toEqual({ x: 512, y: 320 });
    expect(toScreen(9999, -5, rect, 1024, 640)).toEqual({ x: 1023, y: 0 });
    expect(toScreen(1, 1, { left: 0, top: 0, width: 0, height: 0 }, 1024, 640)).toEqual({ x: 0, y: 0 });
  });

  it("turns wheel movement into a few whole steps", () => {
    expect(wheelSteps(0, 0)).toBe(0);
    expect(wheelSteps(4, 0)).toBe(1);
    expect(wheelSteps(-250, 0)).toBe(-3);
    expect(wheelSteps(3, 1)).toBe(1);
    expect(wheelSteps(99999, 0)).toBe(10);
  });

  it("sends characters as text and named keys as keys", () => {
    expect(keyOutcome(key("a", "KeyA"))).toEqual({ do: "send", input: { kind: "text", text: "a" } });
    expect(keyOutcome(key("A", "KeyA", { shiftKey: true }))).toEqual({ do: "send", input: { kind: "text", text: "A" } });
    expect(keyOutcome(key("é", "KeyE", { altKey: true }))).toEqual({ do: "send", input: { kind: "text", text: "é" } });
    expect(keyOutcome(key(" ", "Space"))).toEqual({ do: "send", input: { kind: "text", text: " " } });
    expect(keyOutcome(key("Enter", "Enter"))).toEqual({ do: "send", input: { kind: "key", key: "enter", modifiers: [] } });
    expect(keyOutcome(key("Tab", "Tab", { shiftKey: true }))).toEqual({ do: "send", input: { kind: "key", key: "tab", modifiers: ["shift"] } });
    expect(keyOutcome(key("ArrowLeft", "ArrowLeft"))).toEqual({ do: "send", input: { kind: "key", key: "left", modifiers: [] } });
    expect(keyOutcome(key("F5", "F5"))).toEqual({ do: "send", input: { kind: "key", key: "f5", modifiers: [] } });
    // Esc alone belongs to the computer (it closes its dialogs).
    expect(keyOutcome(key("Escape", "Escape"))).toEqual({ do: "send", input: { kind: "key", key: "escape", modifiers: [] } });
  });

  it("sends Cmd as Ctrl, by physical key", () => {
    expect(keyOutcome(key("c", "KeyC", { metaKey: true }))).toEqual({ do: "send", input: { kind: "key", key: "c", modifiers: ["ctrl"] } });
    expect(keyOutcome(key("ç", "KeyC", { ctrlKey: true, shiftKey: true }))).toEqual({ do: "send", input: { kind: "key", key: "c", modifiers: ["ctrl", "shift"] } });
  });

  it("keeps Shift+Esc for handing back and lets Cmd+V paste", () => {
    expect(keyOutcome(key("Escape", "Escape", { shiftKey: true }))).toEqual({ do: "handback" });
    expect(keyOutcome(key("v", "KeyV", { metaKey: true }))).toEqual({ do: "paste" });
  });

  it("ignores modifier keys on their own and keys mid-composition", () => {
    for (const k of ["Shift", "Meta", "Control", "Alt", "CapsLock", "Dead"]) expect(keyOutcome(key(k, k))).toEqual({ do: "ignore" });
    expect(keyOutcome(key("a", "KeyA", { isComposing: true }))).toEqual({ do: "ignore" });
  });
});

describe("status line, steps and the agent's cursor", () => {
  const page = { url: "https://github.com/acme/site/", title: "acme/site", canGoBack: true };
  it("says who has the computer and where it is", () => {
    expect(shortUrl(page.url)).toBe("github.com/acme/site");
    expect(statusLine(computer({ state: "running", page }), "Ada")).toBe("Ada is in the browser · github.com");
    expect(statusLine(computer({ state: "running" }), "Ada")).toBe("Ada's computer is on");
    const ask = { id: "x", site: "github.com", why: "", task: "Sign in to GitHub" };
    expect(statusLine(computer({ state: "running", loginAsk: ask }), "Ada")).toBe("Ada is waiting for you");
    expect(statusLine(computer({ state: "running", loginAsk: ask, control: "user" }), "Ada")).toBe("You're in control · Ada waits");
    expect(statusLine(computer({ state: "stopped" }), "Ada")).toBe("");
  });
  it("gives each step a kind for its icon", () => {
    const step = (tool: string, by: "agent" | "user" = "agent") => ({ ...action("s"), tool, by });
    expect(stepKind(step("browser_open"))).toBe("open");
    expect(stepKind(step("vault_fill"))).toBe("vault");
    expect(stepKind(step("ask_user_on_computer"))).toBe("ask");
    expect(stepKind(step("control", "user"))).toBe("you");
  });
  it("puts the cursor on the agent's latest point, never while the user drives", () => {
    const clicked = { ...action("c"), tool: "browser_click", x: 300, y: 200 };
    const typed = { ...action("t"), tool: "browser_type", x: 310, y: 260 };
    const running = (lastActions: ComputerAction[], control: "agent" | "user" = "agent") => computer({ state: "running", control, lastActions });
    expect(agentCursor(running([clicked]))).toEqual({ x: 300, y: 200, id: "c", clicking: true });
    expect(agentCursor(running([clicked, typed, action("look")]))).toEqual({ x: 310, y: 260, id: "t", clicking: false });
    expect(agentCursor(running([clicked], "user"))).toBeNull();
    expect(agentCursor(running([clicked, { ...action("h"), by: "user", tool: "control" }]))).toBeNull();
  });
});
