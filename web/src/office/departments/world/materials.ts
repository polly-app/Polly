// The materials department buildings and plots share: the towers' own solid material (same
// shader program, so placing a building compiles nothing new) and an unlit vertex-colour material
// for the lit parts, tinted orange in the Halloween theme like the plaza's glow.

import { Color, type MeshStandardMaterial, MeshBasicMaterial } from "three";
import type { Theme } from "../../interior/themes";
import { towerSolidMaterial } from "../../world/towerSurface";

let solid: MeshStandardMaterial | null = null;
const lights: Partial<Record<Theme, MeshBasicMaterial>> = {};
const TINT: Record<Theme, Color> = { default: new Color(1, 1, 1), halloween: new Color(1.0, 0.55, 0.22) };

export function solidMaterial(): MeshStandardMaterial {
  solid ??= towerSolidMaterial();
  return solid;
}

export function lightMaterial(theme: Theme): MeshBasicMaterial {
  lights[theme] ??= new MeshBasicMaterial({ vertexColors: true, color: TINT[theme] });
  return lights[theme]!;
}
