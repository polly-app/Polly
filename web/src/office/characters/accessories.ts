// The agent badge, built in code and mounted on the chest. The mount point is measured once in the
// rest pose (chest surface via raycast), then re-parented to the spine bone so it follows every
// animation.

import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Raycaster,
  type SkinnedMesh,
  Vector3,
} from "three";

export type Mounts = { chest: Group };

const FORWARD = new Vector3(0, 0, 1); // Rocketbox avatars face +Z after the glTF export.

function bone(root: Object3D, name: string): Object3D | undefined {
  return root.getObjectByName(name) ?? root.getObjectByName(name.replace(/ /g, "_"));
}

/** Creates the empty mount group on the chest. Call before any animation plays. */
export function createMounts(root: Object3D, body: SkinnedMesh): Mounts {
  root.updateMatrixWorld(true);
  const spine = bone(root, "Bip01 Spine2") ?? bone(root, "Bip01 Head")!;

  // Find the chest surface in front of the spine bone, so the badge sits on the clothes.
  const spinePos = new Vector3();
  spine.getWorldPosition(spinePos);
  const from = spinePos.clone().add(new Vector3(0, -0.06, 0.6));
  const ray = new Raycaster(from, FORWARD.clone().negate(), 0, 1);
  const hit = ray.intersectObject(body, false)[0];
  // A parentless group placed in world space; attach() keeps that placement under the bone.
  const chest = new Group();
  chest.position.copy(hit ? hit.point : spinePos.clone().add(new Vector3(0, -0.06, 0.13)));
  spine.attach(chest);

  return { chest };
}

const plastic = new MeshStandardMaterial({ color: "#2a2c31", roughness: 0.5 });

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
