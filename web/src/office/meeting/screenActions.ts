// What the F menu's rows do, shared by clicks (ScreenMenu.tsx) and keys (screenKeys.ts). Share runs
// straight from the click or key, so the capture keeps the user gesture.

import type { ScreenNumber } from "../../shared/net";
import { armMouseLook, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { hubUi } from "../hub/hubUi";
import { presence } from "../multiplayer/session";
import { meetingApi } from "./meetingApi";
import { meetingStore } from "./meetingStore";
import { type MenuItem, screenMenu } from "./screenRules";
import { screenUi } from "./screenUi";
import { shareToScreen, stopScreenShare } from "./shareToScreen";
import { canShareScreen } from "../voice/lkSession";
import { meetingBackend } from "./meetingBackend";
import { showAgentScreen } from "./stillShot";

export const nameOf = (id: string): string => (id === presence.get().selfId ? "You" : (presence.get().people.find((p) => p.id === id)?.name ?? "Someone"));

/** The menu's rows for screen `n` now. */
export const menuItems = (n: ScreenNumber): MenuItem[] => screenMenu(meetingStore.get().view, presence.get().selfId, n, nameOf, canShareScreen(), meetingBackend.get().record?.canSee ?? null);

/** Opens the F menu at `n`, with the mouse free to click it. */
export function openScreenMenu(n: ScreenNumber): void {
  releaseMouse(true);
  const row = menuItems(n).findIndex((i) => i.enabled);
  screenUi.set({ menu: n, row: Math.max(row, 0) });
}

/** Closes the menu; standing in the world, mouse look comes back on the next click. */
export function closeScreenMenu(): void {
  screenUi.closeMenu();
  if (meetingStore.get().phase === "off" && screenUi.get().full === null && modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
}

/** Opens the full view of `n`. */
export function openFullView(n: ScreenNumber): void {
  releaseMouse(true);
  screenUi.openFull(n);
}

export function closeFullView(): void {
  screenUi.closeFull();
  if (meetingStore.get().phase === "off" && modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
}

/** Runs a row. `to` is the screen a Move goes to. */
export function runMenuItem(n: ScreenNumber, item: MenuItem, to?: ScreenNumber): void {
  if (!item.enabled) return;
  switch (item.id) {
    case "share":
      screenUi.closeMenu();
      shareToScreen(n);
      return;
    case "stop":
      stopScreenShare();
      closeScreenMenu();
      return;
    case "full":
      openFullView(n);
      return;
    case "clear":
      meetingApi.clearScreen(n);
      closeScreenMenu();
      return;
    case "show":
      closeScreenMenu();
      void showAgentScreen(n);
      return;
    case "move":
      if (!to || to === n) return;
      meetingApi.moveScreen(n, to);
      closeScreenMenu();
  }
}
