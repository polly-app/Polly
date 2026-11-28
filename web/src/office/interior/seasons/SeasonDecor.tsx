// The CEO office's seasonal decor (Halloween or Christmas, from the season setting): the models,
// the lights, the glows, the paper bats, the dressed tree and the snow outside, on level 27 only.
//
// Mounted with the CEO floor and kept while the floor is kept; everything that moves (flames,
// twinkle, snow, the ghost) advances only while the player is on the floor. Each model's parts are
// instanced, so a model costs a draw call or two however many copies stand in the room. The decor
// is compiled off screen and revealed once ready, and its floor pieces push the player round
// them while the player is on the floor.

import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Euler, type Group, Matrix4, type Mesh, type MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { AssetGLTFLoader, optimizedUrl } from "../../characters/loaders";
import { EXPOSURE } from "../../world/grade";
import { extraObstacles, toWorld } from "../../explore/interiorObstacles";
import type { Obstacle } from "../../explore/slide";
import { setBakeMood } from "../bake/lightmaps";
import { floorY } from "../dimensions";
import { Instances } from "../FurnitureKit.tsx";
import { prepareModel } from "../modelKit";
import { shellMaterial } from "../shellMaterials";
import { CEO_LEVEL, plateFor } from "../specialFloors";
import { CEO_CLEAR, type CeoDecor, ceoDecor, decorColliders, type PropPlace } from "./ceoDecor";
import { DuskGlass } from "./DuskGlass";
import { GlowField, useGlowClock } from "./GlowField";
import { SEASON_MODELS, type SeasonModel, seasonModelUrl } from "./models";
import { roomMood } from "./mood";
import { FloatingCandles, Threads } from "./Floaters";
import { FloorFog } from "./FloorFog";
import { SnowDrifts } from "./SnowDrifts";
import { PaperBats } from "./PaperBats";
import type { Season } from "./season";
import { seasonStore, useSeason } from "./seasonStore";
import { Snowfall } from "./Snowfall";
import { Bulbs, StringLights, strandGlows } from "./StringLights";
import { Baubles, baublesOn } from "./TreeTrim";

const euler = new Euler();
const quat = new Quaternion();

function matrixOf(p: PropPlace, yOffset = 0): number[] {
  const s = p.scale ?? 1;
  return new Matrix4()
    .compose(new Vector3(p.x, (p.y ?? 0) + yOffset, p.z), quat.setFromEuler(euler.set(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, "YXZ")), new Vector3(s, s, s))
    .toArray();
}

function ModelCopies({ name, matrices }: { name: SeasonModel; matrices: number[][] }) {
  const spec = SEASON_MODELS[name];
  const gltf = useLoader(AssetGLTFLoader, optimizedUrl(seasonModelUrl(spec.file)));
  const parts = useMemo(() => {
    // The seasonal files carry their own occlusion on the first UV set, not the office's baked AO
    // on the second; prepareModel would read that as a moved AO channel and shift the UVs. Drop it.
    gltf.scene.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (m && "aoMap" in m && m.aoMap) m.aoMap = null;
    });
    return prepareModel(`season:${name}`, spec, gltf.scene);
  }, [name, spec, gltf.scene]);
  return (
    <>
      {parts.map((p, i) => (
        <Instances key={`${i}:${matrices.length}`} geometry={p.geometry} material={p.material} matrices={matrices} />
      ))}
    </>
  );
}

class Quiet extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn(`[season] the ${this.props.name} model failed to load`, error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** A ghost's drift: a slow bob and sway, only while the player is on the floor. */
function Floating({ props, live, phase = 0 }: { props: PropPlace[]; live: boolean; phase?: number }) {
  const ref = useRef<Group>(null);
  const t = useRef(phase * 2.1);
  useFrame((_, dt) => {
    if (!live || !ref.current) return;
    t.current += Math.min(dt, 0.1);
    ref.current.position.y = Math.sin(t.current * 0.9) * 0.08;
    ref.current.rotation.y = Math.sin(t.current * 0.35) * 0.06;
  });
  return (
    <group ref={ref}>
      <Props props={props} />
    </group>
  );
}

function Props({ props }: { props: PropPlace[] }) {
  const byModel = useMemo(() => {
    const m = new Map<SeasonModel, number[][]>();
    for (const p of props) m.set(p.model, [...(m.get(p.model) ?? []), matrixOf(p)]);
    return [...m];
  }, [props]);
  return (
    <>
      {byModel.map(([name, matrices]) => (
        <Quiet key={name} name={name}>
          <Suspense fallback={null}>
            <ModelCopies name={name} matrices={matrices} />
          </Suspense>
        </Quiet>
      ))}
    </>
  );
}

function Scene({ decor, live }: { decor: CeoDecor; live: boolean }) {
  useGlowClock(live);
  const still = useMemo(() => decor.props.filter((p) => !p.float), [decor]);
  const floating = useMemo(() => decor.props.filter((p) => p.float), [decor]);
  const glows = useMemo(() => [...decor.glows, ...strandGlows(decor.strands)], [decor]);
  const baubles = useMemo(() => (decor.tree ? baublesOn(decor.tree.cone, decor.tree.baubles, decor.tree.colors) : []), [decor]);
  return (
    <>
      <Props props={still} />
      {floating.map((p, i) => (
        <Floating key={i} props={[p]} live={live} phase={i} />
      ))}
      <StringLights strands={decor.strands} />
      <PaperBats bats={decor.bats} />
      <FloatingCandles candles={decor.candles} />
      <Threads threads={decor.threads} />
      {decor.tree && <Baubles baubles={baubles} />}
      {decor.tree && <Bulbs points={decor.tree.lights} colors={decor.tree.lightColors} />}
      {decor.snow && <Snowfall band={decor.snow} live={live} />}
      {decor.indoorSnow && <Snowfall band={decor.indoorSnow} live={live} />}
      <SnowDrifts drifts={decor.drifts} />
      {decor.fog && <FloorFog color={decor.fog} live={live} />}
      <DuskGlass dusk={decor.dusk} half={plateFor(CEO_LEVEL).half} diag={plateFor(CEO_LEVEL).diag} height={CEO_CLEAR} />
      <GlowField glows={glows} />
    </>
  );
}

/** Pushes the decor's floor pieces into the movement colliders while the player is on the floor. */
function useColliders(decor: CeoDecor | null, live: boolean) {
  useEffect(() => {
    if (!decor || !live) return;
    const mine: Obstacle[] = decorColliders(decor).map((c) => toWorld({ kind: "circle", x: c.x, z: c.z, r: c.r }));
    extraObstacles.push(...mine);
    return () => {
      for (const o of mine) {
        const i = extraObstacles.indexOf(o);
        if (i >= 0) extraObstacles.splice(i, 1);
      }
    };
  }, [decor, live]);
}

/** The room's mood: the bake dimmed while the decor shows, the live fill only while the player is here. */
function useMood(decor: CeoDecor | null, live: boolean) {
  useEffect(() => {
    if (!decor) return;
    setBakeMood("ceo", decor.mood);
    return () => setBakeMood("ceo", 1);
  }, [decor]);
  useEffect(() => {
    if (!decor || !live) return;
    roomMood.fill = decor.mood;
    // The ceiling strips are one material on every HQ floor; only this floor shows while the
    // player is here, so they are dimmed for the visit and given back on leaving.
    const strips = shellMaterial("glow");
    const was = strips.color.clone();
    strips.color.set(decor.fixtures);
    return () => {
      roomMood.fill = 1;
      strips.color.copy(was);
    };
  }, [decor, live]);
}

/** Eases the exposure down while the player is in the decorated room, and back up after. */
function useExposure(decor: CeoDecor | null, live: boolean) {
  const gl = useThree((s) => s.gl);
  useFrame((_, dt) => {
    const target = decor && live ? EXPOSURE * decor.exposure : EXPOSURE;
    const now = gl.toneMappingExposure;
    if (Math.abs(now - target) < 1e-3) {
      if (now !== target) gl.toneMappingExposure = target;
      return;
    }
    gl.toneMappingExposure = now + (target - now) * Math.min(1, dt * 3);
  });
  useEffect(() => {
    if (import.meta.env.DEV) {
      const w = window as unknown as { __season?: object };
      w.__season = Object.assign(w.__season ?? {}, { gl });
    }
    return () => void (gl.toneMappingExposure = EXPOSURE);
  }, [gl]);
}

/** Compiles the decor's programs off screen, then shows it (no hitch on the first look). */
function Reveal({ season, children }: { season: Season; children: ReactNode }) {
  const ref = useRef<Group>(null);
  const [ready, setReady] = useState(false);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    setReady(false);
    let gone = false;
    // Give the models a moment to arrive (each is its own Suspense), then warm what is there.
    const timer = setTimeout(() => {
      const g = ref.current;
      if (!g) return;
      if (import.meta.env.DEV) {
        const w = window as unknown as { __season?: object };
        w.__season = Object.assign(w.__season ?? {}, { group: g });
      }
      g.visible = true;
      gl.compileAsync(g, camera, scene)
        .catch(() => undefined)
        .then(() => !gone && setReady(true));
      g.visible = false;
    }, 1200);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [season, gl, scene, camera]);
  return (
    <group ref={ref} visible={ready}>
      {children}
    </group>
  );
}

export function SeasonDecor({ level, shown }: { level: number; shown: boolean }) {
  if (import.meta.env.DEV) {
    const w = window as unknown as { __season?: object };
    w.__season = Object.assign(w.__season ?? {}, { seasonStore, roomMood, setBakeMood });
  }
  const season = useSeason();
  const decor = level === CEO_LEVEL && season ? ceoDecor(season) : null;
  useColliders(decor, shown);
  useMood(decor, shown);
  useExposure(decor, shown);
  if (!decor || !season) return null;
  return (
    <group
      position={[0, floorY(level, 0), 0]}
      ref={(g) => {
        if (!import.meta.env.DEV || !g) return;
        const w = window as unknown as { __season?: object };
        w.__season = Object.assign(w.__season ?? {}, { root: g });
      }}
    >
      <Reveal season={season}>
        <Scene key={season} decor={decor} live={shown} />
      </Reveal>
    </group>
  );
}
