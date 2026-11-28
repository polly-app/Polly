// The macOS permissions the notch companion needs, as the Mac app reports them. The page asks with
// `companion.permissions.get`; the app answers `companion.permissions` with one state per kind, and
// sends it again when Polly comes back to the front (the user may have just been in System
// Settings) and for a minute after a request. Outside the app (a browser, the demo) there is no
// answer and the list says so. Pure helpers are exported for the tests.

import { useSyncExternalStore } from "react";
import { isNative, send, subscribe, type BridgeMessage } from "../../shared/bridge";

export type PermKind = "microphone" | "inputMonitoring" | "accessibility" | "screenRecording";
/** "ask": never asked, the system prompt will show. "settings": refused or asked before, only System Settings can change it. */
export type PermState = "granted" | "ask" | "settings";
export type MacPerms = Record<PermKind, PermState>;

export type PermInfo = {
  kind: PermKind;
  name: string;
  /** What it lets Polly do. */
  does: string;
  /** What stops working without it. */
  without: string;
  /** Needed to use the companion at all. */
  required: boolean;
  /** A note shown while it is not granted. */
  note?: string;
};

export const PERMISSIONS: readonly PermInfo[] = [
  {
    kind: "microphone",
    name: "Microphone",
    does: "Hears you while you hold Control + Fn. Never at any other time.",
    without: "Polly can't hear you.",
    required: true,
  },
  {
    kind: "inputMonitoring",
    name: "Input Monitoring",
    does: "Sees the hotkey, and only the hotkey, from any app.",
    without: "Holding Control + Fn does nothing.",
    required: true,
  },
  {
    kind: "accessibility",
    name: "Accessibility",
    does: "Reads the app you're in, points at its buttons, and clicks or types when you let it.",
    without: "Polly can't guide you or use your Mac.",
    required: false,
  },
  {
    kind: "screenRecording",
    name: "Screen Recording",
    does: "Takes a screenshot when it needs to see what you see.",
    without: "Polly reads window text only.",
    required: false,
    note: "macOS may ask you to quit and reopen Polly after this one.",
  },
];

const KINDS = PERMISSIONS.map((p) => p.kind);
const STATES: readonly PermState[] = ["granted", "ask", "settings"];

/** The app's `companion.permissions` message as a state per kind, or null when it isn't one. */
export function parsePerms(msg: BridgeMessage): MacPerms | null {
  if (msg.type !== "companion.permissions" || typeof msg.state !== "object" || !msg.state) return null;
  const raw = msg.state as Record<string, unknown>;
  const out = {} as MacPerms;
  for (const k of KINDS) {
    const v = raw[k];
    out[k] = STATES.includes(v as PermState) ? (v as PermState) : "ask";
  }
  return out;
}

export const missing = (perms: MacPerms, only?: "required"): PermInfo[] =>
  PERMISSIONS.filter((p) => perms[p.kind] !== "granted" && (!only || p.required));

/** One line for the Settings list and the setup's preview. */
export function permsLine(perms: MacPerms | null): string {
  if (!perms) return "On your Mac";
  const n = PERMISSIONS.length - missing(perms).length;
  return n === PERMISSIONS.length ? "All allowed" : `${n} of ${PERMISSIONS.length} allowed`;
}

/** What the button on a row says. */
export const askLabel = (state: PermState): string => (state === "settings" ? "Open Settings" : "Allow");

// --- The store ------------------------------------------------------------------------------

type View = { native: boolean; perms: MacPerms | null; asking: PermKind | null };

let view: View = { native: false, perms: null, asking: null };
const listeners = new Set<() => void>();
let users = 0;
let stop: (() => void) | null = null;

const emit = (next: Partial<View>) => {
  view = { ...view, ...next };
  listeners.forEach((l) => l());
};

function start() {
  const native = isNative();
  emit({ native });
  if (!native) return () => {};
  const off = subscribe((m) => {
    const perms = parsePerms(m);
    if (perms) emit({ perms, asking: view.asking && perms[view.asking] === "granted" ? null : view.asking });
  });
  const ask = () => send({ type: "companion.permissions.get" });
  const onVisible = () => document.visibilityState === "visible" && ask();
  window.addEventListener("focus", ask);
  document.addEventListener("visibilitychange", onVisible);
  ask();
  return () => {
    off();
    window.removeEventListener("focus", ask);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export const macPermissions = {
  subscribe(l: () => void) {
    listeners.add(l);
    if (users++ === 0) stop = start();
    return () => {
      listeners.delete(l);
      if (--users === 0) {
        stop?.();
        stop = null;
      }
    };
  },
  get: () => view,
  /** Shows the system prompt the first time, System Settings after that. */
  request(kind: PermKind) {
    if (!view.native) return;
    emit({ asking: kind });
    send({ type: "companion.permissions.request", kind });
    // The button reads "Waiting…" while macOS's prompt or System Settings comes up, not longer.
    setTimeout(() => view.asking === kind && emit({ asking: null }), 4000);
  },
  refresh() {
    if (view.native) send({ type: "companion.permissions.get" });
  },
};

export function useMacPermissions(): View {
  return useSyncExternalStore(macPermissions.subscribe, macPermissions.get, macPermissions.get);
}
