// What the tablet's keys and buttons do, in one place.

import { MathUtils } from "three";
import type { Approval } from "./contract";
import { isVaultAskId } from "../vault/types";
import type { HubKeyAction } from "./hubKeys";
import { hubStore } from "./hubStore";
import { chiefOf } from "./hubState";
import { hubUi } from "./hubUi";
import { nearAgent } from "./voice/nearAgent";
import { voiceStore } from "./voice/voiceStore";
import { pickVoiceTarget } from "./voice/voiceTarget";

const { clamp } = MathUtils;

/** The request the keyboard selection is on, or undefined when the list is empty. */
export function selectedNeed(approvals: readonly Approval[], index: number): Approval | undefined {
  return approvals[clamp(index, 0, Math.max(approvals.length - 1, 0))];
}

/** Who T (and the pill) would talk to right now. */
export function voiceTarget(): string | null {
  const ui = hubUi.get();
  const { agents } = hubStore.get().data;
  return pickVoiceTarget({ open: ui.open, tab: ui.tab, chatAgentId: ui.chatAgentId, chiefId: chiefOf(agents)?.id ?? null, nearAgentId: nearAgent.id });
}

export function perform(action: HubKeyAction): void {
  const ui = hubUi.get();
  const { approvals } = hubStore.get().data;
  switch (action.kind) {
    case "open":
      return hubUi.open();
    case "close":
      return hubUi.close();
    case "back":
      return hubUi.back();
    case "tab":
      return hubUi.setTab(action.tab);
    case "talk":
      return voiceStore.toggle(voiceTarget());
    case "need":
      return hubUi.selectNeed(clamp(ui.needsIndex + action.move, 0, Math.max(approvals.length - 1, 0)));
    case "option": {
      const need = selectedNeed(approvals, ui.needsIndex);
      if (need) hubUi.selectNeed(ui.needsIndex, clamp(ui.optionIndex + action.move, 0, Math.max(need.options.length - 1, 0)));
      return;
    }
    case "pick": {
      const need = selectedNeed(approvals, ui.needsIndex);
      if (!need || need.kind === "question") return;
      const option = action.which === "focused" ? need.options[ui.optionIndex] : need.options.find((o) => o.kind === action.which);
      // A key request is answered in its own field: "Add key" without the key does nothing.
      if (isVaultAskId(need.id) && option?.kind !== "deny") return;
      if (option) void hubStore.resolve(need.id, option.id);
      hubUi.selectNeed(ui.needsIndex, 0);
      return;
    }
  }
}
