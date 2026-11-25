// What a department adds to the floors of its tower (the interior draws the shell, the furniture
// and the lift as for any floor): on every floor the same screens, so any floor shows the whole
// studio (a team's floor, the team's work): the Media Studio's Video on the review wall and Posters
// on the wall facing the lift, or the UI Studio's Designs screen; and the people at their places.
// The studio's residents fill its first floors; then each team with members here has floors of
// its own, under the team's name (teamPlaces.ts). Each person is driven by an `AgentBrain`, as in
// the HQ: they work at their desk, and the user can sit down with them in the floor's talk nook
// (office/talk), after which they walk back to work.
// Everything is in the tower's local frame with y up from its base (the interior's group sits there).

import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { useAgentAvatars } from "../../hub/avatars";
import type { Agent } from "../../hub/contract";
import { useHub } from "../../hub/hubStore";
import { Character } from "../../characters/Character";
import { lotPoint } from "../../world/city";
import { mulberry32 } from "../../world/noise";
import { AgentBrain, type AgentClip, createClaims, type FloorContext } from "../../interior/agentBehavior";
import { towerAgents } from "../../interior/agentPoses";
import { currentBuilding } from "../../interior/building";
import { studioPosterScreen, studioScreen } from "../../interior/deptLayouts";
import { floorY } from "../../interior/dimensions";
import type { Theme } from "../../interior/themes";
import type { Desk, FloorLayout } from "../../interior/types";
import { useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { bindBrain } from "../../talk/bindBrain";
import { useTalk } from "../../talk/useTalk";
import { useTowerPlan } from "../towerFloors";
import { MediaWall } from "./StudioWallScreen";

/** The sit clip leans back a little: this pulls the body onto the seat (as InteriorAgents does). */
const SIT_FORWARD = 0.06;
/** The seat height the sit clip was made for (as InteriorAgents). */
const CLIP_SEAT_Y = 0.47;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type ResidentProps = { agent: Agent; desk: Desk; level: number; floor: number; title: string; shown: boolean; phase: number; ctx: FloorContext };

function Resident({ agent, desk, level, floor, title, shown, phase, ctx }: ResidentProps) {
  const avatarOf = useAgentAvatars();
  const busy = agent.state === "working";
  const group = useRef<Group>(null);
  // At work at the desk; a conversation with the user takes them to the nook and back.
  const brain = useMemo(() => new AgentBrain(agent.id, ctx, desk, true, mulberry32(hash(`${agent.id}:${level}`))), [agent.id, ctx, desk, level]);
  useEffect(() => () => brain.dispose(), [brain]);
  useEffect(() => bindBrain(agent.id, brain), [agent.id, brain]);
  useEffect(() => {
    towerAgents.set(agent.id, { level, brain });
    return () => {
      if (towerAgents.get(agent.id)?.brain === brain) towerAgents.delete(agent.id);
    };
  }, [agent.id, brain, level]);
  const [clip, setClip] = useState<AgentClip>(brain.clip);
  const talk = useTalk();
  const withUser = talk.agentId === agent.id && talk.phase !== "off";

  useFrame((_, rawDt) => {
    brain.update(Math.min(rawDt, 0.1));
    const g = group.current;
    if (g) {
      const p = brain.pose;
      const fx = Math.sin(p.yaw) * SIT_FORWARD * p.sit;
      const fz = Math.cos(p.yaw) * SIT_FORWARD * p.sit;
      g.position.set(p.x + fx, floor + p.y - CLIP_SEAT_Y * p.sit, p.z + fz);
      g.rotation.y = p.yaw;
    }
    if (brain.clip !== clip) setClip(brain.clip);
  });

  return (
    <Character
      groupRef={group}
      appearance={{ avatar: avatarOf(agent), badge: null }}
      action={clip}
      phase={phase}
      label={
        shown && !withUser ? (
          <div className="agent-tag" data-status={busy ? "busy" : "idle"}>
            {agent.name}
            <span className="agent-tag-status">{busy ? "Working" : title}</span>
          </div>
        ) : undefined
      }
    />
  );
}

export function DeptFloorExtras({ layout, theme, shown }: { layout: FloorLayout; theme: Theme; shown: boolean }) {
  const b = currentBuilding();
  const { data } = useDepartments();
  const hub = useHub();
  const level = layout.level;
  const dept = b.deptId ? data.departments[b.deptId] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;
  const plan = useTowerPlan(b.deptId);
  const places = useMemo(() => plan?.seats ?? new Map(), [plan]);
  // The seats people hold on this floor, shared by everyone on it.
  const ctx = useMemo<FloorContext>(() => ({ layout, ...createClaims() }), [layout]);
  if (!b.deptId || level === 0) return null;

  const floor = floorY(level, 0);
  const scr = studioScreen(b, level);
  const [wx, wz] = lotPoint(b.lot, scr.x, scr.z);
  // The posters wall: the Media Studio's floors have it (the layout's own spot), the UI Studio's not.
  const wallKind = kind?.look.wall ?? "media";
  const poster = studioPosterScreen(b, level);
  const [px, pz] = poster ? lotPoint(b.lot, poster.x, poster.z) : [0, 0];
  const here = [...places].filter(([, p]) => p.level === level);
  // A team's floor shows the team's work: its canvas. The studio's own floors show everything.
  const floorTeam = plan?.floors.find((f) => f.level === level)?.teamId ?? null;
  // "Theo, Launch Team": who makes a piece and where they sit, for the screens.
  const who = (agentId: string): string => {
    const place = places.get(agentId);
    if (!place) return "";
    const name = hub.data.agents.find((a) => a.id === agentId)?.name ?? place.name;
    const floorName = plan?.floors.find((f) => f.level === place.level)?.name ?? "";
    return [name, place.teamId ? floorName : ""].filter(Boolean).join(", ");
  };
  return (
    <>
      {/* Only the floor the player is on draws its screens (hidden floors stay loaded for the lift). */}
      {shown && (
        <MediaWall
          deptId={b.deptId}
          position={[scr.x, floor + scr.y, scr.z]}
          rotationY={scr.yaw}
          world={{ x: wx, y: b.lot.baseY + floor, z: wz }}
          theme={theme}
          size={{ w: scr.w, h: scr.h }}
          who={who}
          wall={wallKind}
          teamId={floorTeam}
        />
      )}
      {shown && poster && (
        <MediaWall
          deptId={b.deptId}
          position={[poster.x, floor + poster.y, poster.z]}
          rotationY={poster.yaw}
          world={{ x: px, y: b.lot.baseY + floor, z: pz }}
          theme={theme}
          size={{ w: poster.w, h: poster.h }}
          who={who}
          wall="posters"
          teamId={floorTeam}
        />
      )}
      <Suspense fallback={null}>
        {here.map(([id, p], i) => {
          const desk = layout.desks[p.desk];
          if (!desk) return null;
          const agent = hub.data.agents.find((a) => a.id === id) ?? ({ id, name: p.name, appearance: "" } as Agent);
          return <Resident key={id} agent={agent} desk={desk} level={level} floor={floor} title={p.title} shown={shown} phase={i * 0.31} ctx={ctx} />;
        })}
      </Suspense>
    </>
  );
}
