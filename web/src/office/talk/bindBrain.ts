// Ties an agent's brain to the conversation store: seated across from the user when the scene
// cuts, put beside the guest chair in a puff of dust when called in (it sits down from there), and
// let go (back to work) when it ends.

import { prefersReducedMotion } from "../agents/tabletFocus";
import type { AgentBrain } from "../interior/agentBehavior";
import { floorY } from "../interior/dimensions";
import { frameLot, localToWorld } from "../interior/hqFrame";
import { mapUi } from "../map/mapUi";
import { talkStore } from "./talkStore";

export type BindOptions = {
  /** Called when the conversation is over, instead of letting the brain go back to work. */
  onEnd?: () => void;
  /** The body was on screen where it stood: a called-in agent leaves a puff there as well. */
  seen?: boolean;
};

/** A puff of the teleport's dust at a point of the HQ's frame on `level`. */
function puff(level: number, x: number, z: number, kind: "leave" | "land") {
  const [wx, wz] = localToWorld(x, z);
  mapUi.burst({ x: wx, y: floorY(level, frameLot().baseY), z: wz }, kind);
}

/** Follows the store for `agentId` until the returned function is called. */
export function bindBrain(agentId: string, brain: AgentBrain, options: BindOptions = {}): () => void {
  let seq = -1;
  let engaged = false;
  const apply = () => {
    const s = talkStore.get();
    if (s.seq === seq) return;
    seq = s.seq;
    const on = s.agentId === agentId && s.phase === "on" && s.agent !== null;
    if (on && !engaged) {
      engaged = true;
      if (s.arrival === "call") {
        // Called to the desk: gone from where it was, there beside the chair, as the user teleports.
        const from = { x: brain.pose.x, z: brain.pose.z };
        const at = brain.appearBeside(s.agent!);
        if (!prefersReducedMotion()) {
          if (options.seen) puff(s.level, from.x, from.z, "leave");
          if (at) puff(s.level, at[0], at[1], "land");
        }
      } else brain.meetAt(s.agent!, true);
    } else if (!on && engaged) {
      engaged = false;
      if (options.onEnd) options.onEnd();
      else brain.letGo();
    }
  };
  apply();
  return talkStore.subscribe(apply);
}

/** In the frame of a called-in agent's body: tells the store once it has sat down. */
export function reportArrival(agentId: string, brain: AgentBrain): void {
  const s = talkStore.get();
  if (s.phase === "on" && s.arrival === "call" && !s.arrived && s.agentId === agentId && brain.settled) talkStore.arrived();
}

/** True while `agentId` is with the user (being seated, seated, or getting up after). */
export function inTalk(agentId: string): boolean {
  const s = talkStore.get();
  return s.agentId === agentId && s.phase !== "off";
}
