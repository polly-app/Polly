import { Bone, Group, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { applyRider, createRiderPose, type RiderPose, restoreClipPose } from "../riderIk";

/** A small Biped-named skeleton standing at the origin, +Z forward, +X its left. */
function rig() {
  const frame = new Group();
  const root = new Group();
  frame.add(root);
  const bone = (name: string, parent: Bone | Group, x: number, y: number, z: number) => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = bone("Bip01", root, 0, 1, 0);
  const spine1 = bone("Bip01_Spine1", hips, 0, 0.15, 0);
  const spine2 = bone("Bip01_Spine2", spine1, 0, 0.15, 0);
  const neck = bone("Bip01_Neck", spine2, 0, 0.2, 0);
  bone("Bip01_Head", neck, 0, 0.1, 0);
  for (const [s, x] of [["L", 1], ["R", -1]] as const) {
    const thigh = bone(`Bip01_${s}_Thigh`, hips, 0.1 * x, -0.05, 0);
    const calf = bone(`Bip01_${s}_Calf`, thigh, 0, -0.45, 0);
    bone(`Bip01_${s}_Foot`, calf, 0, -0.42, 0);
    const upper = bone(`Bip01_${s}_UpperArm`, spine2, 0.18 * x, 0.15, 0);
    const fore = bone(`Bip01_${s}_Forearm`, upper, 0, -0.28, 0);
    bone(`Bip01_${s}_Hand`, fore, 0, -0.26, 0);
  }
  // A clip-like pose: something other than the bind pose on every bone.
  root.traverse((o) => {
    if (o instanceof Bone) o.quaternion.setFromAxisAngle(new Vector3(1, 0.3, 0.2).normalize(), 0.05);
  });
  frame.updateMatrixWorld(true);
  return { frame, root };
}

function pose(gripZ: number, steerY: number): RiderPose {
  const p = createRiderPose();
  p.handWeight = [1, 1];
  p.footWeight = [1, 1];
  p.hands[0].set(0.2, 1.05, gripZ + steerY);
  p.hands[1].set(-0.2, 1.05, gripZ - steerY);
  p.feet[0].set(0.075, 0.08, 0.18);
  p.feet[1].set(-0.07, 0.08, -0.17);
  p.hipDrop = 0.04;
  p.bow = 0.08;
  p.twist = steerY;
  return p;
}

function snapshot(root: Group) {
  const out: { q: Quaternion; p: Vector3 }[] = [];
  root.traverse((o) => {
    if (o instanceof Bone) out.push({ q: o.quaternion.clone(), p: o.position.clone() });
  });
  return out;
}

function expectSame(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>) {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => {
    expect(x.q.angleTo(b[i].q)).toBeLessThan(1e-6);
    expect(x.p.distanceTo(b[i].p)).toBeLessThan(1e-6);
  });
}

describe("rider pose applied again the same frame", () => {
  it("matches applying the newer targets once", () => {
    const once = rig();
    applyRider(once.root, once.frame, pose(0.3, 0.06));
    const twice = rig();
    applyRider(twice.root, twice.frame, pose(0.3, -0.04));
    applyRider(twice.root, twice.frame, pose(0.3, 0.06), true);
    expectSame(snapshot(twice.root), snapshot(once.root));
  });

  it("puts the hands on the newer targets", () => {
    const r = rig();
    applyRider(r.root, r.frame, pose(0.3, -0.04));
    const p = pose(0.3, 0.06);
    applyRider(r.root, r.frame, p, true);
    const hand = new Vector3();
    r.root.getObjectByName("Bip01_L_Hand")!.getWorldPosition(hand);
    expect(r.frame.worldToLocal(hand).distanceTo(p.hands[0])).toBeLessThan(1e-3);
  });

  it("restores the clip's pose when the rider gets off", () => {
    const r = rig();
    const clip = snapshot(r.root);
    applyRider(r.root, r.frame, pose(0.3, 0.06));
    restoreClipPose(r.root);
    expectSame(snapshot(r.root), clip);
  });
});
