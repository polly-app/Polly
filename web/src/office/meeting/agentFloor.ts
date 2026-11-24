// The agent floor on every page (spec meeting-agent-voice): hold T while seated (or hold the agent
// button in the meeting panel), talk, let go.
//
//   press     the room's `agent-floor-claim`, unless someone else holds it (the HUD says who) or
//             the agent cannot take it (no voice, "Who can ask"); the mic is readied in the press
//   granted   my mic is live in the room (unmuted if I was muted), whatever my mute says
//   let go    `agent-floor-release`; the mic goes back to what it was
//
// The room lets go for me when I leave the hall or the office, or after 60 s. A key released
// while the window is away (blur, a hidden page) lets go too.

import { presence } from "../multiplayer/session";
import { holdMic, prepareMic } from "../voice/lkSession";
import { agentRoom } from "./agentStore";
import { meetingApi } from "./meetingApi";
import { voiceHint } from "./agentRules";
import { meetingStore } from "./meetingStore";

/** I am holding (the key or the button is down), whether or not the room has granted it yet. */
let holding = false;

const me = (): string | null => presence.get().selfId;

/** Whether pressing now would ask the room for the floor. */
function mayClaim(): boolean {
  const view = meetingStore.get().view;
  const room = agentRoom.get();
  const hint = voiceHint({ view, me: me(), seated: meetingStore.get().phase === "seated", floor: room.floor, heldSince: null, now: Date.now(), nameOf: () => "" });
  return !!hint && (hint.kind === "ready" || hint.kind === "speaking" || hint.kind === "thinking" || hint.kind === "holding");
}

/** The key or the button went down. Call it straight from the event: it may ask for the mic. */
export function holdToAsk(): void {
  if (holding || !mayClaim()) return;
  holding = true;
  // The first time, the mic is asked for here (the press is the gesture); once it is ready, a
  // floor already granted opens it.
  void prepareMic().then((ok) => {
    if (ok && holding && agentRoom.get().floor === me()) void holdMic(true);
  });
  meetingApi.claimFloor();
}

/** The key or the button came up (or the window lost the key). */
export function letGo(): void {
  if (!holding) return;
  holding = false;
  if (agentRoom.get().floor === me()) meetingApi.releaseFloor();
  void holdMic(false);
}

export const isHolding = (): boolean => holding;

let started = false;
/** Follows the room's floor: my mic is held open while it is mine. Safe to call more than once. */
export function startAgentFloor(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  let was: string | null = null;
  agentRoom.subscribe(() => {
    const floor = agentRoom.get().floor;
    if (floor === was) return;
    was = floor;
    const mine = floor !== null && floor === me();
    // Granted after I let go (a quick tap): give it back at once.
    if (mine && !holding) meetingApi.releaseFloor();
    void holdMic(mine && holding);
  });
  // Standing up or the meeting ending lets go.
  meetingStore.subscribe(() => {
    if (holding && meetingStore.get().phase !== "seated") letGo();
  });
  addEventListener("blur", letGo);
  document.addEventListener("visibilitychange", () => document.hidden && letGo());
}
