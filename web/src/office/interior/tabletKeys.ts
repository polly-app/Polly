// Keyboard shortcuts of the tablet, matched by `KeyboardEvent.code`: the digits 0 to 9 select the
// floor whose button shows that number, `KeyP` the CEO office, `KeyF` the Amenity floor (when it is listed),
// `KeyM` the Meeting floor, `Enter` the focused entry and `Escape` closes. Pure: no React, Three.js or DOM imports.

import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL, SPECIAL_KEY } from "./specialFloors";
import type { TabletEntry } from "./tabletEntries";

/** The part of a `KeyboardEvent` the handler reads. */
export type KeyEventLike = {
  code: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** For `Enter`: the level of the entry that has focus, or null when none has. */
  focusedLevel?: number | null;
};

export type TabletAction = { kind: "select"; level: number } | { kind: "close" };

/** `action` is what to do. `handled` is true when the caller must call `preventDefault`. */
export type TabletKeyResult = { action: TabletAction | null; handled: boolean };

const NONE: TabletKeyResult = { action: null, handled: false };
const DIGIT = /^(?:Digit|Numpad)([0-9])$/;

const hasModifier = (ev: KeyEventLike): boolean => !!(ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey);

/**
 * What a key press does while the tablet is open. Floor keys and digits need no modifier. Nothing
 * is handled while an editable element has focus. An unlisted `KeyF` is not handled, so the key
 * keeps whatever it did before.
 */
export function tabletKey(ev: KeyEventLike, entries: readonly TabletEntry[], editableFocus: boolean): TabletKeyResult {
  if (editableFocus) return NONE;
  const has = (level: number) => entries.some((e) => e.level === level);
  const select = (level: number): TabletKeyResult => ({ action: { kind: "select", level }, handled: true });

  if (ev.code === "Escape") return { action: { kind: "close" }, handled: true };
  if (ev.code === "Enter" || ev.code === "NumpadEnter") {
    const level = ev.focusedLevel;
    return typeof level === "number" && has(level) ? select(level) : NONE;
  }
  if (hasModifier(ev)) return NONE;

  if (ev.code === SPECIAL_KEY[CEO_LEVEL]) return has(CEO_LEVEL) ? select(CEO_LEVEL) : NONE;
  if (ev.code === SPECIAL_KEY[AMENITY_LEVEL]) return has(AMENITY_LEVEL) ? select(AMENITY_LEVEL) : NONE;
  if (ev.code === SPECIAL_KEY[MEETING_LEVEL]) return has(MEETING_LEVEL) ? select(MEETING_LEVEL) : NONE;

  const digit = DIGIT.exec(ev.code);
  if (digit) {
    const entry = entries.find((e) => e.key === digit[1]);
    return entry ? select(entry.level) : NONE;
  }
  return NONE;
}
