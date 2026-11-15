// A soft ambient fill for the inside of the HQ. The sun's shadow map is frozen while inside, and
// it puts the whole interior in shadow, so the hemisphere light alone would look flat and dark.
//
// The light is mounted for the whole session and only its intensity changes (0 outdoors), so the
// light count never changes and no material recompiles when the player walks in.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { AmbientLight } from "three";
import { CAMERA_BLEND_TIME } from "./dimensions";
import { interiorSession } from "./interiorStore";
import { Palette } from "./palette";

/** Ambient intensity inside. */
const INDOOR_INTENSITY = 0.8;

export function InteriorFill() {
  const light = useRef<AmbientLight>(null);
  useFrame((_, dt) => {
    const l = light.current;
    if (!l) return;
    // Linear ramp over the same time as the camera blend.
    const target = interiorSession.active ? INDOOR_INTENSITY : 0;
    const step = (INDOOR_INTENSITY * Math.min(dt, 0.1)) / CAMERA_BLEND_TIME;
    l.intensity = l.intensity < target ? Math.min(l.intensity + step, target) : Math.max(l.intensity - step, target);
  });
  return <ambientLight ref={light} color={Palette.fill} intensity={0} />;
}
