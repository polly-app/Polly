// The 3D stage. Loaded only when a 3D card opens (React.lazy in Card.tsx), so a closed explainer
// loads no Three.js and runs nothing. One Canvas, DPR capped at 2, `frameloop="demand"` unless an
// animation or a drag is active (animations.ts `frameMode`). Two lights, no shadows, no
// transmission; one shared material per colour key.

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { ConeGeometry, CylinderGeometry, Object3D, SphereGeometry, Quaternion, Vector3, type InstancedMesh, type Mesh } from "three";
import { brand } from "../../shared/brand";
import { flowMarks, frameMode, moveAlong, pulse, spinDegrees, startedAnims } from "./animations";
import { resolve, type Overrides } from "./bindings";
import { visible, type Scene } from "./builder";
import { baseScale, disposeGeometry, geometryFor } from "./geometry";
import type { AnimLine } from "./guards";
import { disposeMaterials, materialFor } from "./materials";
import { fitCamera, pinsFor, type Pin } from "./pins";
import type { ExplainStore } from "./store";

const RAD = Math.PI / 180;

function Parts({ scene, shown, overrides, selected, store, meshes }: { scene: Scene; shown: number; overrides: Overrides; selected: string | null; store: ExplainStore; meshes: React.RefObject<Map<string, Mesh>> }) {
  return (
    <>
      {scene.parts.map((p) => {
        if (!visible(p, shown)) return null;
        const r = resolve(p, overrides.get(p.id));
        if (!r.visible) return null;
        const s = baseScale(p);
        return (
          <mesh
            key={p.id}
            ref={(m) => void (m ? meshes.current.set(p.id, m) : meshes.current.delete(p.id))}
            geometry={geometryFor(p)}
            material={materialFor(selected === p.id ? "yellow" : r.color)}
            position={r.pos}
            rotation={[r.rot[0] * RAD, r.rot[1] * RAD, r.rot[2] * RAD]}
            scale={[s[0] * r.scale, s[1] * r.scale, s[2] * r.scale]}
            onClick={(e) => (e.stopPropagation(), store.select(p.id))}
          />
        );
      })}
    </>
  );
}

const UP = new Vector3(0, 1, 0);
function Arrows({ scene, shown }: { scene: Scene; shown: number }) {
  return (
    <>
      {scene.arrows.map((a, i) => {
        if (a.from.length !== 3 || !visible(a, shown)) return null;
        const from = new Vector3(...(a.from as [number, number, number]));
        const to = new Vector3(...(a.to as [number, number, number]));
        const len = from.distanceTo(to);
        if (len < 0.01) return null;
        const dir = to.clone().sub(from).normalize();
        const q = new Quaternion().setFromUnitVectors(UP, dir);
        const head = Math.min(0.3, len / 3);
        const shaft = from.clone().add(to).multiplyScalar(0.5).addScaledVector(dir, -head / 2);
        const tip = to.clone().addScaledVector(dir, -head / 2);
        return (
          <group key={i}>
            <mesh position={shaft} quaternion={q} scale={[0.04, len - head, 0.04]} geometry={ARROW_SHAFT} material={materialFor("ink")} />
            <mesh position={tip} quaternion={q} scale={[head * 0.5, head, head * 0.5]} geometry={ARROW_HEAD} material={materialFor("ink")} />
          </group>
        );
      })}
    </>
  );
}
const ARROW_SHAFT = new CylinderGeometry(1, 1, 1, 8);
const ARROW_HEAD = new ConeGeometry(1, 1, 12);

// A mark is a tiny low-poly ball: 20 instances cost 960 triangles, not 11,000.
const FLOW_GEOMETRY = new SphereGeometry(0.5, 6, 4);
const dummy = new Object3D();

function FlowMarks({ anim }: { anim: Extract<AnimLine, { type: "flow" }> }) {
  const ref = useRef<InstancedMesh>(null);
  const start = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    start.current ??= clock.elapsedTime;
    flowMarks(anim, clock.elapsedTime - start.current).forEach((p, i) => {
      dummy.position.set(p[0], p[1], p[2]);
      dummy.scale.setScalar(0.12);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[FLOW_GEOMETRY, materialFor(anim.m), anim.count]} frustumCulled={false} />;
}

/** Spin, pulse and move-along write straight to the meshes, so no React render runs per frame. */
function Animator({ scene, shown, overrides, meshes }: { scene: Scene; shown: number; overrides: Overrides; meshes: React.RefObject<Map<string, Mesh>> }) {
  const starts = useRef(new Map<AnimLine, number>());
  const byId = useMemo(() => new Map(scene.parts.map((p) => [p.id, p])), [scene.parts, scene.parts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ clock }) => {
    for (const a of startedAnims(scene.anims, shown)) {
      if (a.type === "flow") continue;
      const p = byId.get(a.part);
      const mesh = meshes.current.get(a.part);
      if (!p || !mesh) continue;
      const t0 = starts.current.get(a) ?? clock.elapsedTime;
      starts.current.set(a, t0);
      const t = clock.elapsedTime - t0;
      const r = resolve(p, overrides.get(p.id));
      const s = baseScale(p);
      if (a.type === "spin") mesh.rotation[a.axis] = (r.rot[a.axis === "x" ? 0 : a.axis === "y" ? 1 : 2] + spinDegrees(a.speed, t)) * RAD;
      else if (a.type === "pulse") mesh.scale.set(s[0] * r.scale * pulse(a, t), s[1] * r.scale * pulse(a, t), s[2] * r.scale * pulse(a, t));
      else {
        const q = moveAlong(a, t);
        mesh.position.set(q[0], q[1], q[2]);
      }
    }
  });
  return null;
}

/** Puts each pin's chip where its point projects on the screen. Runs on each drawn frame. */
function Projector({ pins, els }: { pins: React.RefObject<Pin[]>; els: React.RefObject<Map<string, HTMLElement>> }) {
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const pin of pins.current) {
      const el = els.current.get(pin.key);
      if (!el) continue;
      v.set(pin.at[0], pin.at[1], pin.at[2]).project(camera);
      const show = v.z < 1 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05;
      el.style.visibility = show ? "visible" : "hidden";
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

/** Dev only (?explain in a browser): the last frame's draw calls on <body data-cp-calls>, for the relative check. */
function DevStats() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    scene.onAfterRender = () => {
      document.body.dataset.cpCalls = String(gl.info.render.calls);
      document.body.dataset.cpTriangles = String(gl.info.render.triangles);
      console.log(`cp-calls ${gl.info.render.calls} tris ${gl.info.render.triangles}`);
    };
    return () => void (scene.onAfterRender = () => undefined);
  }, [scene, gl]);
  return null;
}

/** The camera is made once; this stands it back when the scene's size is known (and for a new card). */
function CameraFit({ cam }: { cam: ReturnType<typeof fitCamera> }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.set(cam.target[0] + cam.distance * 0.6, cam.target[1] + cam.distance * 0.4, cam.target[2] + cam.distance * 0.7);
    camera.lookAt(cam.target[0], cam.target[1], cam.target[2]);
  }, [camera, cam]);
  return null;
}

/** Draws again when the scene changes (`demand` draws nothing otherwise). */
function Redraw({ version }: { version: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [version, invalidate]);
  return null;
}

export default function Scene3D({ store }: { store: ExplainStore }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  const scene = view.card!.builder.scene;
  const meshes = useRef(new Map<string, Mesh>());
  const els = useRef(new Map<string, HTMLElement>());
  const pins = useRef<Pin[]>([]);
  const list = pinsFor(scene, view.shown, view.overrides);
  pins.current = list;
  const cam = useMemo(() => fitCamera(scene), [view.card?.id, view.building]); // eslint-disable-line react-hooks/exhaustive-deps
  const mode = frameMode({ anims: scene.anims, shown: view.shown, dragging: view.dragging, open: view.open });

  useEffect(() => () => (disposeMaterials(), disposeGeometry()), []);

  return (
    <div className="cp-ex-stage">
      <Canvas
        frameloop={mode}
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        camera={{ position: [cam.target[0] + cam.distance * 0.6, cam.target[1] + cam.distance * 0.4, cam.target[2] + cam.distance * 0.7], fov: 35, near: 0.1, far: 200 }}
        onPointerMissed={() => store.select(null)}
      >
        <hemisphereLight args={[brand.white, brand.lilac, 1.1]} />
        <directionalLight position={[4, 8, 5]} intensity={1.6} />
        <Parts scene={scene} shown={view.shown} overrides={view.overrides} selected={view.selected} store={store} meshes={meshes} />
        <Arrows scene={scene} shown={view.shown} />
        {startedAnims(scene.anims, view.shown).map((a, i) => a.type === "flow" && <FlowMarks key={`f${i}`} anim={a} />)}
        <Animator scene={scene} shown={view.shown} overrides={view.overrides} meshes={meshes} />
        <Projector pins={pins} els={els} />
        <CameraFit cam={cam} />
        <Redraw version={view.version} />
        {import.meta.env.DEV && location.search.includes("explain") && <DevStats />}
        <OrbitControls
          key={view.card?.id}
          enablePan={false}
          enableDamping={false}
          target={cam.target}
          minDistance={1}
          maxDistance={80}
          onStart={() => store.setDragging(true)}
          onEnd={() => store.setDragging(false)}
        />
      </Canvas>
      <div className="cp-ex-pins" aria-hidden>
        {list.map((p) => (
          <span key={p.key} ref={(el) => void (el ? els.current.set(p.key, el) : els.current.delete(p.key))} className={p.n ? "cp-ex-pin cp-ex-pin-n" : "cp-ex-pin"}>
            {p.n ? <b>{p.n}</b> : null}
            {p.text}
          </span>
        ))}
      </div>
    </div>
  );
}
