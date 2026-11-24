// The hall screens' keys (spec meeting-screens), asked first by the meeting's window listener
// (seatKeys.ts, ahead of the tablet's), only while the tablet is closed and no text field has focus:
//
//   full view open   Esc closes it; 1 to 4 show that screen instead (when it shows something)
//   menu open        Up and Down pick a row, Enter runs it, 1 to 4 on Move move there, Esc or F close
//   at a screen      F opens its menu
//
// Enter is a user gesture, so Share from the keyboard can still capture the screen.

import type { ScreenNumber } from "../../shared/net";
import { meetingStore } from "./meetingStore";
import { closeFullView, closeScreenMenu, menuItems, openFullView, openScreenMenu, runMenuItem } from "./screenActions";
import { screenUi } from "./screenUi";

const digit = (code: string): ScreenNumber | null => {
  const d = /^Digit([1-4])$/.exec(code);
  return d ? (Number(d[1]) as ScreenNumber) : null;
};

/** True when the key was the screens'. */
export function screenKey(e: KeyboardEvent): boolean {
  const ui = screenUi.get();
  if (ui.full !== null) {
    if (e.code === "Escape") {
      if (!e.repeat) closeFullView();
      return true;
    }
    const n = digit(e.code);
    if (n) {
      if (!e.repeat && meetingStore.get().view?.screens[n - 1].kind !== "empty") openFullView(n);
      return true;
    }
    if (e.code === "Digit0") {
      if (!e.repeat) closeFullView();
      return true;
    }
    return false;
  }
  if (ui.menu !== null) {
    const n = ui.menu;
    const items = menuItems(n);
    if (e.code === "Escape" || e.code === "KeyF") {
      if (!e.repeat) closeScreenMenu();
      return true;
    }
    if (e.code === "ArrowDown" || e.code === "ArrowUp") {
      const step = e.code === "ArrowDown" ? 1 : -1;
      let row = ui.row;
      for (let i = 0; i < items.length; i++) {
        row = (row + step + items.length) % items.length;
        if (items[row].enabled) break;
      }
      screenUi.set({ row });
      return true;
    }
    if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") {
      const item = items[ui.row];
      if (!e.repeat && item && item.id !== "move") runMenuItem(n, item);
      return true;
    }
    const to = digit(e.code);
    if (to && items[ui.row]?.id === "move") {
      if (!e.repeat) runMenuItem(n, items[ui.row], to);
      return true;
    }
    return false;
  }
  if (e.code === "KeyF" && ui.near !== null) {
    if (!e.repeat) openScreenMenu(ui.near);
    return true;
  }
  return false;
}
