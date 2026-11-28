// When the chat offers "Save as a skill" under a finished piece of work: the agent's last turn
// took many steps (a method worth keeping), it is over, and no skill came of it already.

import type { ChatItem } from "../hub/chat/chatModel";

/** Tool steps in one turn before the offer shows. */
export const OFFER_STEPS = 8;

/** What the user's click sends the agent. */
export const OFFER_MESSAGE =
  "Save how you just did this as a skill (save_skill), so you or another agent can do it the same way next time. Keep the steps general, and leave out anything personal or secret.";

/** The id of the user message that started the last turn, when that turn earns the offer; else "". */
export function skillOffer(items: readonly ChatItem[], busy: boolean): string {
  if (busy) return "";
  let steps = 0;
  let replied = false;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "message") {
      if (it.message.role === "user") {
        // The offer's own message started this turn: never offer again for it.
        if (it.message.text === OFFER_MESSAGE) return "";
        return replied && steps >= OFFER_STEPS ? it.message.id : "";
      }
      if (it.message.streaming) return "";
      replied = true;
      continue;
    }
    const a = it.activity;
    if (a.kind === "card" && a.card?.type === "skill") return "";
    if (a.kind === "tool") {
      if (/polly-skills|save_skill/.test(a.title)) return "";
      if (a.status === "running" || a.status === "pending") return "";
      steps += 1;
    }
  }
  return "";
}
