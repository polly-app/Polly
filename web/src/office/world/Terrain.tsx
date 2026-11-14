import { useMemo } from "react";
import { MeshStandardMaterial } from "three";
import { getTerrain, TERRAIN_SIZE } from "./island";
import { groundDetailTexture } from "./textures";

export function Terrain() {
  const { geometry } = getTerrain();
  const material = useMemo(() => {
    const map = groundDetailTexture();
    map.repeat.set(TERRAIN_SIZE / 7, TERRAIN_SIZE / 7);
    return new MeshStandardMaterial({ vertexColors: true, map, roughness: 0.95, metalness: 0 });
  }, []);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}
