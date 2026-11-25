// What a key press means for the tablet. Pure, so it can be tested without a page. Keys are
// matched by physical position (`KeyboardEvent.code`), like the rest of the office.

import { HUB_TABS, type HubTab } from "./hubUi";

export type HubKeyInput = {
  code: string;
  /** Cmd or Ctrl is down: never ours. */
  modified: boolean;
  /** Option is down. Only Option+number is ours: it switches tabs even from a text field. */
  alt: boolean;
  /** The focus is in a text field. */
  editable: boolean;
  open: boolean;
  tab: HubTab;
  /** An agent's chat is open over the People tab. */
  chatOpen: boolean;
  nearDesk: boolean;
  /**
   * Seated at a meeting table (spec meeting-agent-voice): T is hold-to-ask there (meeting/seatKeys.ts),
   * so the talk toggle never fires.
   */
  inMeetingSeat?: boolean;
};

export type HubKeyAction =
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "back" }
  | { kind: "tab"; tab: HubTab }
  | { kind: "talk" }
  | { kind: "need"; move: -1 | 1 }
  | { kind: "option"; move: -1 | 1 }
  | { kind: "pick"; which: "allow" | "deny" | "focused" };

/** `action` is what to do; `handled` says the browser's own handling of the key must be stopped. */
export function hubKey(i: HubKeyInput): { handled: boolean; action: HubKeyAction | null } {
  const none = { handled: false, action: null };
  const act = (action: HubKeyAction) => ({ handled: true, action });
  if (i.modified) return none;
  const digit = /^Digit([0-9])$/.exec(i.code);
  // 1 upward are the sidebar's tabs in order, 0 a tenth; a digit past the last tab does nothing.
  const tabAt = (d: string): HubTab | undefined => HUB_TABS[(Number(d) + 9) % 10];
  const digitTab = digit ? tabAt(digit[1]) : undefined;
  if (i.alt) return i.open && digitTab ? act({ kind: "tab", tab: digitTab }) : none;
  if (i.code === "KeyT" && i.inMeetingSeat) return none;

  if (!i.open) {
    if (i.editable) return none;
    if (i.code === "Tab") return act({ kind: "open" });
    if (i.code === "KeyE" && i.nearDesk) return act({ kind: "open" });
    if (i.code === "KeyT") return act({ kind: "talk" });
    return none;
  }

  if (i.code === "Escape") return act(i.chatOpen ? { kind: "back" } : { kind: "close" });
  if (i.code === "Tab") return act({ kind: "close" });

  if (i.tab === "needs") {
    // Up and down also work from the answer box of a question, so the keyboard never gets stuck in it.
    if (i.code === "ArrowDown") return act({ kind: "need", move: 1 });
    if (i.code === "ArrowUp") return act({ kind: "need", move: -1 });
    if (!i.editable) {
      if (i.code === "ArrowRight") return act({ kind: "option", move: 1 });
      if (i.code === "ArrowLeft") return act({ kind: "option", move: -1 });
      if (i.code === "KeyA" || i.code === "KeyY") return act({ kind: "pick", which: "allow" });
      if (i.code === "KeyD" || i.code === "KeyN") return act({ kind: "pick", which: "deny" });
      if (i.code === "Enter" || i.code === "NumpadEnter") return act({ kind: "pick", which: "focused" });
    }
  }

  if (i.editable) return none;
  if (i.code === "KeyT") return act({ kind: "talk" });
  if (digitTab) return act({ kind: "tab", tab: digitTab });
  return none;
}
