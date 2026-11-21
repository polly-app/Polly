// Agents called to the CEO's desk (not the Chief, who works on this floor). Each appears beside the
// guest chair in a puff of dust (the way the user teleports) and sits down facing the user. When
// the conversation ends it gets up, walks back into the lift and is gone, back at its own desk. Mounted with the top floor's office (hub/office/ChiefOffice.tsx), HQ-local coordinates.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { HARNESS_COLORS, type Harness } from "../characters/appearance";
import { Character } from "../characters/Character";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { useHub } from "../hub/hubStore";
import { AgentBrain, type AgentClip, createClaims } from "../interior/agentBehavior";
import { liveAgents } from "../interior/agentPoses";
import { inHq } from "../interior/building";
import { floorY } from "../interior/dimensions";
import { layoutFor } from "../interior/layouts";
import { CEO_LEVEL } from "../interior/specialFloors";
import { mulberry32 } from "../world/noise";
import { awayStore } from "./away";
import { bindBrain, reportArrival } from "./bindBrain";
import { CEO_GUEST, ceoLiftSpots } from "./talkPlaces";
import { useTalk } from "./useTalk";

const CLIP_SEAT_Y = 0.47;
const SIT_FORWARD = 0.06;

type Visit = { id: string; brain: AgentBrain; leaving: boolean };

function Visitor({ agent, visit, onGone }: { agent: Agent; visit: Visit; onGone(id: string): void }) {
  const avatarOf = useAgentAvatars();
  const group = useRef<Group>(null);
  const [clip, setClip] = useState<AgentClip>(visit.brain.clip);
  const floor = floorY(CEO_LEVEL, 0);

  // Seated across the desk while called in; on the way back to the lift once it is over.
  useEffect(
    () =>
      bindBrain(agent.id, visit.brain, {
        onEnd: () => {
          const { leave } = ceoLiftSpots();
          visit.leaving = true;
          visit.brain.standAt(leave[0], leave[1], 0);
        },
      }),
    [agent.id, visit],
  );
  useEffect(() => {
    liveAgents.set(agent.id, { level: CEO_LEVEL, brain: visit.brain });
    return () => {
      if (liveAgents.get(agent.id)?.brain === visit.brain) liveAgents.delete(agent.id);
    };
  }, [agent.id, visit]);

  useFrame((_, rawDt) => {
    const b = visit.brain;
    b.update(Math.min(rawDt, 0.1));
    reportArrival(agent.id, b);
    if (visit.leaving && b.settled) onGone(agent.id);
    const g = group.current;
    if (g) {
      const p = b.pose;
      g.position.set(p.x + Math.sin(p.yaw) * SIT_FORWARD * p.sit, floor + p.y - CLIP_SEAT_Y * p.sit, p.z + Math.cos(p.yaw) * SIT_FORWARD * p.sit);
      g.rotation.y = p.yaw;
    }
    if (b.clip !== clip) setClip(b.clip);
  });

  return <Character groupRef={group} appearance={{ avatar: avatarOf(agent), badge: HARNESS_COLORS[agent.harness as Harness] ?? null }} action={clip} />;
}

export function Visitors() {
  const talk = useTalk();
  const { data } = useHub();
  const layout = useMemo(() => inHq(() => layoutFor(CEO_LEVEL, 0)), []);
  const claims = useMemo(() => createClaims(), []);
  const [visits, setVisits] = useState<Visit[]>([]);

  // Called in: a new visitor beside the guest chair.
  const calledIn = talk.phase === "on" && talk.arrival === "call" && !talk.chief && talk.level === CEO_LEVEL ? talk.agentId : null;
  useEffect(() => {
    if (!calledIn) return;
    setVisits((list) => {
      if (list.some((v) => v.id === calledIn && !v.leaving)) return list;
      const brain = new AgentBrain(calledIn, { layout, ...claims }, null, false, mulberry32(calledIn.length * 7919));
      // Where it will appear (bindBrain puts it there with the dust), so no frame shows it elsewhere.
      brain.standAt(CEO_GUEST.stand[0], CEO_GUEST.stand[1], 0, true);
      return [...list.filter((v) => v.id !== calledIn), { id: calledIn, brain, leaving: false }];
    });
  }, [calledIn, layout, claims]);

  useEffect(() => awayStore.set(visits.map((v) => v.id)), [visits]);
  useEffect(() => () => awayStore.set([]), []);

  const gone = (id: string) => setVisits((list) => list.filter((v) => v.id !== id || !v.leaving));
  const byId = new Map(data.agents.map((a) => [a.id, a]));
  return (
    <>
      {visits.map((v) => {
        const agent = byId.get(v.id);
        return agent ? <Visitor key={v.id} agent={agent} visit={v} onGone={gone} /> : null;
      })}
    </>
  );
}
