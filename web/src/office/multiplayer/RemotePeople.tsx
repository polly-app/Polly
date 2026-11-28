// Other people in the shared office, drawn with the existing Character code (its own detail tiers
// apply), each with a person tag. Only people in the player's space are drawn. Motion comes from
// the interpolation track every frame; the body clip is React state, changed only when it changes.
//
// PresenceSender also lives here: it reads the player each frame and sends on change, 10 Hz max.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Group } from "three";
import { sameSpace, type Space } from "../../shared/net";
import { Character } from "../characters/Character";
import { avatarById } from "../characters/catalog";
import { createMotion } from "../characters/pose";
import { createRiderPose } from "../characters/riderIk";
import { remoteRider, remoteScooter, rideShare } from "../explore/ride/rideController";
import { rideBodies } from "../explore/ride/rideWorld";
import { Scooter } from "../explore/ride/Scooters";
import { type ScooterSync, scooterPose } from "../explore/ride/scooterState";
import { playerMotion, playerPose } from "../explore/Explorer";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { INTERP_DELAY_MS, sample, serverNow } from "./interp";
import { animFor, type Draft, shouldSend } from "./localState";
import { clock, type LivePeer, peers, presence, sendState, usePresence } from "./session";
import { spaceFor } from "./space";
import { VoiceMarks, VoiceTagMark } from "../voice/VoiceMarks";
import { useDiscShows } from "../meeting/CameraDisc";
import "./multiplayer.css";

/** People vanish this long into a reconnect (they freeze before that). */
const RECONNECT_HIDE_MS = 5000;

const mySpace = (): Space => spaceFor(interiorSession.active, interiorStore.get().building, interiorSession.level);

/** The player's space as React state, so the drawn set changes when the player changes floor. */
function useMySpace(): Space {
  const key = useSyncExternalStore(interiorStore.subscribe, () => {
    const s = interiorStore.get();
    return s.active ? `${s.building}|${s.level}` : "island";
  });
  return useMemo(() => {
    if (key === "island") return { k: "island" };
    const [b, l] = key.split("|");
    return spaceFor(true, b, Number(l));
  }, [key]);
}

function PersonTag({ id, name, owner }: { id: string; name: string; owner: boolean }) {
  // On the Meeting floor a camera disc carries the name instead (spec meetings).
  const disc = useDiscShows(id);
  if (disc) return null;
  return (
    <div className="person-tag">
      <span className="person-tag-dot" />
      {name}
      {owner && <span className="person-tag-owner">Owner</span>}
      <VoiceTagMark id={id} />
    </div>
  );
}

function RemotePerson({ peer }: { peer: LivePeer }) {
  const group = useRef<Group>(null);
  const motion = useRef(createMotion());
  const [clip, setClip] = useState<ReturnType<typeof animFor>>("idle");
  const appearance = useMemo(() => ({ avatar: avatarById(peer.look.avatar).id, badge: null }), [peer.look.avatar]);
  const label = useMemo(() => <PersonTag id={peer.id} name={peer.name} owner={peer.owner} />, [peer.id, peer.name, peer.owner]);
  // Their scooter, when they have one out, and their place on it.
  const scooter = useMemo(() => ({ pose: scooterPose(0, 0, 0), shown: false, x: 0, z: 0 }), []);
  const riderPose = useMemo(() => createRiderPose(), []);
  const scooterSync = useMemo<ScooterSync>(() => ({ draw: null }), []);
  useEffect(() => () => void rideBodies.delete(peer.id), [peer.id]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const v = sample(peer.track, serverNow(clock, performance.now()) - INTERP_DELAY_MS);
    const reconnecting = presence.get().reconnectingSince;
    const hidden = !v || !sameSpace(v.sp, mySpace()) || (reconnecting !== null && performance.now() - reconnecting > RECONNECT_HIDE_MS);
    g.visible = !hidden;
    scooter.shown = !hidden && !!v?.sc && v.sp.k === "island";
    if (!v || hidden) {
      rideBodies.delete(peer.id);
      return;
    }
    if (scooter.shown && v.sc) {
      const moved = Math.hypot(v.sc[0] - scooter.x, v.sc[2] - scooter.z);
      scooter.x = v.sc[0];
      scooter.z = v.sc[2];
      remoteScooter(v.sc, scooter.pose, moved < 2 ? moved : 0);
    }
    const riding = scooter.shown && remoteRider(scooter.pose, v.rd, g, riderPose);
    scooter.pose.ridden = riding;
    // Their scooter drawn from this frame's pose too, so their body sits on it, not ahead of it.
    scooterSync.draw?.();
    motion.current.rider = riding ? riderPose : null;
    // Their limbs on this frame's bar, if their body was posed before this ran.
    motion.current.refreshRider?.();
    if (!riding) {
      g.position.set(v.x, v.y, v.z);
      g.rotation.set(0, v.yaw, 0);
    }
    rideBodies.set(peer.id, { x: g.position.x, z: g.position.z });
    motion.current.speed = riding ? 0 : v.spd;
    motion.current.air = riding ? 0 : v.air;
    const anim = riding ? "idle" : v.anim;
    if (anim !== clip) setClip(anim);
  });

  return (
    <>
      <Character groupRef={group} appearance={appearance} action={clip} motion={motion} label={label} />
      <Scooter pose={() => (scooter.shown ? scooter.pose : null)} sync={scooterSync} />
      {/* Talking ring and camera bubble (voice-and-boardroom). */}
      <VoiceMarks id={peer.id} name={peer.name} anchor={group} />
    </>
  );
}

/** Everyone else in the office who is in the player's space. Mount inside the Canvas. */
export function RemotePeople() {
  const { people, status } = usePresence();
  const space = useMySpace();
  const [, setMoves] = useState(0);
  if (status === "idle" || status === "refused") return null;
  // Peers whose last known space differs are skipped here; per-frame checks catch moves between.
  const here = people.filter((p) => {
    const s = peers.get(p.id)?.track.samples.at(-1)?.s.sp;
    return s ? sameSpace(s, space) : false;
  });
  return (
    <group>
      {here.map((p) => {
        const live = peers.get(p.id);
        return live ? <RemotePerson key={p.id} peer={live} /> : null;
      })}
      <SpaceWatcher onChange={() => setMoves((n) => n + 1)} />
    </group>
  );
}

/**
 * Re-renders RemotePeople when someone changes space, so they mount or unmount with the floor.
 * Polls the tracks a few times a second rather than on every batch.
 */
function SpaceWatcher({ onChange }: { onChange: () => void }) {
  const last = useRef("");
  const since = useRef(0);
  useFrame((_, dt) => {
    since.current += dt;
    if (since.current < 0.25) return;
    since.current = 0;
    let key = "";
    for (const p of peers.values()) {
      const s = p.track.samples.at(-1)?.s.sp;
      key += `${p.id}=${s ? (s.k === "island" ? "i" : `${s.id}:${s.level}`) : "-"};`;
    }
    if (key !== last.current) {
      last.current = key;
      onChange();
    }
  });
  return null;
}

/** Sends the player's own state while in an office. Mount inside the Canvas. */
export function PresenceSender() {
  const last = useRef<{ draft: Draft; at: number } | null>(null);
  const { status } = usePresence();
  useFrame(() => {
    if (status !== "live") {
      last.current = null;
      return;
    }
    const now = performance.now();
    const draft: Draft = {
      x: playerPose.x,
      y: playerPose.y,
      z: playerPose.z,
      yaw: playerPose.yaw,
      anim: animFor(playerMotion.clip),
      spd: playerMotion.speed,
      air: playerMotion.air,
      sp: mySpace(),
      ...rideShare(),
    };
    if (!shouldSend(last.current, draft, now)) return;
    const { x, y, z, ...rest } = draft;
    if (sendState({ p: [x, y, z], ...rest })) last.current = { draft, at: now };
  });
  return null;
}
