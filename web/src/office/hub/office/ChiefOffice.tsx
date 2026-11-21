// What this stage adds to the top-floor office: the Chief of Staff at the assistant's desk and the
// tablet on the user's desk. Mounted by `interior/Interior.tsx` on level 27, in HQ-local
// coordinates with y up from the floor of the level's parent group.
//
// The Chief shows its state through body language: seated while idle or working, on its feet and
// talking while a reply streams or a voice conversation runs, standing and waving when it needs
// the user. When the user sits down with it (office/talk), a brain like every agent's takes over:
// seated across from the user in the sitting group, or walking to the guest chair when called to
// the desk, and back to its own desk after. Anyone else called to the desk walks in from the lift
// (`Visitors`).

import { useFrame } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { HARNESS_COLORS, type Harness } from "../../characters/appearance";
import { Character } from "../../characters/Character";
import type { ClipName } from "../../characters/catalog";
import { playerPose } from "../../explore/Explorer";
import { floorY } from "../../interior/dimensions";
import { worldToLocal } from "../../interior/hqFrame";
import { CEO_LEVEL } from "../../interior/specialFloors";
import { AgentBrain, type AgentClip, createClaims } from "../../interior/agentBehavior";
import { liveAgents } from "../../interior/agentPoses";
import { inHq } from "../../interior/building";
import { layoutFor } from "../../interior/layouts";
import type { Desk, DeskId } from "../../interior/types";
import { mulberry32 } from "../../world/noise";
import { bindBrain, inTalk, reportArrival } from "../../talk/bindBrain";
import { Visitors } from "../../talk/Visitors";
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

/** The Chief's desk as a brain sees it: the chair, its facing, and the clear floor behind it. */
const CHIEF_DESK: Desk = {
  id: "L27-D00" as DeskId,
  ordinal: 0,
  cell: "assistant",
  x: 3.3,
  z: -3.3,
  rot: 3,
  seat: [CHIEF_SEAT.x, CHIEF_SEAT.z],
  approach: [CHIEF_SEAT.x + 0.9, CHIEF_SEAT.z],
  facing: CHIEF_SEAT.yaw,
};

function Chief({ agent, shown }: { agent: Agent; shown: boolean }) {
  const { data } = useHub();
  const voice = useVoice();
  const avatarOf = useAgentAvatars();
  const group = useRef<Group>(null);
  const messages = data.messages[agent.id];
  const last = messages?.[messages.length - 1];
  const replying = agent.state === "working" && last?.role === "agent" && !last.done;
  const inVoice = voice.agentId === agent.id && voice.status !== "off" && voice.status !== "error";
  const floor = floorY(CEO_LEVEL, 0);

  // The brain that walks the Chief to a conversation and back. Seated at its desk until then.
  const brain = useMemo(
    () => new AgentBrain(agent.id, { layout: inHq(() => layoutFor(CEO_LEVEL, 0)), ...createClaims() }, CHIEF_DESK, true, mulberry32(27)),
    [agent.id],
  );
  useEffect(() => bindBrain(agent.id, brain, { seen: true }), [agent.id, brain]);
  useEffect(() => {
    liveAgents.set(agent.id, { level: CEO_LEVEL, brain });
    return () => {
      if (liveAgents.get(agent.id)?.brain === brain) liveAgents.delete(agent.id);
    };
  }, [agent.id, brain]);
  const [staged, setStaged] = useState(false);
  const [brainClip, setBrainClip] = useState<AgentClip>(brain.clip);
  const clip: ClipName = staged ? brainClip : chiefClip(agent.state, replying, inVoice);
  const seated = clip === "sit";

  useFrame((_, rawDt) => {
    brain.update(Math.min(rawDt, 0.1));
    reportArrival(agent.id, brain);
    const now = inTalk(agent.id) || !brain.atDesk;
    if (now !== staged) setStaged(now);
    if (now && brain.clip !== brainClip) setBrainClip(brain.clip);
    const g = group.current;
    if (!g) return;
    if (now) {
      const p = brain.pose;
      g.position.set(p.x + Math.sin(p.yaw) * SIT_FORWARD * p.sit, floor + p.y - CLIP_SEAT_Y * p.sit, p.z + Math.cos(p.yaw) * SIT_FORWARD * p.sit);
      g.rotation.y = p.yaw;
      return;
    }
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
        shown && !staged ? (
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
      <Boundary>
        <Suspense fallback={null}>
          <Visitors />
        </Suspense>
      </Boundary>
    </group>
  );
}
