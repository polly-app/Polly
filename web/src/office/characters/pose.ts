// Procedural pose layer for moves the Rocketbox library has no clip for (jumping and landing).
// Applied every frame after the animation mixer, as extra bone rotations on top of whatever clip
// is playing. Axes are given in the character's own frame (+Z forward, +Y up, +X to its left) and
// converted to each bone's parent frame, so it works whatever the bones' local axes are.

import { type Object3D, Quaternion, Vector3 } from "three";
import type { RiderPose } from "./riderIk";

/** Live motion state an owner (the explore controller) writes and the character reads. */
export type Motion = {
  /** Ground speed in m/s; walk and run clips play at the rate that matches it. */
  speed: number;
  /** 0 on the ground, up to 1 for a full tuck in the air. */
  air: number;
  /** 0..1, a knees-bent squat: on take-off and on landing. */
  crouch: number;
  /** Riding the scooter (or getting on or off it): limbs pinned by IK (riderIk.ts). */
  rider: RiderPose | null;
};

export const createMotion = (): Motion => ({ speed: 0, air: 0, crouch: 0, rider: null });

type Bones = {
  hips: Object3D | null;
  spine: Object3D | null;
  thighs: [Object3D | null, Object3D | null];
  calves: [Object3D | null, Object3D | null];
  feet: [Object3D | null, Object3D | null];
  upperArms: [Object3D | null, Object3D | null];
  forearms: [Object3D | null, Object3D | null];
};

/** GLTFLoader turns spaces in node names into underscores; accept both. */
function find(root: Object3D, name: string): Object3D | null {
  return root.getObjectByName(name.replace(/ /g, "_")) ?? root.getObjectByName(name) ?? null;
}

export function findBones(root: Object3D): Bones {
  const pair = (bone: string): [Object3D | null, Object3D | null] => [
    find(root, `Bip01 L ${bone}`),
    find(root, `Bip01 R ${bone}`),
  ];
  return {
    hips: find(root, "Bip01"),
    spine: find(root, "Bip01 Spine1"),
    thighs: pair("Thigh"),
    calves: pair("Calf"),
    feet: pair("Foot"),
    upperArms: pair("UpperArm"),
    forearms: pair("Forearm"),
  };
}

const LEFT = new Vector3(1, 0, 0);
const RIGHT = new Vector3(-1, 0, 0);
const FORWARD = new Vector3(0, 0, 1);
const BACK = new Vector3(0, 0, -1);

const rootQ = new Quaternion();
const parentQ = new Quaternion();
const delta = new Quaternion();
const axis = new Vector3();
const hipsWorld = new Vector3();

/** Rotates `bone` by `angle` about an axis given in the character frame. */
function bend(bone: Object3D | null, characterAxis: Vector3, angle: number) {
  if (!bone?.parent || Math.abs(angle) < 1e-4) return;
  bone.parent.getWorldQuaternion(parentQ);
  axis.copy(characterAxis).applyQuaternion(rootQ).applyQuaternion(parentQ.invert());
  delta.setFromAxisAngle(axis, angle);
  bone.quaternion.premultiply(delta);
}

/**
 * Air: legs tucked (thighs forward, knees bent), arms lifted out for balance, slight lean.
 * Crouch: a squat, with the hips lowered so the feet stay roughly on the ground.
 */
export function applyPose(root: Object3D, bones: Bones, m: Motion) {
  const air = Math.min(Math.max(m.air, 0), 1);
  const crouch = Math.min(Math.max(m.crouch, 0), 1);
  if (air < 0.001 && crouch < 0.001) return;
  root.getWorldQuaternion(rootQ);

  // Rotation about RIGHT swings a hanging limb forward; about LEFT, backward.
  const thigh = air * 0.95 + crouch * 0.75;
  const knee = air * 1.35 + crouch * 1.25;
  const foot = air * 0.35 - crouch * 0.45;
  for (let i = 0; i < 2; i++) {
    // Legs a little out of phase in the air, so it reads as a leap rather than a hop.
    const stagger = i === 0 ? 1.12 : 0.88;
    bend(bones.thighs[i], RIGHT, thigh * (air > 0 ? stagger : 1));
    bend(bones.calves[i], LEFT, knee);
    bend(bones.feet[i], LEFT, foot);
  }
  bend(bones.spine, RIGHT, air * 0.12 + crouch * 0.28);

  // Arms: out to the side and a bit forward. The left arm hangs on the character's +X side.
  const lift = air * 0.75 + crouch * 0.2;
  bend(bones.upperArms[0], FORWARD, lift);
  bend(bones.upperArms[1], BACK, lift);
  bend(bones.upperArms[0], RIGHT, air * 0.35);
  bend(bones.upperArms[1], RIGHT, air * 0.35);
  bend(bones.forearms[0], RIGHT, air * 0.5);
  bend(bones.forearms[1], RIGHT, air * 0.5);

  // Squat: drop the hips in world space so it works with any armature scale or up axis.
  const drop = crouch * 0.22;
  const hips = bones.hips;
  if (drop > 0 && hips?.parent) {
    hips.getWorldPosition(hipsWorld);
    hipsWorld.y -= drop;
    hips.parent.worldToLocal(hipsWorld);
    hips.position.copy(hipsWorld);
  }
}
