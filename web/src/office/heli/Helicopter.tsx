// The helicopter: flown by the title screen's film, parked on the helipad the rest of the time
// (heliState.ts). One copy of the prepared model (scripts/helicopter/prep_helicopter.py) whose
// moving parts follow the pose every frame:
//
// - the main rotor turns clockwise seen from above; past a third of its speed a soft disc fades in
//   over the blades, and the blades themselves are held under 3.2 turns a second on screen, so a
//   three-blade rotor at 60 frames never strobes backwards;
// - the tail fan spins in its shroud; the left rear door pops out and slides aft along its rail;
// - red beacons flash on the fin and the belly, the navigation lights burn red (left) and green;
// - a pilot sits in the right front seat while the film runs;
// - rotor wash blows dust off the pad when it is low;
// - parked, it is solid (a few boxes the player and the camera collide with) and casts into the
//   island's static shadow map; flying, it casts into the cascade as a moving caster.

import { useFrame, useLoader } from "@react-three/fiber";
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  Euler,
  type Group,
  LOD,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Points,
  PointsMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";
import { Character } from "../characters/Character";
import { AssetGLTFLoader, optimizedUrl } from "../characters/loaders";
import { useIntro } from "../intro/introStore";
import { addCollider } from "../world/colliders";
import { markDynamicCasterMoved } from "../world/shadows/cascadeState";
import { SHADOW_STATIC } from "../world/shadows/layers";
import { markSceneChange } from "../world/shadows/sceneChange";
import { helipadTop } from "../world/helipadSite";
import { CABIN, filmHeli, type HeliPose, parkedPose } from "./heliState";

const URL = optimizedUrl(`${import.meta.env.BASE_URL}models/vehicles/helicopter.glb`);
/** Main rotor at flight speed, turns a second (about 390 rpm). */
const ROTOR_RPS = 6.5;
/** The most the blades turn on screen, turns a second: a third of a turn per blade every 6 frames. */
const ROTOR_SHOWN_RPS = 3.2;
const FAN_RPS = 3;
/** Beyond this distance the simplified copy is drawn. */
const LOD_DISTANCE = 45;
const PILOT = { avatar: "Business_Male_06", badge: null } as const;

type Parts = { rotor: Object3D | null; fan: Object3D | null; door: Object3D | null; doorRest: Vector3 };

function partsOf(root: Object3D, suffix: string): Parts {
  const door = root.getObjectByName(`Door${suffix}`) ?? null;
  return {
    rotor: root.getObjectByName(`Rotor${suffix}`) ?? null,
    fan: root.getObjectByName(`Fan${suffix}`) ?? null,
    door,
    doorRest: door ? door.position.clone() : new Vector3(),
  };
}

/** A soft round spot (beacon glow, dust puff): white, alpha falling off from the middle. */
function spotTexture(size = 64): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * The spinning rotor's disc, as an alpha map (grey levels on black: three reads the green channel):
 * faint over most of the span, a darker band where the tips run, a few streaks.
 */
function discTexture(size = 512): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  const grey = (v: number) => `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, grey(0));
  grad.addColorStop(0.1, grey(0));
  grad.addColorStop(0.22, grey(0.3));
  grad.addColorStop(0.85, grey(0.42));
  grad.addColorStop(0.93, grey(0.85));
  grad.addColorStop(0.985, grey(0.6));
  grad.addColorStop(1, grey(0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // Streaks: thin darker arcs where the blades' edges catch the light.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.strokeStyle = `rgba(0,0,0,${0.18 + 0.12 * ((i * 7) % 3)})`;
    g.lineWidth = 2 + (i % 3);
    g.beginPath();
    g.arc(r, r, r * (0.3 + ((i * 37) % 60) / 100), a, a + 0.9);
    g.stroke();
  }
  return new CanvasTexture(c);
}

type Lamp = { mesh: Mesh; glow: Sprite; flash: number | null };

function makeLamp(color: string, size: number, glowSize: number, glowTex: CanvasTexture, flash: number | null): Lamp {
  const mesh = new Mesh(new SphereGeometry(size, 10, 8), new MeshBasicMaterial({ color: new Color(color) }));
  const glow = new Sprite(new SpriteMaterial({ map: glowTex, color: new Color(color), blending: AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(glowSize);
  mesh.add(glow);
  return { mesh, glow, flash };
}

const DUST = 64;
const DUST_LIFE = 1.5;

/** Dust blown off the pad by the rotor wash: puffs that roll outward from under the helicopter and fade. */
function makeDust(tex: CanvasTexture) {
  const geometry = new BufferGeometry();
  const pos = new Float32Array(DUST * 3);
  const col = new Float32Array(DUST * 4);
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("color", new BufferAttribute(col, 4));
  const material = new PointsMaterial({ size: 2.6, map: tex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const live = Array.from({ length: DUST }, () => ({ age: DUST_LIFE, x: 0, y: 0, z: 0, vx: 0, vz: 0 }));
  return { points, live, pos, col, geometry, material, carry: 0 };
}

type Built = ReturnType<typeof buildHeli>;
/**
 * The scene graph made from the loaded model, once per load: the model's nodes move into an LOD
 * (and React may run a component's memo twice), so it is built once and kept for the app's life.
 */

function buildHeli(scene: Group) {
  const top = scene.getObjectByName("Helicopter") ?? scene.children[0];
  const lod1 = (top.userData.lods as Object3D[] | undefined)?.[0] ?? null;
  const lod = new LOD();
  lod.addLevel(top, 0);
  if (lod1) lod.addLevel(lod1, LOD_DISTANCE);
  const meshes: Mesh[] = [];
  for (const o of [top, lod1]) {
    o?.traverse((m) => {
      if (!(m instanceof Mesh)) return;
      meshes.push(m);
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = (Array.isArray(m.material) ? m.material : [m.material]) as MeshStandardMaterial[];
      for (const mat of mats) {
        if (mat.transparent) {
          // The cabin glass: see-through, no depth write, so the seats and the people show.
          mat.depthWrite = false;
          m.castShadow = false;
        }
      }
    });
  }
  const near = partsOf(top, "");
  const far = lod1 ? partsOf(lod1, "_lod1") : null;
  const marker = (name: string) => top.getObjectByName(name)?.position.clone() ?? new Vector3();

  // The rotor disc, just under the hub where the blades run.
  const tex = discTexture();
  const disc = new Mesh(
    new CircleGeometry(((near.rotor?.userData.radius as number | undefined) ?? 4.85) * 1.01, 64).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: new Color("#2b2e31"), alphaMap: tex, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, roughness: 0.6, metalness: 0.2 }),
  );
  disc.position.set(0, (near.rotor?.position.y ?? 2.94) - 0.12, 0);
  disc.renderOrder = 2;
  top.add(disc);

  const glowTex = spotTexture();
  const lamps: Lamp[] = [
    makeLamp("#ff2a1f", 0.05, 1.1, glowTex, 0),
    makeLamp("#ff2a1f", 0.05, 1.1, glowTex, 0.5),
    makeLamp("#ff3b2e", 0.035, 0.55, glowTex, null),
    makeLamp("#3dff7a", 0.035, 0.55, glowTex, null),
  ];
  lamps[0].mesh.position.copy(marker("Beacon"));
  lamps[1].mesh.position.copy(marker("Belly"));
  lamps[2].mesh.position.copy(marker("NavLeft"));
  lamps[3].mesh.position.copy(marker("NavRight"));
  for (const l of lamps) top.add(l.mesh);

  const dust = makeDust(spotTexture());
  return { lod, top, near, far, disc, lamps, dust, meshes, textures: [tex, glowTex, dust.material.map!] };
}

function builtFor(scene: Group): Built {
  // Kept on the loaded scene itself, so a hot reload of this module finds it too.
  const ud = scene.userData as { heli?: Built };
  return (ud.heli ??= buildHeli(scene));
}

function HeliModel() {
  const gltf = useLoader(AssetGLTFLoader, URL);
  const phase = useIntro();
  const group = useRef<Group>(null);
  const built = builtFor(gltf.scene);

  const st = useRef({ rotor: 0, fan: 0, t: 0, parked: null as boolean | null, pose: parkedPose(), last: new Vector3(Infinity, 0, 0) });
  const euler = useMemo(() => new Euler(0, 0, 0, "YXZ"), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const s = st.current;
    const g = group.current;
    if (!g) return;
    const p: HeliPose = filmHeli.active ? filmHeli.pose : parkedPose(s.pose);
    s.t += dt;

    // Parked: into the static shadow map (once), and still. Flying: a moving caster.
    const parked = !filmHeli.active;
    if (parked !== s.parked) {
      s.parked = parked;
      for (const m of built.meshes) {
        if (parked && m.castShadow) m.layers.enable(SHADOW_STATIC);
        else m.layers.disable(SHADOW_STATIC);
      }
      markSceneChange();
    }
    if (!parked) markDynamicCasterMoved();

    g.position.set(p.x, p.y, p.z);
    euler.set(-p.pitch, p.yaw, -p.roll, "YXZ");
    g.quaternion.setFromEuler(euler);

    // Rotor: clockwise from above, its on-screen rate held under ROTOR_SHOWN_RPS.
    const spin = Math.min(p.rotor * ROTOR_RPS, ROTOR_SHOWN_RPS) * Math.PI * 2;
    s.rotor = (s.rotor - spin * dt) % (Math.PI * 2);
    s.fan = (s.fan + p.rotor * FAN_RPS * Math.PI * 2 * dt) % (Math.PI * 2);
    for (const parts of [built.near, built.far]) {
      if (!parts) continue;
      if (parts.rotor) parts.rotor.rotation.y = s.rotor;
      if (parts.fan) parts.fan.rotation.x = s.fan;
      if (parts.door) {
        // Out from the skin first, then aft along the rail.
        const pop = Math.min(p.door / 0.15, 1);
        const slide = Math.max((p.door - 0.15) / 0.85, 0);
        const ud = parts.door.userData as { pop?: number; slide?: number };
        parts.door.position.set(parts.doorRest.x + (ud.pop ?? 0.05) * pop, parts.doorRest.y, parts.doorRest.z - (ud.slide ?? 0.97) * slide * slide * (3 - 2 * slide));
      }
    }
    const blur = Math.min(Math.max((p.rotor - 0.3) / 0.45, 0), 1);
    (built.disc.material as MeshStandardMaterial).opacity = 0.3 * blur * blur * (3 - 2 * blur);
    built.disc.visible = blur > 0.01;

    // Lights: beacons flash (a short bright pulse a second), navigation lights steady.
    for (const l of built.lamps) {
      l.mesh.visible = p.lights;
      if (!p.lights) continue;
      if (l.flash === null) {
        l.glow.material.opacity = 0.55;
        continue;
      }
      const ph = (s.t + l.flash) % 1;
      const on = ph < 0.14 ? 1 - ph / 0.14 : 0;
      (l.mesh.material as MeshBasicMaterial).color.setRGB(0.35 + 0.65 * on, 0.04 + 0.12 * on, 0.03 + 0.1 * on);
      l.glow.material.opacity = on;
      l.glow.scale.setScalar(0.4 + 1.6 * on);
    }

    // Rotor wash: puffs from under the rotor, rolling outward over the pad.
    const d = built.dust;
    d.carry += p.wash * 60 * dt;
    const ground = helipadTop();
    for (let i = 0; i < DUST; i++) {
      const q = d.live[i];
      if (d.carry >= 1 && q.age >= DUST_LIFE) {
        d.carry -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = 1.2 + Math.random() * 2;
        const v = 3.5 + Math.random() * 4 * p.wash;
        q.age = 0;
        q.x = p.x + Math.sin(a) * r;
        q.z = p.z + Math.cos(a) * r;
        q.y = ground + 0.15;
        q.vx = Math.sin(a) * v;
        q.vz = Math.cos(a) * v;
      }
      q.age += dt;
      const k = Math.min(q.age / DUST_LIFE, 1);
      q.x += q.vx * dt;
      q.z += q.vz * dt;
      q.y += 0.25 * dt;
      q.vx *= 1 - 0.9 * dt;
      q.vz *= 1 - 0.9 * dt;
      d.pos[i * 3] = q.x;
      d.pos[i * 3 + 1] = q.y;
      d.pos[i * 3 + 2] = q.z;
      const alpha = k >= 1 ? 0 : 0.16 * Math.sin(k * Math.PI);
      d.col.set([0.78, 0.76, 0.7, alpha], i * 4);
    }
    d.carry = Math.min(d.carry, 4);
    d.geometry.attributes.position.needsUpdate = true;
    d.geometry.attributes.color.needsUpdate = true;
    d.points.visible = p.wash > 0.01 || d.live.some((q) => q.age < DUST_LIFE);
  });

  const pilot = phase !== "done";
  const seat = CABIN.pilotSeat;
  return (
    <>
      <group ref={group}>
        <primitive object={built.lod} />
        {pilot && (
          <Suspense fallback={null}>
            <Character appearance={PILOT} action="sit" position={[seat.x, seat.y, seat.z]} rotationY={0} />
          </Suspense>
        )}
      </group>
      <primitive object={built.dust.points} />
    </>
  );
}

/** The parked helicopter's solid parts: cabin and skids, tail boom and fin, the stabiliser. */
function ParkedColliders() {
  const boxes = useMemo(() => {
    const p = parkedPose();
    const material = new MeshBasicMaterial();
    const box = (hx: number, y0: number, y1: number, z0: number, z1: number) => {
      const m = new Mesh(new BoxGeometry(hx * 2, y1 - y0, z1 - z0), material);
      const c = Math.cos(p.yaw);
      const s = Math.sin(p.yaw);
      const lz = (z0 + z1) / 2;
      m.position.set(p.x + s * lz, p.y + (y0 + y1) / 2, p.z + c * lz);
      m.rotation.y = p.yaw;
      m.visible = false;
      m.updateMatrixWorld(true);
      return m;
    };
    return { list: [box(1.38, 0, 3.16, -1.04, 3.74), box(0.48, 0, 2.65, -7.13, -1.04), box(1.67, 1.38, 2.19, -5.4, -4.37)], material };
  }, []);
  useEffect(() => {
    const offs = boxes.list.map((m) => addCollider(m));
    return () => {
      offs.forEach((off) => off());
      for (const m of boxes.list) m.geometry.dispose();
      boxes.material.dispose();
    };
  }, [boxes]);
  return null;
}

/** If the model cannot load or build, the office goes on without it (the pad stays). */
class HeliBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[helicopter] not drawn:", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Helicopter() {
  return (
    <HeliBoundary>
      <ParkedColliders />
      <Suspense fallback={null}>
        <HeliModel />
      </Suspense>
    </HeliBoundary>
  );
}
