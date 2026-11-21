// The lift of one floor: two oak door leaves that slide into the jambs, the cabin's finish
// (liftCabin.ts: veneer walls, a fluted walnut side, a steel strip with a lit display and dot
// buttons, a stone floor, an oak ceiling in a lit cove, bronze architraves, a hall station), and
// the floor indicator's faces (liftCounter.ts). The Core blocks behind the finish are drawn by
// FloorShell.
//
// The doors and the counter are driven by `interiorSession` (written each frame by
// InteriorRuntime during a ride), so a floor that mounts in the middle of a ride picks up the
// right door position at once. Every tick of the counter plays `ding()`.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { Color, type Mesh } from "three";
import { ceilingY, floorY } from "./dimensions";
import { ding } from "./ding";
import { easedDoor } from "./doorEase";
import { interiorSession } from "./interiorStore";
import { cabinParts, leafGeometry } from "./liftCabin";
import { counterArrow, counterMaterial, showCounter } from "./liftCounter";
import { liftFrame } from "./liftFrame";
import { themedMaterial, UNIT_BOX } from "./sharedGfx";
import { shellMaterial } from "./shellMaterials";
import { plateFor } from "./specialFloors";
import { solidSurface, surfaceMaterial } from "./surfaces";
import type { Theme } from "./themes";

/** Height of the door leaves; the doorway above them is closed by a header. */
export const LEAF_H = 2.6;
const LEAF_T = 0.08;
/** Open leaves go this far past the jamb, so their edges hide in the dark pocket (liftCabin.ts). */
const POCKET = 0.015;
/**
 * Shut, the leaves overlap this much in the middle (one a hair in front of the other), so no
 * hairline of the bright landing shows between them as they meet.
 */
const OVERLAP = 0.006;
const LEAF_STAGGER = 0.004;

/** Brushed steel for the feature strip, the operating panel and the sill. */
const STEEL = new Color("#b3b5b8");

type Props = {
  level: number;
  theme: Theme;
  /** False for a floor kept hidden in the Floor_Cache: its lift does not redraw the indicator. */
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
  const shown = useRef({ door: NaN });
  const ticks = useRef(interiorSession.ticks);

  useFrame(() => {
    const door = interiorSession.door;
    if (door !== shown.current.door) {
      shown.current.door = door;
      // Closed: leaves meet at x = 0. Open: each has slid its full width (and the pocket) into the jamb, easing
      // in and out (zero speed at both ends).
      const slide = easedDoor(door) * (LEAF_W + POCKET + OVERLAP);
      if (left.current) left.current.position.x = -LEAF_W / 2 + OVERLAP - slide;
      if (right.current) right.current.position.x = LEAF_W / 2 - OVERLAP + slide;
    }
    if (labelShown) showCounter(theme, interiorSession.counter, counterArrow(interiorSession.direction, interiorSession.ride !== null));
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
  const slide0 = easedDoor(interiorSession.door) * (LEAF_W + POCKET + OVERLAP);
  return (
    <group>
      {/* Door leaves. */}
      <mesh ref={left} geometry={leaf} material={oak} position={[-LEAF_W / 2 + OVERLAP - slide0, floor + LEAF_H / 2, LEAF_Z - LEAF_STAGGER]} receiveShadow />
      <mesh ref={right} geometry={leaf} material={oak} position={[LEAF_W / 2 - OVERLAP + slide0, floor + LEAF_H / 2, LEAF_Z + LEAF_STAGGER]} receiveShadow />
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
        <mesh geometry={cabin.counter} material={counterMaterial(theme)} />
        {!dollhouse && <mesh geometry={cabin.ceilingOak} material={oak} />}
        {!dollhouse && <mesh geometry={cabin.ceilingLit} material={shellMaterial(theme, "glow")} />}
      </group>
    </group>
  );
}
