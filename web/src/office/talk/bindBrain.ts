// Ties an agent's brain to the conversation store: seated across from the user when the scene
// cuts, walking to the guest chair when called in, and let go (back to work) when it ends.

import type { AgentBrain } from "../interior/agentBehavior";
import { talkStore } from "./talkStore";

/** Follows the store for `agentId` until the returned function is called. */
export function bindBrain(agentId: string, brain: AgentBrain, onEnd?: () => void): () => void {
  let seq = -1;
  let engaged = false;
  const apply = () => {
    const s = talkStore.get();
    if (s.seq === seq) return;
    seq = s.seq;
    const on = s.agentId === agentId && s.phase === "on" && s.agent !== null;
    if (on) {
      brain.meetAt(s.agent!, s.arrival === "cut");
      engaged = true;
    } else if (engaged) {
      engaged = false;
      if (onEnd) onEnd();
      else brain.letGo();
    }
  };
  apply();
  return talkStore.subscribe(apply);
}

/** In the frame of a called-in agent's body: tells the store once it has sat down. */
export function reportArrival(agentId: string, brain: AgentBrain): void {
  const s = talkStore.get();
  if (s.phase === "on" && s.arrival === "walk" && !s.arrived && s.agentId === agentId && brain.settled) talkStore.arrived();
}

/** True while `agentId` is with the user (being seated, seated, or getting up after). */
export function inTalk(agentId: string): boolean {
  const s = talkStore.get();
  return s.agentId === agentId && s.phase !== "off";
}
