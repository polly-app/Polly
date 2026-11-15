// One animated Rocketbox person: cloned skinned avatar shown as authored, a bone-mounted badge for
// agents, and an animation mixer that cross-fades between clips.

import { Html, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  AnimationClip,
  AnimationMixer,
  type Group,
  type KeyframeTrack,
  LoopRepeat,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Appearance } from "./appearance";
import { createMounts, disposeGroup, makeBadge } from "./accessories";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender, LOCOMOTION } from "./catalog";
import { prepareMaterial } from "./materials";
import { applyPose, findBones, type Motion } from "./pose";

/** Ground speed (m/s) the clip's root moves at, measured before the root is pinned. */
function rootSpeed(track: KeyframeTrack | undefined, scale: number, duration: number): number {
  if (!track || duration <= 0) return 0;
  const v = track.values;
  const n = v.length / 3;
  return (Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]) * scale) / duration;
}

/**
 * Rocketbox walk clips still move the root bone forward (~1.2 m per cycle) and snap back on loop.
 * We move characters ourselves, so pin the root's horizontal position and keep only its bob.
 */
function inPlace(track: KeyframeTrack): KeyframeTrack {
  if (track.name !== "Bip01.position") return track;
  const v = track.values.slice();
  for (let i = 0; i < v.length; i += 3) {
    v[i] = v[0];
    v[i + 2] = v[2];
  }
  return new VectorKeyframeTrack(track.name, Array.from(track.times), Array.from(v));
}

function useClips(gender: Gender): Record<ClipName, AnimationClip> {
  const gltfs = useGLTF(CLIP_NAMES.map((c) => clipUrl(gender, c)));
  return useMemo(() => {
    const out = {} as Record<ClipName, AnimationClip>;
    CLIP_NAMES.forEach((name, i) => {
      out[name] = gltfs[i].animations[0];
    });
    return out;
  }, [gltfs]);
}

type Props = {
  appearance: Appearance;
  action: ClipName;
  position?: [number, number, number];
  rotationY?: number;
  /** Start the clip at a random-looking point so groups don't move in lockstep. */
  phase?: number;
  /** Optional floating marker colour (agents show their harness colour). */
  ring?: string | null;
  label?: ReactNode;
  groupRef?: React.Ref<Group>;
  /** Live motion (the player): speed-matched walk/run playback and the jump/landing pose. */
  motion?: { current: Motion };
};

const LOCOMOTION_FADE = 0.22;
const ACTION_FADE = 0.35;

export function Character({ appearance, action, position, rotationY = 0, phase = 0, ring, label, groupRef, motion }: Props) {
  const entry = avatarById(appearance.avatar);
  const gltf = useGLTF(avatarUrl(entry.id));
  const clips = useClips(entry.gender);

  const rig = useMemo(() => {
    const root = cloneSkinned(gltf.scene); // Rocketbox avatars face +Z after export.
    let body: SkinnedMesh | null = null;
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const prepared = list.map(prepareMaterial);
      mesh.material = Array.isArray(mesh.material) ? prepared : prepared[0];
      // The loader splits the avatar into one mesh per material; the clothing ("_body") one is the body.
      const isBody = list.some((m) => m.name.toLowerCase().endsWith("_body"));
      if ((mesh as SkinnedMesh).isSkinnedMesh && (isBody || !body)) body = mesh as SkinnedMesh;
    });
    const mounts = createMounts(root, body!);
    const mixer = new AnimationMixer(root);
    // Root-bone units to metres (the armature may be scaled, e.g. exported in centimetres).
    root.updateMatrixWorld(true);
    const hips = root.getObjectByName("Bip01");
    const unit = hips?.parent ? hips.parent.getWorldScale(new Vector3()).x : 1;
    // Animation files carry extra finger/face bones; keep only tracks this avatar can play.
    const playable = {} as Record<ClipName, AnimationClip>;
    const speeds = {} as Record<ClipName, number>;
    for (const name of CLIP_NAMES) {
      const src = clips[name];
      const kept = src.tracks.filter((t) => root.getObjectByName(t.name.slice(0, t.name.lastIndexOf("."))));
      speeds[name] = rootSpeed(kept.find((t) => t.name === "Bip01.position"), unit, src.duration);
      playable[name] = new AnimationClip(name, src.duration, kept.map(inPlace));
    }
    return { root, mounts, mixer, playable, speeds, bones: findBones(root) };
  }, [gltf, clips]);

  // On unmount: stop the mixer and free the materials cloned for this copy (the textures and the
  // geometry belong to the cached GLB and stay). Floors mount and unmount agents on every ride.
  useEffect(
    () => () => {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.root);
      rig.root.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
      });
    },
    [rig],
  );

  // Agent badge on the chest mount.
  useLayoutEffect(() => {
    const added: Object3D[] = [];
    const mount = (parent: Object3D, obj: Object3D) => {
      obj.traverse((m) => (m.castShadow = true));
      parent.add(obj);
      added.push(obj);
    };
    if (appearance.badge) mount(rig.mounts.chest, makeBadge(appearance.badge));
    return () => added.forEach(disposeGroup);
  }, [rig, appearance.badge]);

  // Cross-fade to the requested clip. Walk and run swap at the same point of the stride, so the
  // feet don't skip; their timeScale is driven per frame from the motion speed.
  const current = useRef<ClipName | null>(null);
  useEffect(() => {
    const next = rig.mixer.clipAction(rig.playable[action]);
    const prevName = current.current;
    const prev = prevName ? rig.mixer.clipAction(rig.playable[prevName]) : null;
    if (prev === next) {
      // Same clip (e.g. StrictMode re-running effects after stopAllAction): make sure it plays.
      if (!next.isRunning()) next.reset().fadeIn(0.2).play();
      return;
    }
    const stride = LOCOMOTION.includes(action) && prevName !== null && LOCOMOTION.includes(prevName);
    const fromPhase = prev ? prev.time / prev.getClip().duration : 0;
    next.reset();
    next.setLoop(LoopRepeat, Infinity);
    next.timeScale = 1;
    next.time = (stride ? fromPhase : prev ? 0 : phase % 1) * next.getClip().duration;
    next.play();
    if (prev) next.crossFadeFrom(prev, stride ? LOCOMOTION_FADE : ACTION_FADE, false);
    current.current = action;
  }, [rig, action, phase]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const m = motion?.current;
    if (m) {
      for (const name of LOCOMOTION) {
        const a = rig.mixer.existingAction(rig.playable[name]);
        const natural = rig.speeds[name];
        if (a && natural > 0.1) a.timeScale = Math.min(Math.max(m.speed / natural, 0.55), 1.8);
      }
      // In the air the clip nearly holds, so the pose layer reads as a jump rather than a run.
      rig.mixer.timeScale = 1 - 0.75 * Math.min(m.air, 1);
    }
    rig.mixer.update(dt);
    if (m) applyPose(rig.root, rig.bones, m);
  });

  return (
    <group ref={groupRef} position={position} rotation-y={rotationY}>
      <primitive object={rig.root} />
      {ring && <StatusRing color={ring} />}
      {label && (
        <Html position={[0, 2.25, 0]} center distanceFactor={7} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          {label}
        </Html>
      )}
    </group>
  );
}

function StatusRing({ color }: { color: string }) {
  const ref = useRef<Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    ref.current.rotation.z = state.clock.elapsedTime * 0.8;
    ref.current.position.y = 2.02 + Math.sin(state.clock.elapsedTime * 2) * 0.02;
  });
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} position={[0, 2.02, 0]}>
      <torusGeometry args={[0.16, 0.012, 8, 40]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.4} toneMapped={false} />
    </mesh>
  );
}
