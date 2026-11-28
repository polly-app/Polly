// What hangs off another person in the scene while voice is on: a ring at their feet while they
// talk, their camera bubble over their head, and the muted mark in their name tag (VoiceTagMark,
// drawn by LabelLayer inside the person tag).
//
// The marks follow the person's group (RemotePeople moves it every frame) instead of living inside
// Character, so Character stays unchanged. Colours come from `brand` and read on both themes.
//
// On the Meeting floor (spec meetings) a person with their camera on gets a camera disc over their
// head instead (meeting/CameraDisc.tsx): its rim lights while they talk, replacing the ring.
// While someone talks to the meeting agent (spec meeting-agent-voice) their rim, or their ring
// when they have no camera, holds steady in the agent's colour.

import { useFrame } from "@react-three/fiber";
import { type RefObject, useMemo, useRef, useSyncExternalStore } from "react";
import { DoubleSide, type Group, type Mesh, MeshBasicMaterial, Shape, ShapeGeometry } from "three";
import { brand } from "../../shared/brand";
import { CameraDisc, useOnMeetingFloor } from "../meeting/CameraDisc";
import { AGENT_COLOUR } from "../meeting/agentRules";
import { useAgentRoom } from "../meeting/agentStore";
import { meetingStore } from "../meeting/meetingStore";
import { useVideoTexture } from "./videoTexture";
import { media, useVoiceRoom } from "./voiceRoomStore";

/** Bubble size (the long side, metres), its height above the feet, and the farthest it shows (the far detail tier). */
const BUBBLE = { size: 0.62, y: 2.85, border: 0.035, radius: 0.09, maxDistance: 28 } as const;

/** A rounded rectangle with UVs 0..1 across it. */
function roundedRect(w: number, h: number, r: number): ShapeGeometry {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new ShapeGeometry(s, 6);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - x) / w, (pos.getY(i) - y) / h);
  uv.needsUpdate = true;
  return g;
}

function TalkingRing({ talking, floor = false }: { talking: boolean; floor?: boolean }) {
  const mesh = useRef<Mesh>(null);
  const material = useMemo(() => new MeshBasicMaterial({ color: brand.lime, transparent: true, opacity: 0.9, side: DoubleSide, depthWrite: false }), []);
  // Talking to the agent: the agent's colour, held steady (the same material, a new colour).
  material.color.set(floor ? AGENT_COLOUR : brand.lime);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m || !talking) return;
    const k = floor ? 1 : 1 + 0.08 * Math.sin(clock.elapsedTime * 9);
    m.scale.set(k, k, 1);
  });
  return (
    <mesh ref={mesh} visible={talking || floor} rotation-x={-Math.PI / 2} position-y={0.03} material={material} renderOrder={2}>
      <ringGeometry args={[0.42, 0.52, 40]} />
    </mesh>
  );
}

function CameraBubble({ track }: { track: MediaStreamTrack }) {
  const live = useVideoTexture(track);
  const holder = useRef<Group>(null);
  const size = useMemo(() => {
    const a = live?.aspect ?? 4 / 3;
    return a >= 1 ? { w: BUBBLE.size, h: BUBBLE.size / a } : { w: BUBBLE.size * a, h: BUBBLE.size };
  }, [live?.aspect]);
  const face = useMemo(() => roundedRect(size.w, size.h, BUBBLE.radius), [size]);
  const frame = useMemo(() => roundedRect(size.w + BUBBLE.border * 2, size.h + BUBBLE.border * 2, BUBBLE.radius + BUBBLE.border), [size]);
  const frameMat = useMemo(() => new MeshBasicMaterial({ color: brand.white, toneMapped: false }), []);
  const faceMat = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  faceMat.map = live?.texture ?? null;
  faceMat.needsUpdate = true;

  useFrame(({ camera }) => {
    const g = holder.current;
    const person = g?.parent;
    if (!g || !person) return;
    // The marks group sits in world space (RemotePeople's root group is unmoved), so facing the
    // camera is its rotation. Hidden at the far detail tier, like the body's far LOD.
    g.visible = !!live && camera.position.distanceTo(person.position) <= BUBBLE.maxDistance;
    g.quaternion.copy(camera.quaternion);
  });

  return (
    <group ref={holder} position-y={BUBBLE.y}>
      <mesh geometry={frame} material={frameMat} position-z={-0.002} />
      <mesh geometry={face} material={faceMat} />
    </group>
  );
}

/** The person is in the running meeting's hall (the room's view). */
function useInMeeting(id: string): boolean {
  return useSyncExternalStore(meetingStore.subscribe, () => !!meetingStore.get().view?.present.some((p) => p.id === id));
}

/** The marks for one person; `anchor` is their group (moved by RemotePeople). */
export function VoiceMarks({ id, name, anchor }: { id: string; name: string; anchor: RefObject<Group | null> }) {
  const v = useVoiceRoom();
  const meetingFloor = useOnMeetingFloor();
  const inMeeting = useInMeeting(id);
  const holdsFloor = useAgentRoom().floor === id && meetingFloor;
  const follow = useRef<Group>(null);
  const camera = media.cameras.get(id) ?? null;
  useFrame(() => {
    const a = anchor.current;
    const g = follow.current;
    if (!a || !g) return;
    g.position.copy(a.position);
    g.visible = a.visible;
  });
  // `mediaVersion` re-renders this when cameras come and go.
  void v.mediaVersion;
  // On the Meeting floor: a disc for a camera, and for everyone in the meeting (initials while off).
  const disc = meetingFloor && (!!camera || inMeeting);
  const micOn = v.status === "live" && !v.mutedPeers.has(id);
  return (
    <group ref={follow}>
      <TalkingRing talking={v.talking.has(id) && !disc} floor={holdsFloor && !disc} />
      {camera && !disc && <CameraBubble key={camera.id} track={camera} />}
      {disc && <CameraDisc id={id} name={name} track={camera} anchor={anchor} talking={v.talking.has(id)} floor={holdsFloor} micOn={micOn} />}
    </group>
  );
}

/** Inside the person tag: a crossed-out mic while they are muted on the call, a lit dot while they talk. */
export function VoiceTagMark({ id }: { id: string }) {
  const v = useVoiceRoom();
  if (v.status !== "live") return null;
  if (v.talking.has(id)) return <span className="vc-tag-talk" aria-label="talking" />;
  if (v.mutedPeers.has(id)) return <MicOffGlyph />;
  return null;
}

export function MicOffGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg className="vc-tag-muted" width={size} height={size} viewBox="0 0 16 16" aria-label="muted" role="img">
      <path d="M8 1.5a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0V4A2.5 2.5 0 0 0 8 1.5Z M3.5 7.5a4.5 4.5 0 0 0 9 0 M8 12v2.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M2.5 2.5l11 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
