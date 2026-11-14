// Road ribbons draped over the (already flattened) terrain, with concrete sidewalks
// underneath, plus the paved plaza where the office building will stand.

import { useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Vector3 } from "three";
import { asphaltTexture, pavingTexture, sidewalkTexture } from "./textures";
import { groundHeight, PLAZA_HEIGHT, PLAZA_RADIUS, ROAD_WIDTH, ROADS, type Road } from "./island";

function ribbon(road: Road, halfWidth: number, lift: number, tileLength: number): BufferGeometry {
  const pts = road.points;
  const n = pts.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tangent = new Vector3();
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const prev = pts[i > 0 ? i - 1 : road.closed ? n - 2 : 0];
    const next = pts[i < n - 1 ? i + 1 : road.closed ? 1 : n - 1];
    tangent.subVectors(next, prev).setY(0).normalize();
    const sx = -tangent.z * halfWidth;
    const sz = tangent.x * halfWidth;
    const p = pts[i];
    if (i > 0) dist += p.distanceTo(pts[i - 1]);
    const lx = p.x - sx;
    const lz = p.z - sz;
    const rx = p.x + sx;
    const rz = p.z + sz;
    // Smoothed road profile; the terrain under it is carved to the same height.
    const y = Math.max(road.heights[i], groundHeight(p.x, p.z)) + lift;
    positions.push(lx, y, lz, rx, y, rz);
    uvs.push(0, dist / tileLength, 1, dist / tileLength);
    if (i < n - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function Roads() {
  const { meshes, plazaMaterial } = useMemo(() => {
    const asphalt = asphaltTexture();
    const sidewalk = sidewalkTexture();
    // Polygon offset decides who wins where ribbons overlap: ring road > avenues > sidewalks.
    const majorMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const minorMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    // Driveways sit under the roads they join but over sidewalks and the plaza.
    const driveMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -2.5 });
    const walkMat = new MeshStandardMaterial({ map: sidewalk, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const paving = pavingTexture();
    paving.repeat.set((PLAZA_RADIUS * 2) / 12, (PLAZA_RADIUS * 2) / 12);
    const plazaMaterial = new MeshStandardMaterial({ map: paving, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const meshes = ROADS.flatMap((road) => {
      const width = road.width ?? ROAD_WIDTH;
      const drive = road.id.startsWith("drive");
      return [
        { key: `${road.id}-walk`, geometry: ribbon(road, width / 2 + 2.2, 0.14, 8), material: walkMat },
        { key: road.id, geometry: ribbon(road, width / 2, 0.2, width), material: drive ? driveMat : road.major ? majorMat : minorMat },
      ];
    });
    return { meshes, plazaMaterial };
  }, []);

  return (
    <group>
      {meshes.map((m) => (
        <mesh key={m.key} geometry={m.geometry} material={m.material} receiveShadow />
      ))}
      <mesh position={[0, PLAZA_HEIGHT + 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]} material={plazaMaterial} receiveShadow>
        <circleGeometry args={[PLAZA_RADIUS, 96]} />
      </mesh>
    </group>
  );
}
