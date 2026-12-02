// The hold-to-talk state machine: the reference the Swift `HotkeyState`
// (apps/macos/PollyCompanionCore) transcribes. Pure: an input with a time in ms in, outputs out.
// Both run the cases in apps/macos/PollyTests/Fixtures/hotkey_cases.json.
//
// Hold Control + Fn (nothing else) for 250 ms to talk; or Control + Option + Space (the second
// hotkey). Under 250 ms nothing happens and the microphone never starts. Any other key while
// held cancels. Three taps of Control toggle hands-free (a setting, off by default).

export type Modifier = "control" | "fn" | "shift" | "option" | "command";
export type HotkeyOutput = "mic.start" | "mic.stop" | "ptt.down" | "ptt.up" | "ptt.cancel" | "secure.lost" | "fill";

export type HotkeyInput =
  | { t: number; flags: Modifier[] }
  | { t: number; key: "down" | "up"; code: number; repeat?: boolean }
  | { t: number; tick: true }
  | { t: number; secureHold: true };

export type HotkeyConfig = {
  handsFree: boolean;
  /** The second hotkey: modifiers held exactly, plus one key. Null turns it off. */
  hotkey2: { code: number; flags: Modifier[] } | null;
  /** Private Intelligence: three Control taps within FILL_WINDOW_MS mean Fill, never hands-free. */
  privateMode?: boolean;
};

export const HOLD_MS = 250;
export const TAP_MAX_MS = 300;
export const TAP_WINDOW_MS = 1000;
export const FILL_WINDOW_MS = 600;
export const ESC = 53;
export const defaultConfig: HotkeyConfig = { handsFree: false, hotkey2: { code: 49, flags: ["control", "option"] } };

type Source = "fn" | "hotkey2";
export type Mode = "idle" | "pending" | "listening" | "handsFree" | "spent";

export type HotkeyState = {
  mode: Mode;
  source: Source;
  since: number;
  flags: Modifier[];
  tapStart: number | null;
  taps: number[];
  secureTold: boolean;
};

export const initialHotkey: HotkeyState = { mode: "idle", source: "fn", since: 0, flags: [], tapStart: null, taps: [], secureTold: false };

const same = (a: Modifier[], b: Modifier[]) => a.length === b.length && a.every((m) => b.includes(m));
const extras = (f: Modifier[], keep: Modifier[]) => f.some((m) => !keep.includes(m));

export function stepHotkey(s0: HotkeyState, input: HotkeyInput, config: HotkeyConfig = defaultConfig): { state: HotkeyState; out: HotkeyOutput[] } {
  const out: HotkeyOutput[] = [];
  let s: HotkeyState = { ...s0, taps: [...s0.taps] };
  const t = input.t;

  // Time passing: a hold that reached 250 ms starts the turn.
  if (s.mode === "pending" && t - s.since >= HOLD_MS) {
    s.mode = "listening";
    out.push("mic.start", "ptt.down");
  }
  const end = (cancel: boolean, next: Mode) => {
    if (s.mode === "listening" || s.mode === "handsFree") out.push(cancel ? "ptt.cancel" : "ptt.up", "mic.stop");
    s.mode = next;
  };
  const hk2 = config.hotkey2;
  const resetTaps = () => {
    s.tapStart = null;
    s.taps = [];
  };

  if ("flags" in input) {
    const f = input.flags;
    const prev = s.flags;
    s.flags = f;
    if (s.mode === "idle") {
      if (same(f, ["control", "fn"])) {
        s = { ...s, mode: "pending", source: "fn", since: t };
        resetTaps();
      } else if (config.privateMode) {
        if (tapFlags(s, f, prev, t, FILL_WINDOW_MS)) out.push("fill");
      } else if (config.handsFree && tapFlags(s, f, prev, t)) {
        s.mode = "handsFree";
        out.push("mic.start", "ptt.down");
      }
    } else if (s.mode === "pending" || s.mode === "listening") {
      const need: Modifier[] = s.source === "fn" ? ["control", "fn"] : (hk2?.flags ?? []);
      if (!same(f, need)) {
        if (extras(f, need)) end(true, s.mode === "pending" ? "idle" : "spent");
        else end(false, "idle");
      }
    } else if (s.mode === "handsFree") {
      if (tapFlags(s, f, prev, t)) end(false, "idle");
    } else if (f.length === 0) s.mode = "idle";
  } else if ("key" in input) {
    const isHk2 = hk2 !== null && input.code === hk2.code;
    if (input.key === "down") {
      if (s.mode === "idle") {
        resetTaps();
        if (isHk2 && !input.repeat && same(s.flags, hk2.flags)) s = { ...s, mode: "pending", source: "hotkey2", since: t };
      } else if (s.mode === "pending" || s.mode === "listening") {
        if (!(s.source === "hotkey2" && isHk2)) end(true, "spent");
      } else if (s.mode === "handsFree" && input.code === ESC) end(true, "idle");
    } else if ((s.mode === "pending" || s.mode === "listening") && s.source === "hotkey2" && isHk2) {
      end(false, "idle");
    }
  } else if ("secureHold" in input) {
    // The tap cannot see the keys while secure input is on; the monitor saw the hold by polling.
    if (s.mode === "idle" && !s.secureTold) {
      s.secureTold = true;
      out.push("secure.lost");
    }
  }
  return { state: s, out };
}

/** Counts Control taps. Returns true when the third one just finished. */
function tapFlags(s: HotkeyState, f: Modifier[], prev: Modifier[], t: number, window = TAP_WINDOW_MS): boolean {
  if (same(f, ["control"])) {
    s.tapStart = same(prev, []) ? t : null;
    return false;
  }
  if (f.length === 0 && s.tapStart !== null) {
    const quick = t - s.tapStart <= TAP_MAX_MS;
    s.tapStart = null;
    s.taps = quick ? [...s.taps.filter((x) => t - x <= window), t] : [];
    if (s.taps.length >= 3) {
      s.taps = [];
      return true;
    }
    return false;
  }
  s.tapStart = null;
  s.taps = [];
  return false;
}
