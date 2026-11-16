// Live lighting for what moves or changes inside the HQ. The room itself (floor, ceiling, Core,
// columns) carries baked light (bake/lightmaps.ts), and its materials keep only a small share of
// these lights. What is not baked, furniture and people, takes them: a warm ambient fill and a soft
// key light from almost straight above (no shadows) that gives desks, sofas and people a lit top
// and darker sides, both set low so they sit in the baked room rather than light it. Characters
// stand on a soft contact blob (world/shadows/BlobShadows).
//
// Both lights are mounted for the whole session and only their intensity and colour change (0
// outdoors), so the light count never changes and no material recompiles when the player walks in
// or the theme changes.

import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { type AmbientLight, Color, type DirectionalLight, type HemisphereLight } from "three";
import { CAMERA_BLEND_TIME } from "./dimensions";
import { interiorSession } from "./interiorStore";
import { paletteFor } from "./palette";
import type { Theme } from "./themes";
import { useTheme } from "./themeStore";

/** Intensities inside, per theme: the Halloween office is dim and lit warm. */
const LEVELS: Record<Theme, { ambient: number; key: number }> = {
  default: { ambient: 0.24, key: 0.7 },
  halloween: { ambient: 0.08, key: 0.3 },
};
/** Direction the key light comes from (it is a directional light, so only the direction matters). */
const KEY_FROM: [number, number, number] = [6, 20, 9];
/**
 * The scene's sky light has a grass-green ground colour: indoors that green lit every surface
 * facing down (the ceiling looked olive). While inside, its ground colour eases to the warm
 * bounce of a lit office floor; only the colour changes, so no shader recompiles.
 */
const INDOOR_GROUND: Record<Theme, Color> = { default: new Color("#d9cfc2"), halloween: new Color("#3a2c3e") };

export function InteriorFill() {
  const scene = useThree((s) => s.scene);
  const hemi = useRef<{ light: HemisphereLight; outdoor: Color; k: number } | null>(null);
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
    // The sky light's ground colour, eased with the same ramp.
    if (!hemi.current) {
      let found: HemisphereLight | null = null;
      scene.traverse((o) => {
        if (!found && (o as HemisphereLight).isHemisphereLight) found = o as HemisphereLight;
      });
      if (found) hemi.current = { light: found, outdoor: (found as HemisphereLight).groundColor.clone(), k: 0 };
    }
    const h = hemi.current;
    if (h) {
      const target = interiorSession.active ? 1 : 0;
      const next = h.k < target ? Math.min(h.k + k, target) : Math.max(h.k - k, target);
      if (next !== h.k || next > 0) {
        h.k = next;
        h.light.groundColor.copy(h.outdoor).lerp(INDOOR_GROUND[theme], next);
      }
    }
  });
  return (
    <>
      <ambientLight ref={ambient} color={palette.fill} intensity={0} />
      <directionalLight ref={key} color={palette.lamp} position={KEY_FROM} intensity={0} />
    </>
  );
}
