// The lift of one floor: the door frame, two door leaves that slide into the jambs, a floor inlay
// and a handrail in the cabin, and the counter label above the doors. The Core blocks that make
// the cabin walls are drawn by FloorShell (or LobbyScene); this adds only the parts that move or
// belong to the lift.
//
// The doors and the counter are driven by `interiorSession` (written each frame by
// InteriorRuntime during a ride), so a floor that mounts in the middle of a ride picks up the
// right door position at once. Every tick of the counter plays `ding()`.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { Mesh } from "three";
import { ceilingY, floorY } from "./dimensions";
import { ding } from "./ding";
import { easedDoor } from "./doorEase";
import { interiorSession } from "./interiorStore";
import { liftFrame } from "./liftFrame";
import { themedMaterial, UNIT_BOX } from "./sharedGfx";
import type { Theme } from "./themes";
import "./tablet.css";

/** Height of the door leaves; the doorway above them is closed by a header. */
export const LEAF_H = 2.6;
const LEAF_T = 0.08;

const counterText = (counter: number, direction: number): string => (direction === 0 ? `${counter}` : `${direction > 0 ? "▲" : "▼"} ${counter}`);

type Props = { level: number; theme: Theme; /** False for a floor kept hidden in the Floor_Cache: no counter label. */ shown?: boolean };

export function Lift({ level, theme, shown: labelShown = true }: Props) {
  const { cabin: CABIN, cabinFrontZ: CABIN_FRONT_Z, doorHalf: DOOR_HALF } = liftFrame(level);
  const LEAF_Z = (CABIN.z1 + CABIN_FRONT_Z) / 2;
  /** A leaf slides this far to open: its own width, into the jamb beside the doorway. */
  const LEAF_W = DOOR_HALF;
  const cabinZ = (CABIN.z0 + CABIN.z1) / 2;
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
      // Closed: leaves meet at x = 0. Open: each has slid its full width into the jamb, easing
      // in and out (zero speed at both ends).
      const slide = easedDoor(door) * LEAF_W;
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

  const trim = themedMaterial(theme, "liftTrim");
  const headerH = Math.max(ceiling - floor - LEAF_H, 0);
  // Start where the doors are now, so a floor that mounts mid-ride never shows a wrong frame.
  const slide0 = easedDoor(interiorSession.door) * LEAF_W;
  return (
    <group>
      {/* Door leaves. */}
      <mesh ref={left} geometry={UNIT_BOX} material={themedMaterial(theme, "doorLeaf")} position={[-LEAF_W / 2 - slide0, floor + LEAF_H / 2, LEAF_Z]} scale={[LEAF_W, LEAF_H, LEAF_T]} />
      <mesh ref={right} geometry={UNIT_BOX} material={themedMaterial(theme, "doorLeaf")} position={[LEAF_W / 2 + slide0, floor + LEAF_H / 2, LEAF_Z]} scale={[LEAF_W, LEAF_H, LEAF_T]} />
      {/* Header over the doorway, and a trim strip along its lower edge. */}
      {headerH > 0 && (
        <mesh
          geometry={UNIT_BOX}
          material={themedMaterial(theme, "core")}
          position={[0, floor + LEAF_H + headerH / 2, LEAF_Z]}
          scale={[DOOR_HALF * 2, headerH, CABIN_FRONT_Z - CABIN.z1]}
        />
      )}
      <mesh geometry={UNIT_BOX} material={trim} position={[0, floor + LEAF_H + 0.03, CABIN_FRONT_Z + 0.01]} scale={[DOOR_HALF * 2 + 0.2, 0.06, 0.04]} />
      <mesh geometry={UNIT_BOX} material={trim} position={[-DOOR_HALF - 0.03, floor + LEAF_H / 2, CABIN_FRONT_Z + 0.01]} scale={[0.06, LEAF_H, 0.04]} />
      <mesh geometry={UNIT_BOX} material={trim} position={[DOOR_HALF + 0.03, floor + LEAF_H / 2, CABIN_FRONT_Z + 0.01]} scale={[0.06, LEAF_H, 0.04]} />
      {/* Cabin: floor inlay and a handrail along the back and side walls. */}
      <mesh geometry={UNIT_BOX} material={trim} position={[0, floor + 0.01, cabinZ]} scale={[CABIN.x1 - CABIN.x0 - 0.2, 0.02, CABIN.z1 - CABIN.z0 - 0.2]} />
      <mesh geometry={UNIT_BOX} material={trim} position={[0, floor + 0.95, CABIN.z0 + 0.03]} scale={[CABIN.x1 - CABIN.x0, 0.05, 0.05]} />
      <mesh geometry={UNIT_BOX} material={trim} position={[CABIN.x0 + 0.03, floor + 0.95, cabinZ]} scale={[0.05, 0.05, CABIN.z1 - CABIN.z0]} />
      <mesh geometry={UNIT_BOX} material={trim} position={[CABIN.x1 - 0.03, floor + 0.95, cabinZ]} scale={[0.05, 0.05, CABIN.z1 - CABIN.z0]} />
      {/* The counter, above the doors. */}
      {labelShown && <Html position={[0, floor + LEAF_H + 0.35, CABIN_FRONT_Z + 0.05]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div ref={label} className="lift-counter" aria-hidden="true" />
      </Html>}
    </group>
  );
}
