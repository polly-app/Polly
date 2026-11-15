// One animated Rocketbox person: cloned skinned avatar shown as authored, a bone-mounted badge for
// agents, and an animation mixer that cross-fades between clips.
//
// Detail by distance (Requirement 9): each frame the character tests a bounding sphere (bind-pose
// bounds + 0.3 m) against the camera frustum and picks a tier. Near characters update their
// skeleton every frame; far ones at 20 Hz and draw with mip-biased materials; offscreen ones are
// not drawn and their skeleton is not updated, while their animation time keeps running, so they
// come back in the right pose. The tier hides an inner group, so `groupRef` stays the caller's.
// The label (Requirement 10) is drawn by LabelLayer.

import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { type ReactNode, type Ref, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Frustum,
  type Group,
  Matrix4,
  type KeyframeTrack,
  LoopRepeat,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  Sphere,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Appearance } from "./appearance";
import { createMounts, disposeGroup, makeBadge } from "./accessories";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender, LOCOMOTION } from "./catalog";
import { createCadence, stepCadence, type Tier, tierFor } from "./detailTier";
import { registerLabel, unregisterLabel } from "./LabelLayer";
import { AssetGLTFLoader, configureLoaders } from "./loaders";
import { prepareAvatar } from "./materials";
import { applyPose, findBones, type Motion } from "./pose";
import { registerBlob, unregisterBlob } from "../world/shadows/BlobShadows";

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
  const gltfs = useLoader(AssetGLTFLoader, CLIP_NAMES.map((c) => clipUrl(gender, c)));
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
  groupRef?: Ref<Group>;
  /** Live motion (the player): speed-matched walk/run playback and the jump/landing pose. */
  motion?: { current: Motion };
};

const LOCOMOTION_FADE = 0.22;
const ACTION_FADE = 0.35;
/** Margin added to the bind-pose bounds for the frustum test (arms swing out, clips lean). */
const BOUNDS_MARGIN = 0.3;

// One frustum per frame, shared by every character.
const frustum = new Frustum();
const viewProj = new Matrix4();
let frustumFrame = -1;
function frameFrustum(camera: { matrixWorldInverse: Matrix4; projectionMatrix: Matrix4; updateMatrixWorld(): void }, frame: number): Frustum {
  if (frame !== frustumFrame) {
    frustumFrame = frame;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }
  return frustum;
}
const sphere = new Sphere();

/** Bind-pose bounds of the avatar in its root's frame, as a sphere (centre height and radius). */
function boundsOf(root: Object3D): { centerY: number; radius: number } {
  root.updateMatrixWorld(true);
  const box = new Box3();
  const part = new Box3();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
  });
  if (box.isEmpty()) return { centerY: 0.9, radius: 1.2 };
  const size = box.getSize(new Vector3());
  const c = box.getCenter(new Vector3());
  return { centerY: c.y, radius: size.length() / 2 + Math.hypot(c.x, c.z) + BOUNDS_MARGIN };
}

export function Character({ appearance, action, position, rotationY = 0, phase = 0, ring, label, groupRef, motion }: Props) {
  const entry = avatarById(appearance.avatar);
  configureLoaders(useThree((s) => s.gl));
  const gltf = useLoader(AssetGLTFLoader, avatarUrl(entry.id));
  const clips = useClips(entry.gender);

  const rig = useMemo(() => {
    const root = cloneSkinned(gltf.scene); // Rocketbox avatars face +Z after export.
    const meshes = prepareAvatar(root);
    let body: SkinnedMesh | null = null;
    for (const { mesh } of meshes) {
      // The loader splits the avatar into one mesh per material; the clothing ("_body") one is the body.
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const isBody = list.some((m) => m.name.toLowerCase().endsWith("_body"));
      if ((mesh as SkinnedMesh).isSkinnedMesh && (isBody || !body)) body = mesh as SkinnedMesh;
    }
    const bounds = boundsOf(root);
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
    return { root, meshes, bounds, mixer, mounts, playable, speeds, bones: findBones(root) };
  }, [gltf, clips]);

  // On unmount: stop the mixer and free the materials cloned for this copy (the textures and the
  // geometry belong to the cached GLB and stay). Floors mount and unmount agents on every ride.
  useEffect(
    () => () => {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.root);
      // Far variants are disposed with their near material.
      for (const { near } of rig.meshes) for (const m of Array.isArray(near) ? near : [near]) m.dispose();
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

  // Our own handle on the outer group (the caller may hold `groupRef` too) and the tiered body.
  const outer = useRef<Group | null>(null);
  const setOuter = useCallback(
    (g: Group | null) => {
      outer.current = g;
      if (typeof groupRef === "function") groupRef(g);
      else if (groupRef) (groupRef as { current: Group | null }).current = g;
    },
    [groupRef],
  );
  const body = useRef<Group>(null);
  const cadence = useRef(createCadence());
  const shown = useRef<Tier>("near");
  const centre = useMemo(() => new Vector3(), []);

  // The soft ground blob, which takes over from the real shadow outside the sun's cascade.
  const blobId = useId();
  useEffect(() => {
    const feet = new Vector3();
    registerBlob(
      blobId,
      () => {
        outer.current?.getWorldPosition(feet);
        return feet;
      },
      { radius: 0.45, visible: () => drawn(outer.current) },
    );
    return () => unregisterBlob(blobId);
  }, [blobId]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const g = outer.current;
    let tier: Tier = "near";
    if (g && !drawn(g)) {
      // On a floor the cache keeps mounted but hidden: nothing to see, nothing to animate.
      tier = "offscreen";
    } else if (g && !motion) {
      // The player (with `motion`) is always near the follow camera: it stays at full detail.
      g.getWorldPosition(centre);
      centre.y += rig.bounds.centerY * g.scale.y;
      sphere.set(centre, rig.bounds.radius);
      const inFrustum = frameFrustum(state.camera, state.gl.info.render.frame).intersectsSphere(sphere);
      tier = tierFor(inFrustum, centre.distanceTo(state.camera.position));
    }
    if (tier !== shown.current) {
      if (body.current) body.current.visible = tier !== "offscreen";
      if (tier !== "offscreen") for (const mm of rig.meshes) mm.mesh.material = tier === "far" ? mm.far : mm.near;
      shown.current = tier;
    }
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
    const apply = stepCadence(cadence.current, tier, dt);
    if (apply > 0) {
      rig.mixer.update(apply);
      // The pose layer adds to the clip's pose, so it runs only after a mixer update.
      if (m) applyPose(rig.root, rig.bones, m);
    }
  });

  // The label, drawn by LabelLayer above the outer group. Registered while there is one; updating
  // the content keeps the same element, so the label does not fade out and in again.
  const labelId = useId();
  useEffect(() => {
    if (label && outer.current) registerLabel(labelId, label, outer.current);
    else unregisterLabel(labelId);
  }, [label, labelId]);
  useEffect(() => () => unregisterLabel(labelId), [labelId]);

  return (
    <group ref={setOuter} position={position} rotation-y={rotationY}>
      <group ref={body}>
        <primitive object={rig.root} />
        {ring && <StatusRing color={ring} />}
      </group>
    </group>
  );
}

/** True when the object and all its parents are visible (a hidden cached floor hides its people). */
function drawn(o: Object3D | null): boolean {
  if (!o) return false;
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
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
