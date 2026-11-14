// One animated Rocketbox person: cloned skinned avatar, per-character materials (garment colours
// via a mask), bone-mounted accessories, and an animation mixer that cross-fades between clips.

import { Html, useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  AnimationClip,
  AnimationMixer,
  FileLoader,
  type Group,
  type KeyframeTrack,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  type Texture,
  TextureLoader,
  VectorKeyframeTrack,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Appearance } from "./appearance";
import { createMounts, disposeGroup, makeBadge, makeGlasses, makeHeadset } from "./accessories";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender, type GarmentMeta, maskMetaUrl, maskUrl } from "./catalog";
import { type OutfitUniforms, prepareMaterial } from "./materials";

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

function useGarmentMask(id: string): { mask: Texture; meta: GarmentMeta } {
  const texture = useLoader(TextureLoader, maskUrl(id));
  const json = useLoader(FileLoader, maskMetaUrl(id)) as string;
  return useMemo(() => {
    // Same UV convention as the glTF textures (no flip); raw data, not colour.
    if (texture.flipY) {
      texture.flipY = false;
      texture.needsUpdate = true;
    }
    return { mask: texture, meta: JSON.parse(json) as GarmentMeta };
  }, [texture, json]);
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
  const { mask, meta } = useGarmentMask(entry.id);

  const rig = useMemo(() => {
    const root = cloneSkinned(gltf.scene); // Rocketbox avatars face +Z after export.
    let body: SkinnedMesh | null = null;
    const outfits: OutfitUniforms[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const prepared = list.map((m) => {
        const p = prepareMaterial(m);
        if (p.outfit) outfits.push(p.outfit);
        return p.material;
      });
      mesh.material = Array.isArray(mesh.material) ? prepared : prepared[0];
      // The loader splits the avatar into one mesh per material; the clothing ("_body") one is the body.
      const isBody = list.some((m) => m.name.toLowerCase().endsWith("_body"));
      if ((mesh as SkinnedMesh).isSkinnedMesh && (isBody || !body)) body = mesh as SkinnedMesh;
    });
    // Garment mask + per-garment brightness, so chosen colours land only on clothing.
    outfits.forEach((u) => {
      u.uMask.value = mask;
      u.uLum.value.set(meta.top.lum, meta.bottom.lum, meta.shoes.lum);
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
    return { root, mounts, mixer, playable, outfits };
  }, [gltf, clips, mask, meta]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

  // Appearance -> uniforms (instant, no shader recompile).
  useLayoutEffect(() => {
    const { top, bottom, shoes } = appearance.outfit;
    for (const u of rig.outfits) {
      u.uUse.value.set(top ? 1 : 0, bottom ? 1 : 0, shoes ? 1 : 0);
      if (top) u.uTopColor.value.set(top);
      if (bottom) u.uBottomColor.value.set(bottom);
      if (shoes) u.uShoesColor.value.set(shoes);
    }
  }, [rig, appearance.outfit]);

  // Accessories on bone mounts.
  useLayoutEffect(() => {
    const added: Object3D[] = [];
    const mount = (parent: Object3D, obj: Object3D) => {
      obj.traverse((m) => (m.castShadow = true));
      parent.add(obj);
      added.push(obj);
    };
    if (appearance.glasses && !entry.builtInGlasses) mount(rig.mounts.face, makeGlasses());
    if (appearance.headset) mount(rig.mounts.face, makeHeadset(appearance.badge ?? "#7717ef"));
    if (appearance.badge) mount(rig.mounts.chest, makeBadge(appearance.badge));
    return () => added.forEach(disposeGroup);
  }, [rig, entry.builtInGlasses, appearance.glasses, appearance.headset, appearance.badge]);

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
