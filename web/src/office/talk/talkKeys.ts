// The talk keys, asked first by the tablet's key handler (hub/Hub.tsx):
//   E     talk to the person the hint names, or sit down at the desk
//   Esc   end the conversation (from the tablet beside the person too), or get up from the desk
//   Tab   while sitting with someone: ends it (the tablet goes down with it)
// Returns true when the key was ours (the caller stops it there).

import { hubUi } from "../hub/hubUi";
import { modeStore } from "../explore/mode";
import { callUi } from "./callUi";
import { stepBack, talkTo } from "./talkActions";
import { talkHint } from "./talkHint";
import { talkStore } from "./talkStore";

export function talkKey(e: KeyboardEvent, editable: boolean): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const ui = hubUi.get();
  const s = talkStore.get();
  const take = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  };

  // Beside the person: Esc and Tab end the conversation, even from the message box.
  if (ui.open && ui.layout === "talk" && s.phase !== "off") {
    if (e.code === "Escape" || e.code === "Tab") {
      stepBack();
      return take();
    }
    return false;
  }
  if (ui.open || editable) return false;

  // The call list at the desk takes its own Esc.
  if (callUi.get().open) {
    if (e.code === "Escape") {
      callUi.close();
      return take();
    }
    return false;
  }

  if (e.code === "Escape" && (s.phase === "in" || s.phase === "on" || (s.desk && s.phase === "off"))) {
    stepBack();
    return take();
  }
  if (e.code !== "KeyE" || e.repeat || modeStore.get() !== "explore") return false;
  if (s.phase !== "off" || s.desk) return false;
  const h = talkHint.get();
  if (h?.kind === "agent") {
    talkTo(h.agentId);
    return take();
  }
  if (h?.kind === "desk") {
    talkStore.sitAtDesk();
    return take();
  }
  return false;
}
