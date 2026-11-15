// The lift of one floor: two oak door leaves that slide into the jambs, the cabin's finish
// (liftCabin.ts: veneer walls, a fluted walnut side, a steel strip with a lit display and dot
// buttons, a stone floor, an oak ceiling in a lit cove, bronze architraves), and the counter label
// above the doors. The Core blocks behind the finish are drawn by FloorShell.
//
// The doors and the counter are driven by `interiorSession` (written each frame by
// InteriorRuntime during a ride), so a floor that mounts in the middle of a ride picks up the
// right door position at once. Every tick of the counter plays `ding()`.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { Color, type Mesh } from "three";
import { ceilingY, floorY } from "./dimensions";
import { ding } from "./ding";
import { easedDoor } from "./doorEase";
import { interiorSession } from "./interiorStore";
import { cabinParts, leafGeometry } from "./liftCabin";
import { liftFrame } from "./liftFrame";
import { themedMaterial, UNIT_BOX } from "./sharedGfx";
import { shellMaterial } from "./shellMaterials";
import { plateFor } from "./specialFloors";
import { solidSurface, surfaceMaterial } from "./surfaces";
import type { Theme } from "./themes";
import "./tablet.css";

/** Height of the door leaves; the doorway above them is closed by a header. */
export const LEAF_H = 2.6;
const LEAF_T = 0.08;
/** Open leaves go this far past the jamb, so their edges hide in the dark pocket (liftCabin.ts). */
const POCKET = 0.015;

const counterText = (counter: number, direction: number): string => (direction === 0 ? `${counter}` : `${direction > 0 ? "▲" : "▼"} ${counter}`);

/** Brushed steel for the feature strip, the operating panel and the sill. */
const STEEL = new Color("#b3b5b8");

type Props = {
  level: number;
  theme: Theme;
  /** False for a floor kept hidden in the Floor_Cache: no counter label. */
  shown?: boolean;
  /** The Dollhouse looks down into the floor: the cabin ceiling is not drawn. */
  dollhouse?: boolean;
};

export function Lift({ level, theme, shown: labelShown = true, dollhouse = false }: Props) {
  const { cabin: CABIN, cabinFrontZ: CABIN_FRONT_Z, doorHalf: DOOR_HALF } = liftFrame(level);
  const LEAF_Z = (CABIN.z1 + CABIN_FRONT_Z) / 2;
  /** A leaf slides this far to open: its own width, into the jamb beside the doorway. */
  const LEAF_W = DOOR_HALF;
  const floor = floorY(level, 0);
  const ceiling = ceilingY(level, 0);
  const left = useRef<Mesh>(null);
  const right = useRef<Mesh>(null);
  const label = useRef<HTMLDivElement>(null);
  const shown = useRef({ door: NaN, text: "" });
  const ticks = useRef(interiorSession.ticks);

  useFrame(() => {
    const door = interiorSession.door;
    if (door !== shown.current.door) {
      shown.current.door = door;
      // Closed: leaves meet at x = 0. Open: each has slid its full width (and the pocket) into the jamb, easing
      // in and out (zero speed at both ends).
      const slide = easedDoor(door) * (LEAF_W + POCKET);
      if (left.current) left.current.position.x = -LEAF_W / 2 - slide;
      if (right.current) right.current.position.x = LEAF_W / 2 + slide;
    }
    const text = counterText(interiorSession.counter, interiorSession.ride ? interiorSession.direction : 0);
    if (text !== shown.current.text || (label.current && label.current.textContent !== text)) {
      shown.current.text = text;
      if (label.current) label.current.textContent = text;
    }
    if (interiorSession.ticks !== ticks.current) {
      if (interiorSession.ticks > ticks.current) ding();
      ticks.current = interiorSession.ticks;
    }
  });

  const headerH = Math.max(ceiling - floor - LEAF_H, 0);
  const cabin = cabinParts(plateFor(level), ceiling - floor, LEAF_H, LEAF_T);
  const leaf = leafGeometry(LEAF_W, LEAF_H, LEAF_T);
  const oak = surfaceMaterial(theme, "oak");
  // Start where the doors are now, so a floor that mounts mid-ride never shows a wrong frame.
  const slide0 = easedDoor(interiorSession.door) * (LEAF_W + POCKET);
  return (
    <group>
      {/* Door leaves. */}
      <mesh ref={left} geometry={leaf} material={oak} position={[-LEAF_W / 2 - slide0, floor + LEAF_H / 2, LEAF_Z]} receiveShadow />
      <mesh ref={right} geometry={leaf} material={oak} position={[LEAF_W / 2 + slide0, floor + LEAF_H / 2, LEAF_Z]} receiveShadow />
      {/* Header over the doorway, inside the front wall. */}
      {headerH > 0 && (
        <mesh
          geometry={UNIT_BOX}
          material={themedMaterial(theme, "core")}
          position={[0, floor + LEAF_H + headerH / 2, LEAF_Z]}
          scale={[DOOR_HALF * 2, headerH, CABIN_FRONT_Z - CABIN.z1]}
        />
      )}
      {/* The cabin's finish. */}
      <group position={[0, floor, 0]}>
        <mesh geometry={cabin.oak} material={oak} receiveShadow />
        <mesh geometry={cabin.walnut} material={surfaceMaterial(theme, "walnut")} receiveShadow />
        <mesh geometry={cabin.stone} material={surfaceMaterial(theme, "stone")} receiveShadow />
        <mesh geometry={cabin.metal} material={solidSurface(theme, "metal", STEEL)} receiveShadow />
        <mesh geometry={cabin.bronze} material={shellMaterial(theme, "bronze")} receiveShadow />
        <mesh geometry={cabin.dark} material={shellMaterial(theme, "dark")} />
        <mesh geometry={cabin.lit} material={shellMaterial(theme, "glow")} />
        {!dollhouse && <mesh geometry={cabin.ceilingOak} material={oak} />}
        {!dollhouse && <mesh geometry={cabin.ceilingLit} material={shellMaterial(theme, "glow")} />}
      </group>
      {/* The counter, above the doors. */}
      {labelShown && <Html position={[0, floor + LEAF_H + 0.35, CABIN_FRONT_Z + 0.05]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div ref={label} className="lift-counter" aria-hidden="true" />
      </Html>}
    </group>
  );
}
