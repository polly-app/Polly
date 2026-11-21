// What every copy of one avatar shares: its bind-pose bounds, where the chest badge sits (a bone
// and a transform under it), and the clips trimmed to its bones with their ground speeds.
//
// Measuring that walks the skeleton by name for every track of every clip and raycasts the skinned
// body (bone transforms per vertex), about 30 ms per avatar. A floor's agents all mount in one
// frame when a ride arrives, so the first ride to a floor used to stall on it. Now each avatar is
// measured once per clip set (the preload does the page's avatars during loading) and every copy
// reuses the result.

import { AnimationClip, Box3, Group, type KeyframeTrack, type Mesh, type Object3D, Quaternion, type SkinnedMesh, Vector3, VectorKeyframeTrack } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { createMounts, type Mounts } from "./accessories";
import { RUN_SPEED } from "../explore/constants";
import { CLIP_NAMES, type ClipName, type PlayClip } from "./catalog";
import { blendClips, weightForSpeed } from "./clipBlend";

/** Margin added to the bind-pose bounds for the frustum test (arms swing out, clips lean). */
const BOUNDS_MARGIN = 0.3;
/**
 * Where the sprint clip's cycle is when the run's starts. Measured from the feet: in both genders
 * the sprint's left foot leads 0.05 of a cycle before the run's, so it is sampled 0.05 behind.
 */
const SPRINT_PHASE = 0.95;

export type RigTemplate = {
  /** Bind-pose bounds in the avatar root's frame, as a sphere (centre height and radius). */
  bounds: { centerY: number; radius: number };
  /** The chest mount: the bone it hangs from and its transform under that bone. */
  chest: { bone: string; position: Vector3; quaternion: Quaternion; scale: Vector3 };
  /** The clips this avatar can play (tracks for its bones only, root pinned), shared by every copy. */
  playable: Record<PlayClip, AnimationClip>;
  /** Ground speed (m/s) of each clip's root before it was pinned. */
  speeds: Record<PlayClip, number>;
};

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

function boundsOf(root: Object3D): RigTemplate["bounds"] {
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

/** The loader splits the avatar into one mesh per material; the clothing ("_body") one is the body. */
function bodyOf(root: Object3D): SkinnedMesh | null {
  let body: SkinnedMesh | null = null;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (list.some((m) => m.name.toLowerCase().endsWith("_body")) || !body) body = mesh;
  });
  return body;
}

function measure(scene: Object3D, clips: Record<ClipName, AnimationClip>): RigTemplate {
  // A plain clone in the rest pose: geometry and materials stay shared, nothing is drawn.
  const root = cloneSkinned(scene);
  const bounds = boundsOf(root);
  const { chest } = createMounts(root, bodyOf(root)!);
  const names = new Set<string>();
  root.traverse((o) => names.add(o.name));
  // Root-bone units to metres (the armature may be scaled, e.g. exported in centimetres).
  const hips = root.getObjectByName("Bip01");
  const unit = hips?.parent ? hips.parent.getWorldScale(new Vector3()).x : 1;
  const playable = {} as Record<PlayClip, AnimationClip>;
  const speeds = {} as Record<PlayClip, number>;
  const kept = {} as Record<ClipName, AnimationClip>;
  for (const name of CLIP_NAMES) {
    const src = clips[name];
    // Animation files carry extra finger/face bones; keep only tracks this avatar can play.
    const tracks = src.tracks.filter((t) => names.has(t.name.slice(0, t.name.lastIndexOf("."))));
    speeds[name] = rootSpeed(tracks.find((t) => t.name === "Bip01.position"), unit, src.duration);
    kept[name] = new AnimationClip(name, src.duration, tracks);
    playable[name] = new AnimationClip(name, src.duration, tracks.map(inPlace));
  }
  // The player's run: between the run and the sprint, at the weight that covers RUN_SPEED (all
  // sprint once RUN_SPEED reaches the sprint's own speed), so it plays at its own pace instead of
  // a run sped up by half. Blended from the pinned clips, so only
  // the bob is mixed: the sprint is sampled out of phase (SPRINT_PHASE), and its unpinned root is
  // ~3.4 m into its stride there, which would put the whole body that far ahead times the weight.
  // The speed follows from the two clips' measured speeds.
  const run = { speed: speeds.run, duration: kept.run.duration };
  const sprint = { speed: speeds.sprint, duration: kept.sprint.duration };
  const w = weightForSpeed(RUN_SPEED, run, sprint);
  playable.dash = blendClips("dash", playable.run, playable.sprint, w, SPRINT_PHASE);
  speeds.dash = (run.speed * run.duration + (sprint.speed * sprint.duration - run.speed * run.duration) * w) / playable.dash.duration;
  return {
    bounds,
    chest: { bone: chest.parent!.name, position: chest.position.clone(), quaternion: chest.quaternion.clone(), scale: chest.scale.clone() },
    playable,
    speeds,
  };
}

// Keyed by the avatar's cached GLB scene, then by the clip set's first clip (both come from the
// loader's cache, so they are the same objects for every copy).
const templates = new WeakMap<Object3D, WeakMap<AnimationClip, RigTemplate>>();

/** The avatar's template for this clip set, measured on first use. */
export function rigTemplate(scene: Object3D, clips: Record<ClipName, AnimationClip>): RigTemplate {
  let byClips = templates.get(scene);
  if (!byClips) templates.set(scene, (byClips = new WeakMap()));
  const key = clips[CLIP_NAMES[0]];
  let t = byClips.get(key);
  if (!t) byClips.set(key, (t = measure(scene, clips)));
  return t;
}

/** Hangs an empty chest mount on a copy of the avatar, where the template says. */
export function mountChest(root: Object3D, t: RigTemplate): Mounts {
  const chest = new Group();
  chest.position.copy(t.chest.position);
  chest.quaternion.copy(t.chest.quaternion);
  chest.scale.copy(t.chest.scale);
  (root.getObjectByName(t.chest.bone) ?? root).add(chest);
  return { chest };
}
