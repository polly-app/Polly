// The one function the tablet's key handler calls for the map's keys (see hub/Hub.tsx). It
// returns true when the key was the map's, and then nothing else sees the key.

import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { type MapKeyAction, mapKey } from "./mapKeys";
import { mapNav } from "./mapNav";
import { mapUi } from "./mapUi";
import { goToNextNeed, openNeed } from "./nextNeedAction";

/** The arrival prompt's ask, when it is on screen; else null. */
function promptNeed() {
  const prompt = mapUi.get().prompt;
  if (!prompt || hubUi.get().open) return null;
  return hubStore.get().data.approvals.find((a) => a.id === prompt.approvalId) ?? null;
}

/** Enter belongs to a focused button or link: it presses that, not the prompt. */
function onControl(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLElement && !!el.closest("button, a, [role='button']") && !el.closest(".map-prompt");
}

function perform(action: MapKeyAction): void {
  switch (action.kind) {
    case "next_need":
      return void goToNextNeed();
    case "open_map":
      mapUi.warmUp();
      return hubUi.open("map");
    case "close_map":
      return hubUi.close();
    case "move":
    case "go":
      return mapNav.handle(action);
    case "prompt_open": {
      const need = promptNeed();
      if (need) openNeed(need.id);
      return;
    }
    case "prompt_allow":
    case "prompt_deny": {
      const need = promptNeed();
      const option = need?.options.find((o) => o.kind === (action.kind === "prompt_allow" ? "allow" : "deny"));
      if (need && option) void hubStore.resolve(need.id, option.id);
      return;
    }
  }
}

/** Handles a key press if it is one of the map's. `editable`: the focus is in a text field. */
export function mapKeyDown(e: KeyboardEvent, editable: boolean): boolean {
  const ui = hubUi.get();
  const need = promptNeed();
  const action = mapKey({
    code: e.code,
    modified: e.metaKey || e.ctrlKey || e.altKey,
    editable,
    open: ui.open,
    onMap: ui.open && ui.tab === "map",
    prompt: need ? (need.kind === "question" ? "question" : "approval") : null,
  });
  if (!action) return false;
  if (action.kind === "prompt_open" && onControl()) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  // Holding a key repeats only for moving between dots.
  if (!e.repeat || action.kind === "move") perform(action);
  return true;
}
