// Two hands holding the iPad's bottom corners: thumbs resting on the side bezels, palms behind
// the corners, wrists and sleeves running down out of view. Built from capsules and ellipsoids
// in the iPad's own frame (metres, origin at the screen centre on the glass), so they move with it.
// The player avatar's skinned hands were not reused: they come with the whole rig and would need
// posing bone by bone to grip; a few smooth shapes read better at this size.

import { useMemo } from "react";
import { CapsuleGeometry, Color, MeshPhysicalMaterial, Quaternion, SphereGeometry, Vector3 } from "three";
import { brand } from "../../../shared/brand";

type V3 = [number, number, number];
type Limb = { a: V3; b: V3; r: number };
type Blob = { at: V3; radii: V3; rz: number };

/** Natural skin, a warm mid tone. Not a brand colour. */
const SKIN = "#d9a184";
const UP = new Vector3(0, 1, 0);

/**
 * The left hand, relative to the device's bottom-left outer corner (x right, y up, z out of the
 * glass). The thumb crosses the corner diagonally on the bezel; the palm and fingers are behind
 * the device; the wrist runs down behind it and out of view. The right hand mirrors it.
 */
const THUMB: Limb[] = [
  { a: [-0.022, -0.03, -0.005], b: [-0.005, -0.007, 0.0045], r: 0.0105 },
  { a: [-0.005, -0.007, 0.0045], b: [0.0085, 0.0075, 0.0072], r: 0.0086 },
  { a: [0.0085, 0.0075, 0.0072], b: [0.0195, 0.0185, 0.0068], r: 0.0076 },
];
const WRIST: Limb[] = [{ a: [-0.006, -0.032, -0.02], b: [-0.022, -0.11, -0.012], r: 0.022 }];
const SLEEVE: Limb[] = [{ a: [-0.023, -0.104, -0.011], b: [-0.06, -0.36, 0.05], r: 0.031 }];
const BLOBS: Blob[] = [
  // The ball of the thumb just outside the corner, then the palm behind it.
  { at: [-0.017, -0.022, -0.006], radii: [0.019, 0.025, 0.014], rz: -0.8 },
  { at: [0.014, 0.004, -0.0195], radii: [0.046, 0.05, 0.012], rz: -0.7 },
  // Thumb joints, so the segments read as one smooth thumb.
  { at: [-0.005, -0.007, 0.0045], radii: [0.0094, 0.0094, 0.0094], rz: 0 },
  { at: [0.0085, 0.0075, 0.0072], radii: [0.0081, 0.0081, 0.0081], rz: 0 },
];

function capsule(l: Limb) {
  const a = new Vector3(...l.a);
  const b = new Vector3(...l.b);
  const dir = b.clone().sub(a);
  const len = dir.length();
  return {
    geo: new CapsuleGeometry(l.r, len, 10, 20),
    pos: a.add(b).multiplyScalar(0.5).toArray() as V3,
    quat: new Quaternion().setFromUnitVectors(UP, dir.normalize()),
  };
}

export function Hands({ outerW, outerH }: { outerW: number; outerH: number }) {
  const parts = useMemo(() => {
    const skin = new MeshPhysicalMaterial({
      color: SKIN,
      roughness: 0.58,
      sheen: 0.6,
      sheenColor: new Color(SKIN).lerp(new Color(brand.white), 0.55),
      sheenRoughness: 0.5,
      clearcoat: 0.06,
      clearcoatRoughness: 0.6,
      envMapIntensity: 0.55,
    });
    const sleeve = new MeshPhysicalMaterial({
      color: brand.purple,
      roughness: 0.82,
      sheen: 1,
      sheenColor: new Color(brand.lilac),
      sheenRoughness: 0.7,
      envMapIntensity: 0.5,
    });
    const sphere = new SphereGeometry(1, 32, 20);
    return {
      skin,
      sleeve,
      sphere,
      thumb: THUMB.map(capsule),
      wrist: WRIST.map(capsule),
      cuff: SLEEVE.map(capsule),
    };
  }, []);

  const hand = (
    <>
      {[...parts.thumb, ...parts.wrist].map((c, i) => (
        <mesh key={`s${i}`} geometry={c.geo} position={c.pos} quaternion={c.quat} material={parts.skin} frustumCulled={false} />
      ))}
      {parts.cuff.map((c, i) => (
        <mesh key={`c${i}`} geometry={c.geo} position={c.pos} quaternion={c.quat} material={parts.sleeve} frustumCulled={false} />
      ))}
      {BLOBS.map((b, i) => (
        <mesh key={`b${i}`} geometry={parts.sphere} position={b.at} scale={b.radii} rotation={[0, 0, b.rz]} material={parts.skin} frustumCulled={false} />
      ))}
    </>
  );
  return (
    <>
      <group position={[-outerW / 2, -outerH / 2, 0]}>{hand}</group>
      <group position={[outerW / 2, -outerH / 2, 0]} scale={[-1, 1, 1]}>
        {hand}
      </group>
    </>
  );
}
