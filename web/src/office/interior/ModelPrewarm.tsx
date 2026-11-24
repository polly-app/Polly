// Warms the furniture and decor models before any ride needs them: a few seconds after load (once
// the city is up) it loads every model through the same loader cache the floors use, prepares its
// parts for the theme (prepareModel caches them, so a floor that mounts later only places
// instances), compiles their programs as the floors draw them (instanced) with the scene's lights,
// and uploads their textures in slices.
//
// Without it, the first ride to a floor compiled that floor's model programs while the lift moved
// (the startup prewarm in prewarm.ts covers the shell and kit materials only), and the GPU work
// made a frame or two late. A model that fails to load is skipped here; the floor falls back to its
// kit piece as before.

import { useLoader, useThree } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { Group, InstancedMesh, Matrix4 } from "three";
import { warmup } from "../characters/warmup";
import { AssetGLTFLoader, configureLoaders, optimizedUrl } from "../characters/loaders";
import { isHq } from "./building";
import { bakedShellFor } from "./bake/lightmaps";
import { layoutFor } from "./layouts";
import { DECOR_SPECS, MODEL_SPECS, modelUrl, prepareModel, type ModelSpec } from "./modelKit";
import { AMENITY_LEVEL, CEO_LEVEL, isSpecialLevel, MEETING_LEVEL } from "./specialFloors";
import { screenMaterial } from "./screens";
import type { Theme } from "./themes";
import { useTheme } from "./themeStore";

/** After the interior prewarm (4 s), so the two do not compete. */
const DELAY_MS = 7000;
/** Far below the island: compiled, never seen. */
const HIDDEN_Y = -5000;
/** An office floor (they share one shell) and the named floors. */
const WARM_LEVELS = [1, AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL];

type Entry = { key: string; spec: ModelSpec };
const ENTRIES: Entry[] = [
  ...Object.entries(MODEL_SPECS).flatMap(([key, spec]) => (spec ? [{ key, spec }] : [])),
  ...Object.entries(DECOR_SPECS).map(([name, spec]) => ({ key: `decor:${name}`, spec })),
];

function Warm({ theme }: { theme: Theme }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  configureLoaders(gl);
  const urls = useMemo(() => [...new Set(ENTRIES.map((e) => optimizedUrl(modelUrl(e.spec.file))))], []);
  const gltfs = useLoader(AssetGLTFLoader, urls);

  useEffect(() => {
    const ac = new AbortController();
    const group = new Group();
    group.position.set(0, HIDDEN_Y, 0);
    const identity = new Matrix4();
    const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    void (async () => {
      // The named floors' data, built once a session and kept: their layouts and each shell
      // type's lightmap unwrap. Built here, a floor a frame, so the first ride to one does not
      // build them in the frame its floor mounts (about 10 ms for an unwrap, more for a layout's
      // checks in development).
      for (const level of WARM_LEVELS) {
        if (ac.signal.aborted) return;
        if (isHq()) {
          if (isSpecialLevel(level)) layoutFor(level, 0);
          bakedShellFor(level);
        }
        await nextFrame();
      }
      // One model per frame: preparing merges and de-indexes geometry, too much for one frame.
      for (const e of ENTRIES) {
        if (ac.signal.aborted) return;
        const gltf = gltfs[urls.indexOf(optimizedUrl(modelUrl(e.spec.file)))];
        try {
          for (const p of prepareModel(e.key, e.spec, theme, gltf.scene)) {
            const mesh = new InstancedMesh(p.geometry, p.screen ? screenMaterial(0, theme) : p.material, 1);
            mesh.setMatrixAt(0, identity);
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          }
        } catch (err) {
          console.warn(`[interior] could not prewarm model ${e.key}`, err);
        }
        await nextFrame();
      }
      group.updateMatrixWorld(true);
      await warmup(gl, scene, camera, [group], { signal: ac.signal });
    })().catch(() => undefined);
    return () => {
      ac.abort();
      // The instance buffers only; geometry and materials are the shared prepared parts.
      for (const m of group.children) (m as InstancedMesh).dispose();
    };
  }, [gl, scene, camera, gltfs, urls, theme]);
  return null;
}

/** A failed model load only means floors compile that model on first use. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[interior] model prewarm skipped", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function ModelPrewarm() {
  const theme = useTheme();
  const [go, setGo] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGo(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!go) return null;
  return (
    <Boundary>
      <Suspense fallback={null}>
        <Warm theme={theme} />
      </Suspense>
    </Boundary>
  );
}
