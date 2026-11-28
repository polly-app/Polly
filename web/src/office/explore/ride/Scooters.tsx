// The scooters on the island: the dock's four on the entrance plaza, the player's own (wherever
// it is, ridden or parked), and other people's. Each is a copy of one model whose moving parts
// (scripts/scooter/prep_scooter.py) follow a ScooterPose every frame: the bar and front wheel turn
// on the raked steering axis, the wheels spin, the stand folds, the deck rides its suspension,
// and the whole scooter pitches, leans and, after a crash, lies on its side.

import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BoxGeometry, Color, CylinderGeometry, Euler, type Group, Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3 } from "three";
import { AssetGLTFLoader, optimizedUrl } from "../../characters/loaders";
import { SCOOTER } from "./rideConstants";
import { BAY_SPACING, bayOfMine, DOCK_BAYS, dockBays, dockFrame, mine, mineSync, type ScooterPose, type ScooterSync } from "./scooterState";

const URL = optimizedUrl(`${import.meta.env.BASE_URL}models/vehicles/scooter.glb`);
/** The stand's fold, radians about its hinge: legs swing back up under the deck. */
const STAND_FOLD = 1.45;
/** Lying on its side, the bar end and the deck edge on the ground. */
const FALL_ROLL = 1.33;

type Parts = { root: Group; steer: Object3D | null; front: Object3D | null; rear: Object3D | null; stand: Object3D | null; frame: Object3D | null; axis: Vector3; lamp: Mesh; brake: Mesh; frontY: number; frameY: number; steerY: number };

const lampMaterial = () => new MeshStandardMaterial({ color: new Color("#fff6de"), emissive: new Color("#fff2cc"), emissiveIntensity: 0, roughness: 0.3 });
const brakeMaterial = () => new MeshStandardMaterial({ color: new Color("#5a0c0c"), emissive: new Color("#ff2a1a"), emissiveIntensity: 0.25, roughness: 0.4 });

function useScooterParts(): Parts {
  const gltf = useLoader(AssetGLTFLoader, URL);
  const parts = useMemo<Parts>(() => {
    const root = gltf.scene.clone(true) as Group;
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    const steer = root.getObjectByName("Steer") ?? null;
    const a = (steer?.userData.axis as number[] | undefined) ?? [0, 0.949, -0.316];
    // Lights: a small lamp at the head of the stem and a brake light on the rear fender.
    const lamp = new Mesh(new CylinderGeometry(0.022, 0.022, 0.012, 16).rotateX(Math.PI / 2), lampMaterial());
    lamp.position.set(0, 0.27, -0.03);
    steer?.add(lamp);
    const brake = new Mesh(new BoxGeometry(0.05, 0.014, 0.008), brakeMaterial());
    brake.position.set(0, 0.22, -0.552);
    brake.rotation.x = -0.35;
    root.add(brake);
    const front = root.getObjectByName("FrontWheel") ?? null;
    const frame = root.getObjectByName("Frame") ?? null;
    return {
      root,
      steer,
      front,
      rear: root.getObjectByName("RearWheel") ?? null,
      stand: root.getObjectByName("Stand") ?? null,
      frame,
      axis: new Vector3(a[0], a[1], a[2]).normalize(),
      lamp,
      brake,
      frontY: front?.position.y ?? 0,
      frameY: frame?.position.y ?? 0,
      steerY: steer?.position.y ?? 0,
    };
  }, [gltf]);
  useEffect(
    () => () => {
      for (const m of [parts.lamp, parts.brake]) {
        m.geometry.dispose();
        (m.material as MeshStandardMaterial).dispose();
      }
    },
    [parts],
  );
  return parts;
}

const e = new Euler(0, 0, 0, "YXZ");
const qa = new Quaternion();
const qb = new Quaternion();
const FWD = new Vector3(0, 0, 1);

/** Poses a scooter copy. */
export function poseScooter(p: Parts, s: ScooterPose) {
  const r = p.root;
  r.position.set(s.x, s.y, s.z);
  e.set(-s.pitch, s.yaw, -s.lean, "YXZ");
  r.quaternion.setFromEuler(e);
  if (s.fall > 1e-3) {
    // Over onto its side about the line along the ground.
    qb.setFromAxisAngle(FWD, -s.fallSide * FALL_ROLL * s.fall * s.fall);
    r.quaternion.multiply(qb);
  }
  // The deck and the stem ride the suspension; the wheels stay on the ground.
  const lift = s.susp * SCOOTER.deckLift;
  if (p.frame) p.frame.position.y = p.frameY + lift;
  if (p.steer) {
    p.steer.position.y = p.steerY + lift;
    p.steer.quaternion.copy(qa.setFromAxisAngle(p.axis, s.steer));
  }
  if (p.front) {
    p.front.position.y = p.frontY - lift;
    p.front.rotation.x = s.wheelF;
  }
  if (p.rear) p.rear.rotation.x = s.wheelR;
  if (p.stand) p.stand.rotation.x = (1 - s.stand) * STAND_FOLD;
  (p.lamp.material as MeshStandardMaterial).emissiveIntensity = s.ridden ? 2.2 : 0;
  (p.brake.material as MeshStandardMaterial).emissiveIntensity = 0.25 + s.brake * 3;
}

/** One scooter following `pose` every frame (or hidden while `hidden()` says so). With `sync`,
 * whoever moves its rider can also draw it right then (see ScooterSync). */
export function Scooter({ pose, hidden, sync }: { pose: () => ScooterPose | null; hidden?: () => boolean; sync?: ScooterSync }) {
  const parts = useScooterParts();
  const draw = useRef(() => {});
  draw.current = () => {
    const p = pose();
    const off = !p || (hidden?.() ?? false);
    parts.root.visible = !off;
    if (p && !off) poseScooter(parts, p);
  };
  useFrame(() => draw.current());
  useEffect(() => {
    if (!sync) return;
    const now = () => draw.current();
    sync.draw = now;
    return () => {
      if (sync.draw === now) sync.draw = null;
    };
  }, [sync]);
  return <primitive object={parts.root} />;
}

/** The dock's rack: a pale concrete pad with painted bay lines, and a steel hoop per bay that the
 * front wheel rolls into. Light, so the black decks and tyres stand out against it. */
function DockRack() {
  const group = useRef<Group>(null);
  const meshes = useMemo(() => {
    const pad = new MeshStandardMaterial({ color: new Color("#d3d1ca"), roughness: 0.92, metalness: 0 });
    const paint = new MeshStandardMaterial({ color: new Color("#f7f7f4"), roughness: 0.7, metalness: 0 });
    const steel = new MeshStandardMaterial({ color: new Color("#a9b0b6"), metalness: 0.75, roughness: 0.35 });
    const width = DOCK_BAYS * BAY_SPACING + 0.3;
    const plate = new Mesh(new BoxGeometry(width, 0.012, 1.25), pad);
    plate.position.set(0, 0.006, -0.02);
    const out: Mesh[] = [plate];
    // Bay lines: between the bays and at both ends, and one along the back.
    for (let i = 0; i <= DOCK_BAYS; i++) {
      const line = new Mesh(new BoxGeometry(0.04, 0.002, 1.15), paint);
      line.position.set((i - DOCK_BAYS / 2) * BAY_SPACING, 0.013, -0.02);
      out.push(line);
    }
    const back = new Mesh(new BoxGeometry(DOCK_BAYS * BAY_SPACING + 0.04, 0.002, 0.04), paint);
    back.position.set(0, 0.013, -0.6);
    out.push(back);
    for (let i = 0; i < DOCK_BAYS; i++) {
      // A hoop the front wheel rolls into, a little ahead of the axle.
      const x = (i - (DOCK_BAYS - 1) / 2) * BAY_SPACING;
      for (const side of [-1, 1]) {
        const post = new Mesh(new BoxGeometry(0.025, 0.32, 0.025), steel);
        post.position.set(x + side * 0.07, 0.16, 0.62);
        out.push(post);
      }
      const top = new Mesh(new BoxGeometry(0.165, 0.025, 0.025), steel);
      top.position.set(x, 0.32, 0.62);
      out.push(top);
    }
    for (const m of out) {
      m.castShadow = (m.geometry as BoxGeometry).parameters.height > 0.01;
      m.receiveShadow = true;
    }
    return { out, materials: [pad, paint, steel] };
  }, []);
  useEffect(
    () => () => {
      for (const m of meshes.out) m.geometry.dispose();
      for (const m of meshes.materials) m.dispose();
    },
    [meshes],
  );
  useEffect(() => {
    const f = dockFrame();
    const g = group.current;
    if (!g) return;
    g.position.set(f.x, f.y, f.z);
    g.rotation.y = f.yaw;
  }, []);
  return (
    <group ref={group}>
      {meshes.out.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  );
}

/** The dock and the player's own scooter. */
export function Scooters() {
  const bays = useMemo(() => dockBays(), []);
  return (
    <group>
      <DockRack />
      {bays.map((b, i) => (
        <Scooter key={i} pose={() => b} hidden={() => bayOfMine() === i} />
      ))}
      <Scooter pose={() => (mine.active ? mine.pose : null)} sync={mineSync} />
    </group>
  );
}
