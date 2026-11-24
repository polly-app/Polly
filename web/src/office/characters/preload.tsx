// Character preload and Warmup during the Loading_State (Requirement 17).
//
// `<CharacterPreload />` sits in the same Suspense boundary as the Explorer, so the Loading_State
// lasts until every character the Benchmark_Path shows (the user's, one per roster agent, the
// receptionist) and both sets of clips are loaded, their programs compiled (near and far
// variants) and their textures uploaded. It renders nothing.
//
// The warmed materials are kept, never disposed: three.js frees a program when its last material
// goes, so holding one material per avatar keeps the programs cached while floors mount and
// unmount their agents on every ride. That costs a few dozen material objects and no GPU memory
// (textures and geometry belong to the cached GLBs).
//
// Avatars picked later (a new user avatar, a reshuffle, a new agent) load and compile when their
// Character mounts, as before; only the set at page load is preloaded.

import { useLoader, useThree } from "@react-three/fiber";
import { Component, type ReactNode, use, useState } from "react";
import { type AnimationClip, type Camera, Group, type Mesh, type Scene, type WebGLRenderer } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { rosterStore } from "../interior/roster";
import { avatarById, avatarUrl, CLIP_NAMES, type ClipName, clipUrl, type Gender } from "./catalog";
import { avatarsInUse } from "./appearance";
import { AssetGLTFLoader, configureLoaders } from "./loaders";
import { prepareAvatar } from "./materials";
import { rigTemplate } from "./rigTemplate";
import { characterStore } from "./store";
import { warmup } from "./warmup";

/** Far below the island: compiled with the scene's lights, never seen. */
const HIDDEN_Y = -5000;

/** The warmed copies; kept for the life of the page (see the header). */
const kept = new Group();
kept.name = "character-warmup";

/** Clones each avatar twice (near and far materials) under one hidden group. */
function warmGroup(avatars: GLTF[]): Group {
  const group = new Group();
  group.position.set(0, HIDDEN_Y, 0);
  for (const gltf of avatars) {
    const near = cloneSkinned(gltf.scene);
    const far = cloneSkinned(gltf.scene);
    prepareAvatar(near);
    const farMeshes = prepareAvatar(far);
    for (const { mesh, far: material } of farMeshes) (mesh as Mesh).material = material;
    group.add(near, far);
  }
  return group;
}

const warmed = new Map<string, Promise<void>>();

/** Compiles and uploads once per avatar set; the promise is cached for `use`. */
function warmOnce(key: string, gl: WebGLRenderer, scene: Scene, camera: Camera, avatars: GLTF[]): Promise<void> {
  let p = warmed.get(key);
  if (!p) {
    const group = warmGroup(avatars);
    scene.add(group);
    p = warmup(gl, scene, camera, [group], { sliceMs: Infinity })
      .catch((e) => console.warn("[preload] character warmup failed; characters compile on first use", e))
      .finally(() => {
        scene.remove(group);
        kept.add(group);
      });
    warmed.set(key, p);
  }
  return p;
}

const measured = new Set<string>();

/**
 * Measures each avatar's rig template (rigTemplate.ts) now, during loading, so the agents a ride
 * mounts later only clone. `gltfs` are the avatars, then each gender's clips in CLIP_NAMES order.
 */
function measureOnce(key: string, avatars: string[], genders: Gender[], gltfs: GLTF[]) {
  if (measured.has(key)) return;
  measured.add(key);
  const clips = new Map<Gender, Record<ClipName, AnimationClip>>();
  genders.forEach((g, gi) => {
    const set = {} as Record<ClipName, AnimationClip>;
    CLIP_NAMES.forEach((name, ci) => (set[name] = gltfs[avatars.length + gi * CLIP_NAMES.length + ci].animations[0]));
    clips.set(g, set);
  });
  avatars.forEach((id, i) => {
    try {
      rigTemplate(gltfs[i].scene, clips.get(avatarById(id).gender)!);
    } catch (e) {
      console.warn("[preload] could not measure avatar; it is measured when it first mounts", id, e);
    }
  });
}

function Preload() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  configureLoaders(gl);
  // The set at page load only: later changes must not suspend the Explorer again.
  const [avatars] = useState(() => {
    const { user, agentSalt } = characterStore.get();
    return avatarsInUse(user.avatar, rosterStore.get().map((a) => ({ id: a.id, name: a.name })), agentSalt);
  });
  const genders = [...new Set(avatars.map((id) => avatarById(id).gender))] as Gender[];
  const urls = [...avatars.map(avatarUrl), ...genders.flatMap((g) => CLIP_NAMES.map((c) => clipUrl(g, c)))];
  const gltfs = useLoader(AssetGLTFLoader, urls);
  measureOnce(urls.join("|"), avatars, genders, gltfs);
  use(warmOnce(urls.join("|"), gl, scene, camera, gltfs.slice(0, avatars.length)));
  return null;
}

// Theme_Switch warm-up is registered once by interior/InteriorRuntime (beforeThemeSwitch).

/** A failed preload only means characters load and compile on first use. */
class PreloadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[preload] character preload failed", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mount next to the Explorer, inside its Suspense boundary. */
export function CharacterPreload() {
  return (
    <PreloadBoundary>
      <Preload />
    </PreloadBoundary>
  );
}
