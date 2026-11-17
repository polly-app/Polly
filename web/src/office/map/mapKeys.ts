// What a key press means for the map. Pure, like hub/hubKeys.ts, and matched by physical
// position (`KeyboardEvent.code`). The tablet's key handler asks this first; whatever it does not
// handle goes on to `hubKey` and the world as before.
//
//   G        go to whoever needs you next (tablet open or closed)
//   M        open the tablet on the Map tab; on the Map tab, close the tablet
//   arrows   on the Map tab: move between dots and floors
//   Enter    on the Map tab: go to the focused dot or place
//   Y, N     while the arrival prompt shows and the tablet is closed: allow, deny
//   Enter    while the arrival prompt shows and the tablet is closed: open it in Needs you

/** The key that goes to whoever needs the user next, and the key that opens the map. */
export const NEXT_NEED_CODE = "KeyG";
export const MAP_CODE = "KeyM";
/** What the keys are called on screen. */
export const NEXT_NEED_KEY = "G";
export const MAP_KEY = "M";

export type MapKeyInput = {
  code: string;
  /** Cmd, Ctrl or Option is down: never ours. */
  modified: boolean;
  /** The focus is in a text field. */
  editable: boolean;
  /** The tablet is open. */
  open: boolean;
  /** The tablet is open on the Map tab. */
  onMap: boolean;
  /** The arrival prompt is on screen: "approval" can be answered with a key, "question" needs typing. */
  prompt: "approval" | "question" | null;
};

export type MapKeyAction =
  | { kind: "next_need" }
  | { kind: "open_map" }
  | { kind: "close_map" }
  | { kind: "move"; dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  | { kind: "go" }
  | { kind: "prompt_allow" }
  | { kind: "prompt_deny" }
  | { kind: "prompt_open" };

const MOVES: Record<string, { dx: -1 | 0 | 1; dy: -1 | 0 | 1 }> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
};

/** The map's action for a key press, or null when the key is not the map's. */
export function mapKey(i: MapKeyInput): MapKeyAction | null {
  // Never while typing, never with a modifier.
  if (i.modified || i.editable) return null;
  if (i.code === NEXT_NEED_CODE) return { kind: "next_need" };
  if (i.code === MAP_CODE) return i.onMap ? { kind: "close_map" } : { kind: "open_map" };
  if (i.onMap) {
    const move = MOVES[i.code];
    if (move) return { kind: "move", ...move };
    if (i.code === "Enter" || i.code === "NumpadEnter") return { kind: "go" };
    return null;
  }
  // The prompt's keys only out in the world: inside the tablet, Needs you has its own.
  if (!i.open && i.prompt) {
    if (i.code === "Enter" || i.code === "NumpadEnter") return { kind: "prompt_open" };
    if (i.prompt === "approval") {
      if (i.code === "KeyY") return { kind: "prompt_allow" };
      if (i.code === "KeyN") return { kind: "prompt_deny" };
    }
  }
  return null;
}
