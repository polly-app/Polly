// Pure: what the Computer pane shows and which buttons it offers for a given state, who is in
// control, and how a key press or a pointer position becomes input for the computer. No React,
// no network, so all of it is tested without a page.

import type { Computer, ComputerAction, InputMessage } from "./types";

export type PaneScreen = "offline" | "loading" | "no_key" | "none" | "starting" | "running" | "stopped" | "error";
export type PaneButton = "start" | "retry" | "settings" | "takeover" | "handback" | "stop" | "delete";

export type PaneModel = {
  screen: PaneScreen;
  /** The one next step, run by Enter. Null when there is nothing to press. */
  primary: PaneButton | null;
  /** Quieter buttons beside it. */
  secondary: PaneButton[];
  /** Whether the live view is on screen. */
  live: boolean;
  /** Whether the user's mouse and keyboard go to the computer. */
  driving: boolean;
};

/**
 * `link` is where the page stands with the backend: "demo" means there is none (a plain
 * browser), "connecting" that it has not answered yet.
 */
export function paneModel(computer: Computer | undefined, link: "demo" | "connecting" | "backend"): PaneModel {
  const none = { secondary: [], live: false, driving: false } satisfies Partial<PaneModel>;
  if (link === "demo") return { ...none, screen: "offline", primary: null };
  if (link === "connecting" || !computer) return { ...none, screen: "loading", primary: null };
  switch (computer.state) {
    case "running": {
      const driving = computer.control === "user";
      return { screen: "running", primary: driving ? "handback" : "takeover", secondary: ["stop", "delete"], live: true, driving };
    }
    case "starting":
      return { ...none, screen: "starting", primary: null };
    case "stopped":
      return { ...none, screen: "stopped", primary: computer.available ? "start" : "settings", secondary: computer.available ? ["delete"] : [] };
    case "error":
      return { ...none, screen: "error", primary: computer.available ? "retry" : "settings", secondary: computer.available ? ["delete"] : [] };
    default:
      return computer.available ? { ...none, screen: "none", primary: "start" } : { ...none, screen: "no_key", primary: "settings" };
  }
}

export const BUTTON_LABEL: Record<PaneButton, string> = {
  start: "Start computer",
  retry: "Try again",
  settings: "Open Settings",
  takeover: "Take over",
  handback: "Hand back",
  stop: "Stop",
  delete: "Delete",
};

/** "You are driving" or "Mika is driving". */
export const driverLabel = (control: Computer["control"], agentName: string): string => (control === "user" ? "You are driving" : `${agentName} is driving`);

/** One word for a computer's state, for chips and the status line. */
export function stateWord(computer: Computer | undefined): string {
  if (!computer || computer.state === "none") return "No computer";
  if (computer.state === "running") return computer.control === "user" ? "You're in control" : computer.loginAsk ? "Needs you" : "On";
  return { starting: "Starting", stopped: "Asleep", error: "Problem" }[computer.state];
}

/** How the network line reads. With no allow list the app says so (Requirement 5.1). */
export function networkLine(computer: Computer): string {
  if (computer.network === "default") return "Network: Daytona's default rules (no allow list is set).";
  const n = computer.allowDomains.length;
  return `Network: only ${n} allowed ${n === 1 ? "site" : "sites"}.`;
}

// --- The idle hand-back ------------------------------------------------------------------------

/** The countdown shows for the last part of the idle time only, so it stays quiet. */
export const COUNTDOWN_SHOWS_FOR = 60;

/**
 * Seconds until control returns to the agent, given when the user last did something (ms).
 * `show` is false until the last minute.
 */
export function idleCountdown(nowMs: number, lastInputMs: number, idleSeconds: number): { left: number; show: boolean } {
  const left = Math.max(0, Math.ceil(idleSeconds - (nowMs - lastInputMs) / 1000));
  return { left, show: left <= Math.min(COUNTDOWN_SHOWS_FOR, idleSeconds / 2) };
}

/** 1 -> "1 minute", 15 -> "15 minutes". */
export const minutes = (n: number): string => `${n} minute${n === 1 ? "" : "s"}`;

/** 75 -> "1:15". */
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// --- Actions list ------------------------------------------------------------------------------

/** "now", "40 s ago", "3 min ago", "2 h ago". */
export function ago(ts: number, nowMs: number): string {
  const s = Math.max(0, Math.round(nowMs / 1000 - ts));
  if (s < 5) return "now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/** The latest actions first, at most `limit`. */
export const latestActions = (actions: readonly ComputerAction[], limit = 12): ComputerAction[] => [...actions].slice(-limit).reverse();

/** Adds or updates one action in a list kept oldest first. */
export function upsertAction(actions: readonly ComputerAction[], action: ComputerAction, keep = 30): ComputerAction[] {
  const i = actions.findIndex((a) => a.id === action.id);
  const next = i < 0 ? [...actions, action] : actions.map((a, k) => (k === i ? action : a));
  return next.slice(-keep);
}

// --- Input -------------------------------------------------------------------------------------

/** A point in the live view (CSS pixels) as a point on the computer's screen. */
export function toScreen(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  screenW: number,
  screenH: number,
): { x: number; y: number } {
  const fx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
  const fy = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
  const clamp = (v: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(v)));
  return { x: clamp(fx * screenW, screenW), y: clamp(fy * screenH, screenH) };
}

export const pointerButton = (button: number): "left" | "right" | "middle" => (button === 2 ? "right" : button === 1 ? "middle" : "left");

/** Wheel movement in whole steps (about one notch each), never more than 10 at once. */
export function wheelSteps(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 40 : deltaMode === 2 ? deltaY * 400 : deltaY;
  if (px === 0) return 0;
  return Math.sign(px) * Math.min(10, Math.max(1, Math.round(Math.abs(px) / 100)));
}

export type KeyLike = { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; isComposing?: boolean };

const NAMED: Record<string, string> = {
  Enter: "enter",
  Backspace: "backspace",
  Tab: "tab",
  Escape: "escape",
  Delete: "delete",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
  " ": "space",
};

/** What a key press does while the user drives. */
export type KeyOutcome =
  | { do: "send"; input: InputMessage }
  /** Shift+Esc: the one key that stays with the tablet. */
  | { do: "handback" }
  /** Cmd+V: let the browser paste into the hidden field, which sends the text. */
  | { do: "paste" }
  | { do: "ignore" };

/**
 * A key press as input for the computer. Plain characters go as text (so the keyboard layout
 * and Shift are respected); named keys and combinations go as keys. Cmd is sent as Ctrl: the
 * computer is a Linux desktop.
 */
export function keyOutcome(e: KeyLike): KeyOutcome {
  if (e.isComposing || e.key === "Process" || e.key === "Dead" || e.key === "Unidentified") return { do: "ignore" };
  if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"].includes(e.key)) return { do: "ignore" };
  if (e.code === "Escape" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return { do: "handback" };
  const command = e.ctrlKey || e.metaKey;
  if (e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyV") return { do: "paste" };
  const modifiers = [command ? "ctrl" : "", e.altKey && command ? "alt" : "", e.shiftKey ? "shift" : ""].filter(Boolean);
  const named = NAMED[e.key] ?? (/^F\d{1,2}$/.test(e.key) ? e.key.toLowerCase() : "");
  if (named) {
    // Space with nothing held is just a character.
    if (named === "space" && !command) return { do: "send", input: { kind: "text", text: " " } };
    return { do: "send", input: { kind: "key", key: named, modifiers } };
  }
  if (command) {
    // The physical key, so Cmd+C is "c" on every layout.
    const letter = /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (e.key.length === 1 ? e.key.toLowerCase() : "");
    return letter ? { do: "send", input: { kind: "key", key: letter, modifiers } } : { do: "ignore" };
  }
  // One character (Option on a Mac may have turned it into another: send what was typed).
  return [...e.key].length === 1 ? { do: "send", input: { kind: "text", text: e.key } } : { do: "ignore" };
}

// --- Status, steps and the agent's cursor --------------------------------------------------------

/** An address as the bar shows it: no scheme, no trailing slash. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** The one line under the pane's title: who has the computer and where it is. */
export function statusLine(computer: Computer | undefined, name: string): string {
  if (!computer || computer.state !== "running") return "";
  const site = computer.page?.url ? shortUrl(computer.page.url).split("/")[0] : "";
  if (computer.control === "user") return computer.loginAsk ? `You're in control · ${name} waits` : "You're in control";
  if (computer.loginAsk) return `${name} is waiting for you`;
  return site ? `${name} is in the browser · ${site}` : `${name}'s computer is on`;
}

/** What a step was, for its icon. */
export type StepKind = "open" | "click" | "type" | "key" | "vault" | "shell" | "file" | "look" | "ask" | "you" | "screen";

export function stepKind(a: ComputerAction): StepKind {
  if (a.by === "user") return "you";
  const t = a.tool;
  if (t === "browser_open" || t === "browser_back" || t === "browser_tabs") return "open";
  if (t === "browser_click" || t === "desktop_click" || t === "browser_scroll" || t === "desktop_scroll") return "click";
  if (t === "browser_type" || t === "desktop_type") return "type";
  if (t === "browser_press" || t === "desktop_key") return "key";
  if (t === "vault_fill") return "vault";
  if (t === "computer_run") return "shell";
  if (t === "computer_read_file" || t === "computer_write_file") return "file";
  if (t === "ask_user_on_computer" || t === "request_login") return "ask";
  if (t.endsWith("screenshot")) return "screen";
  return "look";
}

/** Where the agent's cursor is: the latest point it acted on, while it holds the computer. */
export function agentCursor(computer: Computer | undefined): { x: number; y: number; id: string; clicking: boolean } | null {
  if (!computer || computer.state !== "running" || computer.control === "user") return null;
  for (let i = computer.lastActions.length - 1; i >= 0; i--) {
    const a = computer.lastActions[i];
    if (a.by === "user" && a.tool === "control") return null;
    if (a.by === "agent" && typeof a.x === "number" && typeof a.y === "number") {
      return { x: a.x, y: a.y, id: a.id, clicking: a.tool.endsWith("_click") && a.status !== "failed" };
    }
  }
  return null;
}

/** The reasons offered under "Couldn't do it". The user can also write their own. */
export const COULDNT_REASONS = ["It asked for a code on someone else's phone", "I don't have the password", "The site blocked access"] as const;
