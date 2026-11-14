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
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  VectorKeyframeTrack,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Appearance } from "./appearance";
import { createMounts, disposeGroup, makeBadge } from "./accessories";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender } from "./catalog";
import { prepareMaterial } from "./materials";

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
};

export function Character({ appearance, action, position, rotationY = 0, phase = 0, ring, label, groupRef }: Props) {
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
    // Animation files carry extra finger/face bones; keep only tracks this avatar can play.
    const playable = {} as Record<ClipName, AnimationClip>;
    for (const name of CLIP_NAMES) {
      const src = clips[name];
      const tracks = src.tracks
        .filter((t) => root.getObjectByName(t.name.slice(0, t.name.lastIndexOf("."))))
        .map(inPlace);
      playable[name] = new AnimationClip(name, src.duration, tracks);
    }
    return { root, mounts, mixer, playable };
  }, [gltf, clips]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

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

  // Cross-fade to the requested clip.
  const current = useRef<ClipName | null>(null);
  useEffect(() => {
    const next = rig.mixer.clipAction(rig.playable[action]);
    const prev = current.current ? rig.mixer.clipAction(rig.playable[current.current]) : null;
    next.reset();
    if (!prev) next.time = (phase % 1) * next.getClip().duration;
    next.play();
    if (prev && prev !== next) next.crossFadeFrom(prev, 0.35, true);
    current.current = action;
  }, [rig, action, phase]);

  useFrame((_, dt) => rig.mixer.update(Math.min(dt, 0.1)));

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
