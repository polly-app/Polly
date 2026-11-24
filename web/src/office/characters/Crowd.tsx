// Characters on the plaza until the office building exists: the user's avatar plus a demo team of
// agents in conversation groups, one walking laps. Each agent gets a random character (not yours).

import { useThree, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Group, Vector3 } from "three";
import { PLAZA_HEIGHT } from "../world/island";
import { type Appearance, assignAgentAvatars, type Department, type Harness, HARNESS_COLORS } from "./appearance";
import type { ClipName } from "./catalog";
import { Character } from "./Character";
import { FOCUS_EVENT, useCharacterState } from "./store";

const GROUND = PLAZA_HEIGHT + 0.16;

type AgentSpec = { id: string; name: string; department: Department; harness: Harness };

// Demo roster until agents come from the backend.
export const DEMO_AGENTS: AgentSpec[] = [
  { id: "agent-ava", name: "Ava", department: "support", harness: "kiro" },
  { id: "agent-ben", name: "Ben", department: "support", harness: "claude-code" },
  { id: "agent-cleo", name: "Cleo", department: "marketing", harness: "codex" },
  { id: "agent-dev", name: "Dev", department: "research", harness: "kiro" },
  { id: "agent-eli", name: "Eli", department: "design", harness: "gemini-cli" },
  { id: "agent-fay", name: "Fay", department: "inbox", harness: "opencode" },
  { id: "agent-gus", name: "Gus", department: "engineering", harness: "claude-code" },
  { id: "agent-hal", name: "Hal", department: "engineering", harness: "goose" },
];

const DEPT_LABEL: Record<Department, string> = {
  ceo: "CEO", support: "Support", inbox: "Inbox", marketing: "Marketing",
  research: "Research", design: "Design", engineering: "Engineering",
};

// Where each agent stands: two conversation circles, a greeter, and a walker.
type Slot = { x: number; z: number; face?: [number, number]; actions: ClipName[] } | { walk: true };
const SLOTS: Slot[] = [
  { x: -5.2, z: -0.4, face: [-4, 0.6], actions: ["talk", "idle"] },
  { x: -3.0, z: -0.2, face: [-4, 0.6], actions: ["idle", "talk"] },
  { x: -4.1, z: 1.9, face: [-4, 0.6], actions: ["phone", "idle"] },
  { x: 3.6, z: -0.8, face: [4.6, 0.2], actions: ["talk", "idle"] },
  { x: 5.6, z: 0.9, face: [4.6, 0.2], actions: ["idle", "talk"] },
  { x: -2.6, z: 4.6, face: [0, 3.2], actions: ["wave", "idle"] },
  { walk: true },
  { x: -0.6, z: -3.4, face: [2, 2], actions: ["phone", "idle"] },
];

function Label({ name, department, color }: { name: string; department: Department; color: string }) {
  return (
    <div
      style={{
        display: "flex", alignItems: "center", gap: 6, padding: "3px 9px", borderRadius: 999,
        background: "rgba(18,18,24,0.72)", color: "#fff", font: "600 12px -apple-system, sans-serif",
        whiteSpace: "nowrap", boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: 999, background: color }} />
      {name}
      <span style={{ fontWeight: 400, opacity: 0.7 }}>{DEPT_LABEL[department]}</span>
    </div>
  );
}

/** An agent that idles between its allowed actions every few seconds. */
function StandingAgent({ spec, appearance, slot, index }: { spec: AgentSpec; appearance: Appearance; slot: Extract<Slot, { x: number }>; index: number }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setStep((s) => s + 1), 7000 + index * 1300);
    return () => window.clearInterval(id);
  }, [index]);
  const action = slot.actions[step % slot.actions.length];
  const rot = slot.face ? Math.atan2(slot.face[0] - slot.x, slot.face[1] - slot.z) : 0;
  const color = HARNESS_COLORS[spec.harness];
  return (
    <Character
      appearance={appearance}
      action={action}
      position={[slot.x, GROUND, slot.z]}
      rotationY={rot}
      phase={index * 0.37}
      ring={color}
      label={<Label name={spec.name} department={spec.department} color={color} />}
    />
  );
}

/** An agent walking laps around the plaza. */
function WalkingAgent({ spec, appearance }: { spec: AgentSpec; appearance: Appearance }) {
  const ref = useRef<Group>(null);
  const radius = 10;
  const speed = 0.98; // m/s: the walk clip covers 1.21 m per 1.23 s cycle, so feet don't slide
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const a = (state.clock.elapsedTime * speed) / radius;
    g.position.set(Math.cos(a) * radius, GROUND, Math.sin(a) * radius);
    g.rotation.y = Math.atan2(-Math.sin(a), Math.cos(a)); // tangent, counter-clockwise
  });
  const color = HARNESS_COLORS[spec.harness];
  return (
    <Character
      groupRef={ref}
      appearance={appearance}
      action="walk"
      ring={color}
      label={<Label name={spec.name} department={spec.department} color={color} />}
    />
  );
}

export function Crowd() {
  const { user, agentSalt } = useCharacterState();
  const agents = useMemo(() => {
    const avatars = assignAgentAvatars(DEMO_AGENTS.map((a) => ({ id: a.id, name: a.name })), user.avatar, agentSalt);
    return DEMO_AGENTS.map((spec) => ({
      spec,
      appearance: { avatar: avatars.get(spec.id)!, badge: HARNESS_COLORS[spec.harness] } satisfies Appearance,
    }));
  }, [user.avatar, agentSalt]);
  return (
    <group>
      <Character appearance={user} action="idle" position={[0, GROUND, 3.2]} rotationY={0.35} />
      {agents.map(({ spec, appearance }, i) => {
        const slot = SLOTS[i % SLOTS.length];
        return "walk" in slot ? (
          <WalkingAgent key={spec.id} spec={spec} appearance={appearance} />
        ) : (
          <StandingAgent key={spec.id} spec={spec} appearance={appearance} slot={slot} index={i} />
        );
      })}
    </group>
  );
}

type Controls = { target: Vector3; update: () => void };

/** Flies the camera to the plaza when the character picker asks for it. */
export function CameraFocus() {
  const get = useThree((s) => s.get);
  const flight = useRef<{ t: number; fromPos: Vector3; fromTarget: Vector3 } | null>(null);
  useEffect(() => {
    // Read camera/controls at click time; the controls object can be recreated after mount.
    const go = () => {
      const { camera, controls } = get();
      const c = controls as unknown as Controls | null;
      if (!c) return;
      flight.current = { t: 0, fromPos: camera.position.clone(), fromTarget: c.target.clone() };
    };
    window.addEventListener(FOCUS_EVENT, go);
    return () => window.removeEventListener(FOCUS_EVENT, go);
  }, [get]);
  // Frames the user's avatar in front, with the team behind.
  const toPos = useMemo(() => new Vector3(2.6, GROUND + 2.0, 9.4), []);
  const toTarget = useMemo(() => new Vector3(-0.4, GROUND + 1.2, 2.2), []);
  useFrame((state, dt) => {
    const f = flight.current;
    const controls = state.controls as unknown as Controls | null;
    const camera = state.camera;
    if (!f || !controls) return;
    f.t = Math.min(f.t + dt / 1.6, 1);
    const k = f.t * f.t * (3 - 2 * f.t);
    camera.position.lerpVectors(f.fromPos, toPos, k);
    controls.target.lerpVectors(f.fromTarget, toTarget, k);
    controls.update();
    if (f.t >= 1) flight.current = null;
  });
  return null;
}
