// A person's camera on the Meeting floor: a round disc floating just above their head, like a coin
// stood on its edge. Drawn by VoiceMarks in place of the camera bubble while the person is on the
// Meeting floor with their camera on, and for everyone in the running meeting whatever their camera
// (elsewhere the bubble keeps its shape).
//
//  - Camera off, or its picture not in yet: the person's initials on their colour, never a black
//    or frozen frame. A camera whose picture does not come is subscribed again (`refreshCamera`).
//  - Under the disc, over the head: two round marks, the mic and the camera, dark while on and
//    red with a slash while off, like the icons under a tile in a meeting app.
//
//  - The video fills a circle, cropped to cover it. A thick light rim runs round its front and its
//    edge (a short open cylinder behind it), so it reads as an object in the room, not a sticker.
//  - The name runs along the inside of the bottom edge, over the video (discName.ts), and the
//    name tag over the head is hidden while the disc shows (`useDiscShows`).
//  - It turns to face the viewer round its upright axis only; the avatar keeps facing the table.
//  - Its height follows the head bone (sitting, standing, walking): its bottom a small gap over
//    the top of the head, room for the two marks. Seated, its top comes out at `DISC_TOP_SEATED`.
//  - The rim lights in the person's colour while LiveKit says they talk, replacing the talking ring.
//    While they hold the agent floor (spec meeting-agent-voice) it holds the agent's colour instead.
//  - Away from their seat (more than 1.5 m, or no seat) it eases to the head bubble's size.
//
// Materials are MeshBasicMaterial like the bubble's (same programs: a coloured one, a video one and
// a transparent texture one); geometries are shared by every disc; four draw calls a disc. Per
// frame: a yaw, a height and an eased size for each visible disc, nothing else.

import { useFrame } from "@react-three/fiber";
import { type RefObject, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { type BufferGeometry, CircleGeometry, Color, CylinderGeometry, type Group, type Object3D, RingGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { isHq } from "../interior/building";
import { interiorStore } from "../interior/interiorStore";
import { MEETING_SEATS } from "../interior/meetingFloor";
import { lotPoint } from "../world/city";
import { HQ } from "../interior/hqFrame";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { refreshCamera } from "../voice/lkSession";
import { useVideoTexture } from "../voice/videoTexture";
import { media, useVoiceRoom } from "../voice/voiceRoomStore";
import { badgeMaterial, placeholderMaterial } from "./discBadges";
import { nameFor, newFaceMaterial, newRimMaterial, RIM_LIGHT, shadeMat } from "./discMaterials";
import { meetingStore } from "./meetingStore";
import { AGENT_COLOUR } from "./agentRules";
import { personColour } from "./personColour";
import { DISC_AWAY_SIZE, DISC_GAP, DISC_NEAR_SEAT, DISC_SIZE, HEAD_BONE_TO_TOP } from "./seatPlaces";

/** Rim: its share of the radius on the front, the coin's thickness (unit disc, radius 0.5). */
const RIM = 0.062;
const THICK = 0.085;
const MAX_DISTANCE = 28;
const SIZE_EASE = 0.3;
/** The head's top over the body's origin when no head bone is found (standing). */
const FALLBACK_HEAD = 1.74;

// Shared by every disc: a unit disc (radius 0.5) facing +z, in four draw calls: the rim (its
// front ring and the coin's edge, one geometry, lit while the person talks), the shade (the
// inner lip and the back), the video, and the name over it.
function rimGeometry(): BufferGeometry {
  const ring = new RingGeometry(0.5 - RIM, 0.5, 64, 1);
  ring.translate(0, 0, 0.002);
  const edge = new CylinderGeometry(0.5, 0.5, THICK, 64, 1, true);
  edge.rotateX(Math.PI / 2);
  edge.translate(0, 0, -THICK / 2);
  return mergeGeometries([ring.toNonIndexed(), edge.toNonIndexed()])!;
}
function shadeGeometry(): BufferGeometry {
  const lip = new RingGeometry(0.5 - RIM - 0.012, 0.5 - RIM, 64, 1);
  lip.translate(0, 0, 0.0015);
  const back = new CircleGeometry(0.5, 48);
  back.rotateY(Math.PI);
  back.translate(0, 0, -THICK);
  return mergeGeometries([lip.toNonIndexed(), back.toNonIndexed()])!;
}
const geo = { face: new CircleGeometry(0.5 - RIM * 0.5, 64), rim: rimGeometry(), shade: shadeGeometry(), badge: new CircleGeometry(0.5, 32) };

/** The two marks under a full-size disc: their size and the space between their centres (metres). */
const BADGE = { size: 0.125, apart: 0.155 } as const;
/** A camera that is subscribed but shows no picture this long is subscribed again. */
const NO_PICTURE_S = 5;

/** On the HQ's Meeting floor now (as React state). */
export function useOnMeetingFloor(): boolean {
  return useSyncExternalStore(interiorStore.subscribe, () => {
    const s = interiorStore.get();
    return s.active && isHq() && s.level === MEETING_LEVEL;
  });
}

/** Whether a person's disc shows now (so their name tag hides). */
export function useDiscShows(id: string): boolean {
  const v = useVoiceRoom();
  const here = useOnMeetingFloor();
  const inMeeting = useSyncExternalStore(meetingStore.subscribe, () => !!meetingStore.get().view?.present.some((p) => p.id === id));
  void v.mediaVersion;
  return here && (media.cameras.has(id) || inMeeting);
}

const v = { head: new Vector3(), anchor: new Vector3() };

/** Finds the head bone once it exists (the body loads after the group). */
function headBone(root: Object3D | null): Object3D | null {
  return root?.getObjectByName("Bip01 Head") ?? root?.getObjectByName("Bip01_Head") ?? null;
}

const AGENT_RIM = new Color(AGENT_COLOUR);

export function CameraDisc({
  id,
  name,
  track,
  anchor,
  talking,
  floor = false,
  micOn,
}: {
  id: string;
  name: string;
  /** Their camera's live track, or null while it is off. */
  track: MediaStreamTrack | null;
  anchor: RefObject<Group | null>;
  talking: boolean;
  floor?: boolean;
  /** Their mic is live on the call. */
  micOn: boolean;
}) {
  const live = useVideoTexture(track);
  const holder = useRef<Group>(null);
  const marks = useRef<Group>(null);
  const waiting = useRef(0);
  const head = useRef<Object3D | null>(null);
  const size = useRef(DISC_AWAY_SIZE);
  const colour = useMemo(() => new Color(personColour(id)), [id]);
  const rimMat = useMemo(newRimMaterial, []);
  const faceMat = useMemo(newFaceMaterial, []);
  const label = nameFor(name);
  const placeholder = useMemo(() => placeholderMaterial(name, personColour(id)), [name, id]);
  const picture = !!live?.ready;
  useEffect(
    () => () => {
      rimMat.dispose();
      faceMat.dispose();
    },
    [rimMat, faceMat],
  );

  // The video, cropped to cover the circle (a texture transform: no new program).
  useEffect(() => {
    const t = live?.texture ?? null;
    if (t) {
      const a = live!.aspect;
      if (a >= 1) {
        t.repeat.set(1 / a, 1);
        t.offset.set((1 - 1 / a) / 2, 0);
      } else {
        t.repeat.set(1, a);
        t.offset.set(0, (1 - a) / 2);
      }
    }
    faceMat.map = t;
    faceMat.needsUpdate = true;
  }, [live, faceMat]);

  // Talking: the rim and its edge take the person's colour; quiet, back to the light rim. Holding
  // the agent floor: the agent's colour, whether or not a word is coming out.
  useEffect(() => {
    rimMat.color.copy(floor ? AGENT_RIM : talking ? colour : RIM_LIGHT);
  }, [talking, floor, colour, rimMat]);

  useFrame(({ camera }, rawDt) => {
    const g = holder.current;
    const a = anchor.current;
    const b = marks.current;
    if (!g || !a || !b) return;
    const dist = camera.position.distanceTo(a.position);
    g.visible = a.visible && dist <= MAX_DISTANCE;
    b.visible = g.visible;
    if (!g.visible) return;
    // A camera on but no picture: take its subscription again after a while.
    if (track && !live?.ready) {
      waiting.current += Math.min(rawDt, 0.1);
      if (waiting.current > NO_PICTURE_S) {
        waiting.current = 0;
        refreshCamera(id);
      }
    } else waiting.current = 0;
    head.current ??= headBone(a);
    // Height: the head bone over the body's origin (last frame's pose), plus the gap and half the disc.
    let headTop = FALLBACK_HEAD;
    if (head.current) {
      head.current.getWorldPosition(v.head);
      a.getWorldPosition(v.anchor);
      headTop = v.head.y - v.anchor.y + HEAD_BONE_TO_TOP;
    }
    // Near their own seat at the table: full size; elsewhere the head bubble's.
    const seat = meetingStore.get().view?.present.find((p) => p.id === id)?.seat ?? null;
    let near = false;
    if (seat !== null) {
      const s = MEETING_SEATS[seat];
      const [sx, sz] = lotPoint(HQ, s.x, s.z);
      near = Math.hypot(a.position.x - sx, a.position.z - sz) <= DISC_NEAR_SEAT;
    }
    const want = near ? DISC_SIZE : DISC_AWAY_SIZE;
    const k = 1 - Math.exp(-Math.min(rawDt, 0.1) / (SIZE_EASE / 3));
    size.current += (want - size.current) * k;
    const d = size.current;
    g.scale.setScalar(d);
    g.position.set(0, headTop + DISC_GAP + d / 2, 0);
    // Upright, turned to the viewer round its vertical axis only (the holder sits in the follow group, at the person).
    const yaw = Math.atan2(camera.position.x - a.position.x, camera.position.z - a.position.z);
    g.rotation.set(0, yaw, 0);
    // The marks: in the gap, sized with the disc.
    const scale = d / DISC_SIZE;
    b.scale.setScalar(scale);
    b.position.set(0, headTop + (DISC_GAP * scale) / 2, 0);
    b.rotation.set(0, yaw, 0);
  });

  return (
    <>
      <group ref={holder} visible={false}>
        <mesh geometry={geo.rim} material={rimMat} />
        <mesh geometry={geo.shade} material={shadeMat} />
        <mesh geometry={geo.face} material={picture ? faceMat : placeholder} />
        <mesh geometry={geo.face} material={label.material} position-z={0.0025} renderOrder={3} />
      </group>
      <group ref={marks} visible={false}>
        <mesh geometry={geo.badge} material={badgeMaterial("mic", micOn)} position-x={-BADGE.apart / 2} scale={BADGE.size} renderOrder={3} />
        <mesh geometry={geo.badge} material={badgeMaterial("cam", picture || !!track)} position-x={BADGE.apart / 2} scale={BADGE.size} renderOrder={3} />
      </group>
    </>
  );
}
