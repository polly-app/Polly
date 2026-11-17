// What this stage adds to the top-floor office: the Chief of Staff at the assistant's desk and the
// tablet on the user's desk. Mounted by `interior/Interior.tsx` on level 27, in HQ-local
// coordinates with y up from the floor of the level's parent group.
//
// The Chief shows its state through body language: seated while idle or working, on its feet and
// talking while a reply streams or a voice conversation runs, standing and waving when it needs
// the user.

import { useFrame } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useRef } from "react";
import type { Group } from "three";
import { HARNESS_COLORS, type Harness } from "../../characters/appearance";
import { Character } from "../../characters/Character";
import type { ClipName } from "../../characters/catalog";
import { playerPose } from "../../explore/Explorer";
import { floorY } from "../../interior/dimensions";
import { worldToLocal } from "../../interior/hqFrame";
import { CEO_LEVEL } from "../../interior/specialFloors";
import type { Theme } from "../../interior/themes";
import "../../interior/agents.css";
import { useAgentAvatars } from "../avatars";
import type { Agent } from "../contract";
import { chiefOf, STATE_LABEL } from "../hubState";
import { useHub } from "../hubStore";
import { useVoice } from "../voice/voiceStore";
import { CHIEF_SEAT, CHIEF_STAND } from "./chiefSeat";
import { DeskTablet } from "./DeskTablet";

/** The seat height the sit clip was made for; and how far it leans the body back (see InteriorAgents). */
const CLIP_SEAT_Y = 0.47;
const SIT_FORWARD = 0.06;

/** What the Chief's body does for a state. Pure. */
export function chiefClip(state: Agent["state"], replying: boolean, inVoice: boolean): ClipName {
  if (state === "needs_you" || state === "stuck") return "wave";
  if (inVoice || replying) return "talk";
  return "sit";
}

function Chief({ agent, shown }: { agent: Agent; shown: boolean }) {
  const { data } = useHub();
  const voice = useVoice();
  const avatarOf = useAgentAvatars();
  const group = useRef<Group>(null);
  const messages = data.messages[agent.id];
  const last = messages?.[messages.length - 1];
  const replying = agent.state === "working" && last?.role === "agent" && !last.done;
  const inVoice = voice.agentId === agent.id && voice.status !== "off" && voice.status !== "error";
  const clip = chiefClip(agent.state, replying, inVoice);
  const seated = clip === "sit";
  const floor = floorY(CEO_LEVEL, 0);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    if (seated) {
      g.position.set(CHIEF_SEAT.x + Math.sin(CHIEF_SEAT.yaw) * SIT_FORWARD, floor + CHIEF_SEAT.seatY - CLIP_SEAT_Y, CHIEF_SEAT.z + Math.cos(CHIEF_SEAT.yaw) * SIT_FORWARD);
      g.rotation.y = CHIEF_SEAT.yaw;
      return;
    }
    // On its feet beside the desk, turned to the user.
    const [px, pz] = worldToLocal(playerPose.x, playerPose.z);
    g.position.set(CHIEF_STAND.x, floor, CHIEF_STAND.z);
    g.rotation.y = Math.atan2(px - CHIEF_STAND.x, pz - CHIEF_STAND.z);
  });

  return (
    <Character
      groupRef={group}
      appearance={{ avatar: avatarOf(agent), badge: HARNESS_COLORS[agent.harness as Harness] ?? null }}
      action={clip}
      label={
        shown ? (
          <div className="agent-tag" data-status={agent.state === "idle" ? "idle" : "busy"}>
            {agent.name}
            <span className="agent-tag-status">{inVoice ? "Talking with you" : STATE_LABEL[agent.state]}</span>
          </div>
        ) : undefined
      }
    />
  );
}

/** A character that fails to load must not take the floor down with it. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[hub] the Chief of Staff failed to load", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function ChiefOffice({ theme, shown }: { theme: Theme; shown: boolean }) {
  const chief = chiefOf(useHub().data.agents);
  return (
    <group>
      <group position-y={floorY(CEO_LEVEL, 0)}>
        <DeskTablet theme={theme} shown={shown} />
      </group>
      {chief && (
        <Boundary>
          <Suspense fallback={null}>
            <Chief agent={chief} shown={shown} />
          </Suspense>
        </Boundary>
      )}
    </group>
  );
}
