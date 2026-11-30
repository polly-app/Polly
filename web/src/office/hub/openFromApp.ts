// A chat the Mac app asks the office to open (`office.openChat`): the notch's office card, where
// the user handed work over, points at whoever has it now. `chief` opens the Chief's tab,
// `teamId` a team's group chat, `agentId` that agent's chat (the Chief's id opens its tab).

import { subscribe as onBridge, type BridgeMessage } from "../../shared/bridge";
import { hubUi } from "./hubUi";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Opens the chat a message names. Returns whether it named one. */
export function openFromApp(msg: BridgeMessage, isChief: (agentId: string) => boolean): boolean {
  if (msg.type !== "office.openChat") return false;
  if (typeof msg.teamId === "string" && ID.test(msg.teamId)) {
    hubUi.openTeam(msg.teamId);
    return true;
  }
  if (typeof msg.agentId === "string" && ID.test(msg.agentId)) {
    hubUi.openChat(msg.agentId, isChief(msg.agentId));
    return true;
  }
  if (msg.chief === true) {
    hubUi.openChat("", true);
    return true;
  }
  return false;
}

onBridge((msg) => {
  // Lazy, so this file can load before the hub's store does.
  void import("./hubStore").then(({ hubStore }) => openFromApp(msg, (id) => hubStore.get().data.agents.some((a) => a.id === id && a.role === "chief")));
});
