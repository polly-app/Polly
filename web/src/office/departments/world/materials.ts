// The materials department buildings and plots share: the towers' own solid material (same
// shader program, so placing a building compiles nothing new) and an unlit vertex-colour material
// for the lit parts.

import { type MeshStandardMaterial, MeshBasicMaterial } from "three";
import { towerSolidMaterial } from "../../world/towerSurface";

let solid: MeshStandardMaterial | null = null;
let light: MeshBasicMaterial | null = null;

export function solidMaterial(): MeshStandardMaterial {
  solid ??= towerSolidMaterial();
  return solid;
}

export function lightMaterial(): MeshBasicMaterial {
  light ??= new MeshBasicMaterial({ vertexColors: true });
  return light;
}
