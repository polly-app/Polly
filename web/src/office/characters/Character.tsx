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
  Frustum,
  type Group,
  Matrix4,
  LoopRepeat,
  type Mesh,
  type Object3D,
  Sphere,
  Vector3,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Appearance } from "./appearance";
import { disposeGroup, makeBadge } from "./accessories";
import { mountChest, rigTemplate } from "./rigTemplate";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender, LOCOMOTION, PLAYER_CLIPS, type PlayClip } from "./catalog";
import { createCadence, stepCadence, type Tier, tierFor } from "./detailTier";
import { registerLabel, unregisterLabel } from "./LabelLayer";
import { AssetGLTFLoader, configureLoaders } from "./loaders";
import { prepareAvatar, updateCharacterLight } from "./materials";
import { interiorSession } from "../interior/interiorStore";
import { applyPose, findBones, type Motion, readBowlHand } from "./pose";
import { applyRider, restoreClipPose } from "./riderIk";
import { registerBlob, unregisterBlob } from "../world/shadows/BlobShadows";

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

/** The bone the name tag floats over (every avatar is a Biped rig; GLTF loading may turn its spaces to underscores). */
const HEAD_BONE = "Bip01 Head";
const LOCOMOTION_FADE = 0.22;
/**
 * Fastest a walk or run clip plays relative to its own pace: the player's walk (WALK_SPEED) is
 * the brisk clip at about 2.2x, and a clip held below the body's speed would slide the feet.
 */
const MAX_STRIDE_RATE = 2.4;
const ACTION_FADE = 0.35;
/**
 * Into or out of the sit clip. There is no sit-down clip, so the cross-fade is the movement: it
 * runs as long as the body takes to lower (agentBehavior.ts: SEAT_TIME x (1 - SEAT_STEP)).
 */
const SIT_FADE = 0.9;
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

export function Character({ appearance, action, position, rotationY = 0, phase = 0, ring, label, groupRef, motion }: Props) {
  const entry = avatarById(appearance.avatar);
  configureLoaders(useThree((s) => s.gl));
  const gltf = useLoader(AssetGLTFLoader, avatarUrl(entry.id));
  const clips = useClips(entry.gender);

  const rig = useMemo(() => {
    // Bounds, chest mount and trimmed clips are measured once per avatar (rigTemplate.ts); a copy
    // only clones, prepares its materials and hangs its mount.
    const t = rigTemplate(gltf.scene, clips);
    const root = cloneSkinned(gltf.scene); // Rocketbox avatars face +Z after export.
    const meshes = prepareAvatar(root);
    const mounts = mountChest(root, t);
    const mixer = new AnimationMixer(root);
    return { root, meshes, bounds: t.bounds, mixer, mounts, playable: t.playable, speeds: t.speeds, bones: findBones(root) };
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
  // A speed-driven body walks and runs on its own clips (catalog.ts PLAYER_CLIPS).
  const driven = motion !== undefined;
  const clipOf = useCallback((name: ClipName): PlayClip => (driven ? (PLAYER_CLIPS[name] ?? name) : name), [driven]);
  useEffect(() => {
    const next = rig.mixer.clipAction(rig.playable[clipOf(action)]);
    const prevName = current.current;
    const prev = prevName ? rig.mixer.clipAction(rig.playable[clipOf(prevName)]) : null;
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
    const fade = stride ? LOCOMOTION_FADE : action === "sit" || prevName === "sit" ? SIT_FADE : ACTION_FADE;
    if (prev) next.crossFadeFrom(prev, fade, false);
    current.current = action;
  }, [rig, action, phase, clipOf]);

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

  // When the skeleton was last posed (the clock's time that frame), and whether the rider layer
  // is on it, for Motion.refreshRider.
  const posedAt = useRef(-1);
  const riderOn = useRef(false);
  const clock = useThree((s) => s.clock);
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    // The shared character rim light, eased once per frame (the first character to run does it).
    updateCharacterLight(state.gl.info.render.frame, dt, interiorSession.active);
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
        const clip = clipOf(name);
        const a = rig.mixer.existingAction(rig.playable[clip]);
        const natural = rig.speeds[clip];
        if (a && natural > 0.1) a.timeScale = Math.min(Math.max(m.speed / natural, 0.55), MAX_STRIDE_RATE);
      }
      // In the air the clip nearly holds, so the pose layer reads as a jump rather than a run.
      rig.mixer.timeScale = 1 - 0.75 * Math.min(m.air, 1);
    }
    const apply = stepCadence(cadence.current, tier, dt);
    if (apply > 0) {
      rig.mixer.update(apply);
      // The pose layer adds to the clip's pose, so it runs only after a mixer update.
      if (m) applyPose(rig.root, rig.bones, m);
      if (m?.bowl) {
        // The bowling ball follows the posed hand (games/bowling).
        rig.root.updateMatrixWorld(true);
        readBowlHand(rig.bones, m.bowl);
        m.bowl.onPosed?.();
      }
      riderOn.current = !!(m?.rider && outer.current);
      if (m?.rider && outer.current) applyRider(rig.root, outer.current, m.rider);
      posedAt.current = state.clock.elapsedTime;
    }
  });

  // The rider pose again with targets written after this frame's posing (Motion.refreshRider).
  useEffect(() => {
    const live = motion?.current;
    if (!live) return;
    const refresh = () => {
      if (posedAt.current !== clock.elapsedTime) return;
      const g = outer.current;
      if (live.rider && g) {
        applyRider(rig.root, g, live.rider, riderOn.current);
        riderOn.current = true;
      } else if (riderOn.current) {
        restoreClipPose(rig.root);
        riderOn.current = false;
      }
    };
    live.refreshRider = refresh;
    return () => {
      if (live.refreshRider === refresh) live.refreshRider = null;
    };
  }, [motion, rig, clock]);

  // The label, drawn by LabelLayer above the outer group. Registered while there is one; updating
  // the content keeps the same element, so the label does not fade out and in again.
  const labelId = useId();
  useEffect(() => {
    if (label && outer.current) registerLabel(labelId, label, outer.current, undefined, rig.root.getObjectByName(HEAD_BONE) ?? rig.root.getObjectByName(HEAD_BONE.replace(/ /g, "_")) ?? null);
    else unregisterLabel(labelId);
  }, [label, labelId, rig]);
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
