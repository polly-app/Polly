// The agents of the mounted floor, plus the receptionist in the lobby. Each agent is a Rocketbox
// character driven by its `AgentBrain` (agentBehavior.ts): positions are written to the group
// every frame without re-rendering, and React only hears about a change of clip.
//
// Everything is in HQ-local coordinates with y up from the HQ base (the parent group sits there).

import { useFrame } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { DeskTablets } from "../agents/DeskTablets";
import { harnessColor, STATE_LABEL } from "../agents/labels";
import { bodyFor } from "../agents/stateBody";
import { StatusMarker } from "../agents/StatusMarker";
import { type Appearance, assignAgentAvatars } from "../characters/appearance";
import { avatarById } from "../characters/catalog";
import { Character } from "../characters/Character";
import { useCharacterState } from "../characters/store";
import { playerPose } from "../explore/Explorer";
import { mulberry32 } from "../world/noise";
import { useAway } from "../talk/away";
import { bindBrain } from "../talk/bindBrain";
import { useTalk } from "../talk/useTalk";
import { AgentBrain, type AgentClip, createClaims } from "./agentBehavior";
import { liveAgents } from "./agentPoses";
import { agentLevel, useDeskState } from "./deskStore";
import { floorY } from "./dimensions";
import { worldToLocal } from "./hqFrame";
import { RECEPTIONIST } from "./lobby";
import { type AgentSpec, rosterStore, useRoster } from "./roster";
import type { FloorLayout } from "./types";
import "./agents.css";

/**
 * Height of the hips above the root in the sit clip is that of a seat about this high: a seated
 * agent's root is lowered or raised by the difference to sit on the actual seat.
 */
const CLIP_SEAT_Y = 0.47;
/** The sit clip leans the pelvis back a little; this pulls the body onto the seat. */
const SIT_FORWARD = 0.06;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function Tag({ agent }: { agent: AgentSpec }) {
  return (
    <div className="agent-tag" data-status={agent.status} data-state={agent.state}>
      {agent.name}
      <span className="agent-tag-status">{agent.state ? STATE_LABEL[agent.state] : agent.status === "busy" ? "Working" : "Idle"}</span>
    </div>
  );
}

type AgentProps = { agent: AgentSpec; appearance: Appearance; brain: AgentBrain; floor: number; shown: boolean };

function Agent({ agent, appearance, brain, floor, shown }: AgentProps) {
  const group = useRef<Group>(null);
  const [clip, setClip] = useState<AgentClip>(brain.clip);
  // Sitting with the user (office/talk): seated across from them, then back to the desk.
  useEffect(() => bindBrain(agent.id, brain), [agent.id, brain]);
  const talk = useTalk();
  const withUser = talk.agentId === agent.id && talk.phase !== "off";

  // What the agent's state looks like (agents/stateBody.ts is the one place that decides).
  const body = bodyFor(agent);
  useEffect(() => {
    brain.setBusy(body.atDesk);
    brain.setStance(body.stance);
  }, [brain, body.atDesk, body.stance]);

  useFrame((_, rawDt) => {
    brain.update(Math.min(rawDt, 0.1));
    const g = group.current;
    if (g) {
      const p = brain.pose;
      // Both offsets grow with the seated pose, so the body lowers onto the seat smoothly
      // (seat height minus the clip's own seat height, as the clip fades in).
      const fx = Math.sin(p.yaw) * SIT_FORWARD * p.sit;
      const fz = Math.cos(p.yaw) * SIT_FORWARD * p.sit;
      g.position.set(p.x + fx, floor + p.y - CLIP_SEAT_Y * p.sit, p.z + fz);
      g.rotation.y = p.yaw;
    }
    if (brain.clip !== clip) setClip(brain.clip);
  });

  return (
    <>
      <Character
        groupRef={group}
        appearance={appearance}
        action={clip}
        phase={(hash(agent.id) % 1000) / 1000}
        label={shown && !withUser ? <Tag agent={agent} /> : undefined}
      />
      {/* Only real agents carry a marker: the demo roster has no state to show. Face to face with
          the user, nothing floats over the head. */}
      {agent.live && !withUser && <StatusMarker kind={body.marker} anchor={group} />}
    </>
  );
}

/** Renders nothing if a character fails to load, so the floor still works. */
class AgentsBoundary extends Component<{ children: ReactNode; onFail(): void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[interior] agents failed to load", error);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function FloorAgents({ layout, shown }: { layout: FloorLayout; shown: boolean }) {
  const roster = useRoster();
  const desks = useDeskState();
  const { user, agentSalt } = useCharacterState();
  const level = layout.level;
  const floor = floorY(level, 0);

  // An agent called up to the CEO's desk is not at its own desk until it is back.
  const away = useAway();
  const here = useMemo(() => roster.filter((a) => agentLevel(desks, a.id) === level && !away.has(a.id)), [roster, desks, level, away]);
  const avatars = useMemo(() => assignAgentAvatars(roster.map((a) => ({ id: a.id, name: a.name })), user.avatar, agentSalt), [roster, user.avatar, agentSalt]);

  // One brain per agent for as long as the agent stays on this floor at the same desk.
  const claims = useMemo(() => createClaims(), [layout]);
  const brains = useRef(new Map<string, { desk: string; brain: AgentBrain }>());
  const current = new Map<string, AgentBrain>();
  for (const agent of here) {
    const deskId = desks.assignment[agent.id];
    let entry = brains.current.get(agent.id);
    if (!entry || entry.desk !== deskId) {
      entry?.brain.dispose();
      const desk = layout.desks.find((d) => d.id === deskId) ?? null;
      const rng = mulberry32(hash(`${agent.id}:${level}`));
      const body = bodyFor(agent);
      entry = { desk: deskId, brain: new AgentBrain(agent.id, { layout, ...claims }, desk, body.atDesk, rng, body.stance) };
      brains.current.set(agent.id, entry);
    }
    current.set(agent.id, entry.brain);
  }
  for (const [id, entry] of brains.current)
    if (!current.has(id)) {
      entry.brain.dispose();
      brains.current.delete(id);
    }
  useEffect(
    () => () => {
      for (const entry of brains.current.values()) entry.brain.dispose();
      brains.current.clear();
    },
    [],
  );
  // The brains that drive the characters on screen are readable from outside (agentPoses.ts):
  // the map shows where each agent is, and its teleport lands next to them.
  useEffect(() => {
    for (const [id, brain] of current) liveAgents.set(id, { level, brain });
    return () => {
      for (const [id, brain] of current) if (liveAgents.get(id)?.brain === brain) liveAgents.delete(id);
    };
  });

  return (
    <group>
      {here.map((agent) => (
        <Agent
          key={agent.id}
          agent={agent}
          brain={current.get(agent.id)!}
          floor={floor}
          shown={shown}
          appearance={{
            // A hired agent wears the look it was given; the demo roster gets seeded characters.
            avatar: agent.appearance ? avatarById(agent.appearance).id : avatars.get(agent.id)!,
            badge: harnessColor(agent.harnessId ?? agent.harness),
          }}
        />
      ))}
      {/* The tablet on each real agent's desk (click it for the agent's chat). */}
      <Suspense fallback={null}>
        <DeskTablets layout={layout} shown={shown} />
      </Suspense>
    </group>
  );
}

/** The receptionist: behind the desk, facing the doors, waving when the player comes close. */
function Receptionist({ shown }: { shown: boolean }) {
  const { user, agentSalt } = useCharacterState();
  const avatar = useMemo(() => assignAgentAvatars([...rosterStore.get().map((a) => ({ id: a.id, name: a.name })), "reception"], user.avatar, agentSalt).get("reception")!, [user.avatar, agentSalt]);
  const [clip, setClip] = useState<AgentClip | "wave">("idle");
  const greeted = useRef(false);
  const since = useRef(0);
  useFrame((_, dt) => {
    since.current += dt;
    const [lx, lz] = worldToLocal(playerPose.x, playerPose.z);
    const near = Math.hypot(lx - RECEPTIONIST.x, lz - RECEPTIONIST.z) < 5.5;
    if (near && !greeted.current) {
      greeted.current = true;
      since.current = 0;
      setClip("wave");
    } else if (!near && greeted.current && since.current > 3) {
      greeted.current = false;
    }
    if (clip === "wave" && since.current > 2.6) setClip(near ? "talk" : "idle");
    if (clip === "talk" && !near) setClip("idle");
  });
  return (
    <Character
      appearance={{ avatar, badge: null }}
      action={clip}
      position={[RECEPTIONIST.x, floorY(0, 0), RECEPTIONIST.z]}
      rotationY={RECEPTIONIST.yaw}
      label={
        shown ? (
          <div className="agent-tag">
            Reception<span className="agent-tag-status">Welcome to Polly</span>
          </div>
        ) : undefined
      }
    />
  );
}

/**
 * The agents of a floor. A floor kept hidden in the Floor_Cache keeps its agents (they go on with
 * their day, so they are where they should be on arrival) but shows no labels (`shown` false).
 */
export function InteriorAgents({ layout, onFail, shown = true }: { layout: FloorLayout; onFail(): void; shown?: boolean }) {
  return (
    <AgentsBoundary onFail={onFail}>
      {layout.level === 0 ? <Receptionist shown={shown} /> : layout.desks.length > 0 ? <FloorAgents layout={layout} shown={shown} /> : null}
    </AgentsBoundary>
  );
}
