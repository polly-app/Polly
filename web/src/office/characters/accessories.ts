// Accessories built in code and mounted on avatar bones: glasses, headset, and the agent badge.
// Mount points are measured once in the rest pose (eye bones, chest surface via raycast), then
// re-parented to the bones so they follow every animation.

import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Raycaster,
  type SkinnedMesh,
  TorusGeometry,
  Vector3,
} from "three";

export type Mounts = { face: Group; chest: Group };

const FORWARD = new Vector3(0, 0, 1); // Rocketbox avatars face +Z after the glTF export.

function bone(root: Object3D, name: string): Object3D | undefined {
  return root.getObjectByName(name) ?? root.getObjectByName(name.replace(/ /g, "_"));
}

/** Creates empty mount groups on the head and chest bones. Call before any animation plays. */
export function createMounts(root: Object3D, body: SkinnedMesh): Mounts {
  root.updateMatrixWorld(true);
  const head = bone(root, "Bip01 Head")!;
  const spine = bone(root, "Bip01 Spine2") ?? head;
  const l = new Vector3();
  const r = new Vector3();
  bone(root, "Bip01 LEye")?.getWorldPosition(l);
  bone(root, "Bip01 REye")?.getWorldPosition(r);
  const eyes = l.clone().add(r).multiplyScalar(0.5);
  if (eyes.lengthSq() === 0) head.getWorldPosition(eyes).add(new Vector3(0, 0.1, 0.06));

  // Parentless groups placed in world space; attach() keeps that placement under the bone.
  const face = new Group();
  face.position.copy(eyes);
  head.attach(face);

  // Find the chest surface in front of the spine bone, so the badge sits on the clothes.
  const spinePos = new Vector3();
  spine.getWorldPosition(spinePos);
  const from = spinePos.clone().add(new Vector3(0, -0.06, 0.6));
  const ray = new Raycaster(from, FORWARD.clone().negate(), 0, 1);
  const hit = ray.intersectObject(body, false)[0];
  const chest = new Group();
  chest.position.copy(hit ? hit.point : spinePos.clone().add(new Vector3(0, -0.06, 0.13)));
  spine.attach(chest);

  return { face, chest };
}

const dark = new MeshStandardMaterial({ color: "#16171a", roughness: 0.35, metalness: 0.2 });
const plastic = new MeshStandardMaterial({ color: "#2a2c31", roughness: 0.5 });

export function makeGlasses(eyeSpan = 0.064): Group {
  const g = new Group();
  const lensR = 0.022;
  for (const s of [-1, 1]) {
    const rim = new Mesh(new TorusGeometry(lensR, 0.0024, 6, 24), dark);
    rim.position.set((s * eyeSpan) / 2, 0, 0.028);
    g.add(rim);
    const temple = new Mesh(new BoxGeometry(0.003, 0.003, 0.1), dark);
    temple.position.set(s * (eyeSpan / 2 + lensR + 0.004), 0.004, -0.02);
    g.add(temple);
  }
  const bridge = new Mesh(new CylinderGeometry(0.002, 0.002, eyeSpan - lensR * 2 + 0.004, 6), dark);
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.006, 0.03);
  g.add(bridge);
  return g;
}

export function makeHeadset(accent: string): Group {
  const g = new Group();
  const accentMat = new MeshStandardMaterial({ color: accent, roughness: 0.4, emissive: accent, emissiveIntensity: 0.25 });
  const band = new Mesh(new TorusGeometry(0.098, 0.007, 8, 32, Math.PI), plastic);
  band.position.set(0, 0.035, -0.06);
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = new Mesh(new CylinderGeometry(0.034, 0.034, 0.026, 20), plastic);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(s * 0.093, 0.0, -0.06);
    g.add(cup);
    const ring = new Mesh(new TorusGeometry(0.03, 0.004, 6, 20), accentMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(s * 0.107, 0.0, -0.06);
    g.add(ring);
  }
  const boom = new Mesh(new CylinderGeometry(0.003, 0.003, 0.11, 6), plastic);
  boom.rotation.set(Math.PI / 2, 0, 0.35);
  boom.position.set(0.075, -0.055, -0.01);
  g.add(boom);
  const mic = new Mesh(new BoxGeometry(0.012, 0.012, 0.018), accentMat);
  mic.position.set(0.055, -0.07, 0.045);
  g.add(mic);
  return g;
}

export function makeBadge(color: string): Group {
  const g = new Group();
  const card = new Mesh(new BoxGeometry(0.055, 0.075, 0.003), new MeshStandardMaterial({ color: "#f4f4f2", roughness: 0.6 }));
  card.position.set(0, -0.045, 0.004);
  g.add(card);
  const stripe = new Mesh(
    new BoxGeometry(0.055, 0.02, 0.0035),
    new MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.35 }),
  );
  stripe.position.set(0, -0.017, 0.0045);
  g.add(stripe);
  const clip = new Mesh(new BoxGeometry(0.014, 0.012, 0.004), plastic);
  clip.position.set(0, 0, 0.004);
  g.add(clip);
  g.position.set(0.07, 0.02, 0);
  return g;
}

export function disposeGroup(g: Object3D) {
  g.traverse((o) => {
    if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose();
  });
  g.removeFromParent();
}
