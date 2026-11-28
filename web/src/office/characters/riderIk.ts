// The scooter rider's pose: feet pinned to the deck (or stepping on and off it), hands on the
// grips, the hips lowered and shifted, and the upper body leaning, bowing and turning with the
// bar. Rocketbox has no riding clips, so this runs on top of the idle clip, after the mixer and
// the jump layer, as two-bone IK on each limb plus a few spine and head bends.
//
// Targets are given in the character's own frame (its outer group: +Z forward, +Y up, +X to its
// left), so whoever drives the rider never has to know where the body is in the world this frame.

import { type Object3D, Quaternion, Vector3 } from "three";

export type RiderPose = {
  /** 0..1 per limb: how firmly each one holds its target (0 leaves the clip's pose). Left, right. */
  footWeight: [number, number];
  handWeight: [number, number];
  /** Targets for the ankles and the wrists, character frame. */
  feet: [Vector3, Vector3];
  hands: [Vector3, Vector3];
  /** Each foot's turn about the up axis from the clip's (radians, + to the left). */
  footYaw: [number, number];
  /** Hips: down (knees bend) and forward, metres. */
  hipDrop: number;
  hipForward: number;
  /** Upper body: lean to the left, bow forward, turn to the left (radians). */
  lean: number;
  bow: number;
  twist: number;
  /** The head's turn to the left (radians). */
  look: number;
};

export function createRiderPose(): RiderPose {
  return {
    footWeight: [0, 0],
    handWeight: [0, 0],
    feet: [new Vector3(), new Vector3()],
    hands: [new Vector3(), new Vector3()],
    footYaw: [0, 0],
    hipDrop: 0,
    hipForward: 0,
    lean: 0,
    bow: 0,
    twist: 0,
    look: 0,
  };
}

type Limbs = {
  hips: Object3D | null;
  spine: (Object3D | null)[];
  neck: Object3D | null;
  head: Object3D | null;
  legs: [Object3D | null, Object3D | null, Object3D | null][];
  arms: [Object3D | null, Object3D | null, Object3D | null][];
};

function find(root: Object3D, name: string): Object3D | null {
  return root.getObjectByName(name.replace(/ /g, "_")) ?? root.getObjectByName(name) ?? null;
}

const cache = new WeakMap<Object3D, Limbs>();

function limbsOf(root: Object3D): Limbs {
  let l = cache.get(root);
  if (l) return l;
  const side = (s: "L" | "R", a: string, b: string, c: string): [Object3D | null, Object3D | null, Object3D | null] => [
    find(root, `Bip01 ${s} ${a}`),
    find(root, `Bip01 ${s} ${b}`),
    find(root, `Bip01 ${s} ${c}`),
  ];
  l = {
    hips: find(root, "Bip01"),
    spine: [find(root, "Bip01 Spine1"), find(root, "Bip01 Spine2")],
    neck: find(root, "Bip01 Neck"),
    head: find(root, "Bip01 Head"),
    legs: [side("L", "Thigh", "Calf", "Foot"), side("R", "Thigh", "Calf", "Foot")],
    arms: [side("L", "UpperArm", "Forearm", "Hand"), side("R", "UpperArm", "Forearm", "Hand")],
  };
  cache.set(root, l);
  return l;
}

const frameQ = new Quaternion();
const parentQ = new Quaternion();
const worldQ = new Quaternion();
const endQ = new Quaternion();
const turn = new Quaternion();
const pa = new Vector3();
const pb = new Vector3();
const pc = new Vector3();
const target = new Vector3();
const pole = new Vector3();
const dir = new Vector3();
const bendDir = new Vector3();
const from = new Vector3();
const to = new Vector3();
const axis = new Vector3();
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);
const LEFT = new Vector3(1, 0, 0);

/** Sets a bone's world rotation, keeping its parent as it is. */
function setWorldQuaternion(bone: Object3D, q: Quaternion) {
  bone.parent!.getWorldQuaternion(parentQ);
  bone.quaternion.copy(parentQ.invert().multiply(q));
}

/** Turns `bone` (in world space) so the direction `a` becomes `b`. */
function swing(bone: Object3D, a: Vector3, b: Vector3) {
  if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) return;
  turn.setFromUnitVectors(a.normalize(), b.normalize());
  bone.getWorldQuaternion(worldQ);
  setWorldQuaternion(bone, turn.multiply(worldQ));
}

/** Rotates `bone` by `angle` about an axis given in the character frame. */
function bendFrame(bone: Object3D | null, frameAxis: Vector3, angle: number) {
  if (!bone?.parent || Math.abs(angle) < 1e-5) return;
  bone.getWorldQuaternion(worldQ);
  axis.copy(frameAxis).applyQuaternion(frameQ);
  turn.setFromAxisAngle(axis, angle);
  setWorldQuaternion(bone, turn.multiply(worldQ));
}

/**
 * Two-bone IK: turns `upper` and `mid` so `end` reaches toward `goal` (world), bending in the
 * plane that holds the `poleDir` (world direction). `weight` blends from the clip's end position
 * to the goal. With `keepEnd`, the end bone keeps the world rotation it had (feet stay flat),
 * turned by `endYaw` about the character's up axis.
 */
function solve(upper: Object3D, mid: Object3D, end: Object3D, goal: Vector3, poleDir: Vector3, weight: number, keepEnd: boolean, endYaw: number) {
  upper.getWorldPosition(pa);
  mid.getWorldPosition(pb);
  end.getWorldPosition(pc);
  if (keepEnd) end.getWorldQuaternion(endQ);
  target.copy(pc).lerp(goal, weight);
  const l1 = pa.distanceTo(pb);
  const l2 = pb.distanceTo(pc);
  dir.subVectors(target, pa);
  const d = Math.min(Math.max(dir.length(), Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  dir.normalize();
  target.copy(pa).addScaledVector(dir, d);
  // Bend toward the pole, square to the reach.
  bendDir.copy(poleDir).addScaledVector(dir, -poleDir.dot(dir));
  if (bendDir.lengthSq() < 1e-8) bendDir.subVectors(pb, pa).addScaledVector(dir, -pb.clone().sub(pa).dot(dir));
  bendDir.normalize();
  const cosA = Math.min(Math.max((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1), 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  // Upper bone: point at where the middle joint should be.
  to.copy(dir).multiplyScalar(l1 * cosA).addScaledVector(bendDir, l1 * sinA);
  from.subVectors(pb, pa);
  swing(upper, from, to);
  upper.updateMatrixWorld(true);
  // Middle bone: point at the goal.
  mid.getWorldPosition(pb);
  end.getWorldPosition(pc);
  from.subVectors(pc, pb);
  to.subVectors(target, pb);
  swing(mid, from, to);
  mid.updateMatrixWorld(true);
  if (keepEnd) {
    if (Math.abs(endYaw) > 1e-5) {
      axis.copy(UP).applyQuaternion(frameQ);
      turn.setFromAxisAngle(axis, endYaw * weight);
      endQ.premultiply(turn);
    }
    setWorldQuaternion(end, endQ);
    end.updateMatrixWorld(true);
  }
}

const hipsWorld = new Vector3();
const offset = new Vector3();
const goal = new Vector3();

/** The clip's pose of the bones the rider layer moves, kept as it was before the layer. */
type Kept = { bones: Object3D[]; q: Quaternion[]; hips: Vector3 };
const kept = new WeakMap<Object3D, Kept>();

function keptOf(root: Object3D, l: Limbs): Kept {
  let k = kept.get(root);
  if (!k) {
    const bones = [l.hips, ...l.spine, l.head, ...l.legs.flat(), ...l.arms.flat()].filter((b): b is Object3D => !!b);
    k = { bones, q: bones.map(() => new Quaternion()), hips: new Vector3() };
    kept.set(root, k);
  }
  return k;
}

/**
 * Puts back the clip's pose the rider layer last started from (`applyRider`), so the layer can
 * be applied again the same frame with newer targets, or taken off.
 */
export function restoreClipPose(root: Object3D) {
  const k = kept.get(root);
  if (!k) return;
  k.bones.forEach((b, i) => b.quaternion.copy(k.q[i]));
  const hips = limbsOf(root).hips;
  if (hips) hips.position.copy(k.hips);
}

/** Applies the rider pose on top of the clip. `frame` is the character's outer group. With
 * `again`, the clip's pose kept by the last call this frame is put back first. */
export function applyRider(root: Object3D, frame: Object3D, p: RiderPose, again = false) {
  const l = limbsOf(root);
  if (again) restoreClipPose(root);
  else {
    const k = keptOf(root, l);
    k.bones.forEach((b, i) => k.q[i].copy(b.quaternion));
    if (l.hips) k.hips.copy(l.hips.position);
  }
  frame.updateMatrixWorld(true);
  frame.getWorldQuaternion(frameQ);
  // Hips: lowered and shifted in the character frame, whatever the armature's own axes.
  if (l.hips?.parent && (p.hipDrop !== 0 || p.hipForward !== 0)) {
    l.hips.getWorldPosition(hipsWorld);
    offset.set(0, -p.hipDrop, p.hipForward).applyQuaternion(frameQ);
    hipsWorld.add(offset);
    l.hips.parent.worldToLocal(hipsWorld);
    l.hips.position.copy(hipsWorld);
  }
  root.updateMatrixWorld(true);
  // Upper body: split over the two spine bones.
  for (const bone of l.spine) {
    bendFrame(bone, LEFT, p.bow / 2);
    bendFrame(bone, FORWARD, -p.lean / 2);
    bendFrame(bone, UP, p.twist / 2);
  }
  bendFrame(l.head, UP, p.look - p.twist * 0.5);
  root.updateMatrixWorld(true);

  // Legs: knees forward and a little out.
  for (let i = 0; i < 2; i++) {
    const [a, b, c] = l.legs[i];
    const w = p.footWeight[i];
    if (!a || !b || !c || w <= 1e-3) continue;
    pole.set(i === 0 ? 0.25 : -0.25, 0, 1).applyQuaternion(frameQ);
    goal.copy(p.feet[i]);
    frame.localToWorld(goal);
    solve(a, b, c, goal, pole, w, true, p.footYaw[i]);
  }
  // Arms: elbows back, down and out.
  for (let i = 0; i < 2; i++) {
    const [a, b, c] = l.arms[i];
    const w = p.handWeight[i];
    if (!a || !b || !c || w <= 1e-3) continue;
    pole.set(i === 0 ? 0.6 : -0.6, -0.5, -1).applyQuaternion(frameQ);
    goal.copy(p.hands[i]);
    frame.localToWorld(goal);
    solve(a, b, c, goal, pole, w, false, 0);
  }
}
