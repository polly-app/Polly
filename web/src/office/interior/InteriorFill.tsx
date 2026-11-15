// Office lighting for the inside of the HQ. The tower's own glass shades the whole interior from
// the sun, so without help the floor is lit by the sky alone and everything looks flat. Two lights
// stand in for the ceiling panels: a warm ambient fill, and a soft key light from almost straight
// above (no shadows) that gives desks, sofas and people a lit top and darker sides.
//
// Both lights are mounted for the whole session and only their intensity and colour change (0
// outdoors), so the light count never changes and no material recompiles when the player walks in
// or the theme changes.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { AmbientLight, DirectionalLight } from "three";
import { CAMERA_BLEND_TIME } from "./dimensions";
import { interiorSession } from "./interiorStore";
import { paletteFor } from "./palette";
import type { Theme } from "./themes";
import { useTheme } from "./themeStore";

/** Intensities inside, per theme: the Halloween office is dim and lit warm. */
const LEVELS: Record<Theme, { ambient: number; key: number }> = {
  default: { ambient: 0.3, key: 0.9 },
  halloween: { ambient: 0.16, key: 0.45 },
};
/** Direction the key light comes from (it is a directional light, so only the direction matters). */
const KEY_FROM: [number, number, number] = [6, 20, 9];

export function InteriorFill() {
  const theme = useTheme();
  const { ambient: AMBIENT, key: KEY } = LEVELS[theme];
  const palette = paletteFor(theme);
  const ambient = useRef<AmbientLight>(null);
  const key = useRef<DirectionalLight>(null);
  useFrame((_, dt) => {
    // Linear ramp over the same time as the camera blend.
    const k = Math.min(dt, 0.1) / CAMERA_BLEND_TIME;
    const ramp = (l: AmbientLight | DirectionalLight | null, full: number) => {
      if (!l) return;
      const target = interiorSession.active ? full : 0;
      const step = full * k;
      l.intensity = l.intensity < target ? Math.min(l.intensity + step, target) : Math.max(l.intensity - step, target);
    };
    ramp(ambient.current, AMBIENT);
    ramp(key.current, KEY);
  });
  return (
    <>
      <ambientLight ref={ambient} color={palette.fill} intensity={0} />
      <directionalLight ref={key} color={palette.lamp} position={KEY_FROM} intensity={0} />
    </>
  );
}
