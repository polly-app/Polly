// Road ribbons draped over the (already flattened) terrain, with concrete sidewalks underneath,
// the junction mouths where a side road meets a main road, and the paved plaza around the HQ.
//
// Surfaces that share a level are layered by polygon offset, lowest first: sidewalks (ring, then
// side roads, then driveways), the plaza, driveways, avenues, the ring road. That only settles
// exact ties, so marked asphalt never overlaps marked asphalt: a side road stops short of the road
// it joins, and the junction mouth (a few centimetres proud) bridges the gap.

import { useLayoutEffect, useMemo, useRef } from "react";
import { BufferGeometry, Float32BufferAttribute, type Material, type Mesh, MeshStandardMaterial, ShapeUtils, Vector2, Vector3 } from "three";
import { detailCull } from "./detailCull";
import { asphaltPlainTexture, asphaltTexture, pavingTexture, sidewalkTexture } from "./textures";
import { groundHeight, type Junction, junctionCuts, JUNCTIONS, PLAZA_HEIGHT, PLAZA_RADIUS, ROAD_WIDTH, ROADS, type Road, SIDEWALK } from "./island";

const ROAD_LIFT = 0.2;
const WALK_LIFT = 0.14;
/** How far a junction mouth sits above the road surfaces it covers, and paint above that. */
const MOUTH_LIFT = 0.03;
const PAINT_LIFT = 0.015;

/** The road's centreline with `start` and `end` metres cut off its ends. */
function trimmed(road: Road, start: number, end: number): { pts: Vector3[]; heights: number[] } {
  if (road.closed || (start <= 0 && end <= 0)) return { pts: road.points, heights: road.heights };
  const src = road.points;
  const run = [0];
  for (let i = 1; i < src.length; i++) run.push(run[i - 1] + src[i].distanceTo(src[i - 1]));
  const from = start;
  const to = run[run.length - 1] - end;
  const pts: Vector3[] = [];
  const heights: number[] = [];
  const cut = (s: number) => {
    let i = 1;
    while (i < run.length - 1 && run[i] < s) i++;
    const t = (s - run[i - 1]) / (run[i] - run[i - 1] || 1);
    pts.push(src[i - 1].clone().lerp(src[i], t));
    heights.push(road.heights[i - 1] + (road.heights[i] - road.heights[i - 1]) * t);
  };
  if (to - from < 0.5) return { pts: [], heights: [] };
  cut(from);
  for (let i = 0; i < src.length; i++)
    if (run[i] > from + 0.05 && run[i] < to - 0.05) {
      pts.push(src[i]);
      heights.push(road.heights[i]);
    }
  cut(to);
  return { pts, heights };
}

function ribbon(road: Road, halfWidth: number, lift: number, tileLength: number, trimStart = 0, trimEnd = 0): BufferGeometry {
  const { pts, heights } = trimmed(road, trimStart, trimEnd);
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
    const y = Math.max(heights[i], groundHeight(p.x, p.z)) + lift;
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

/** Upward-facing polygon from points in world (x, z), at height y(x, z); uv in world metres. */
function flatShape(points: Vector2[], y: (x: number, z: number) => number, tile: number): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const p of points) {
    positions.push(p.x, y(p.x, p.y), p.y);
    normals.push(0, 1, 0);
    uvs.push(p.x / tile, p.y / tile);
  }
  const indices: number[] = [];
  for (const [a, b, c] of ShapeUtils.triangulateShape(points, [])) {
    // Wind each triangle so it faces up.
    const up = (points[b].y - points[a].y) * (points[c].x - points[a].x) - (points[b].x - points[a].x) * (points[c].y - points[a].y);
    if (up >= 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

/**
 * The mouth of a junction: plain asphalt from just inside the main road's edge line out along the
 * side road, flaring to the main road with rounded corners, and a stop line on the approach lane.
 * Laid out in (a, b): a metres along the side road from the main road's edge, b along the main
 * road, which also handles side roads that arrive at an angle.
 */
function mouth(j: Junction): { asphalt: BufferGeometry; stop: BufferGeometry } {
  const sin = Math.abs(j.dx * j.tz - j.dz * j.tx);
  const s0 = j.mainHalf / sin;
  const ox = j.x + j.dx * s0;
  const oz = j.z + j.dz * s0;
  const world = (a: number, b: number) => new Vector2(ox + a * j.dx + b * j.tx, oz + a * j.dz + b * j.tz);
  const ws = j.sideHalf / sin;
  const R = j.radius;
  const a0 = -0.8 / sin;
  const outline: Vector2[] = [world(a0, -(ws + R))];
  const ARC = 8;
  for (let k = 0; k <= ARC; k++) {
    const phi = Math.PI - (k / ARC) * (Math.PI / 2);
    outline.push(world(R + R * Math.cos(phi), -(ws + R) + R * Math.sin(phi)));
  }
  // The far end is square to the side road and just overlaps where its asphalt begins.
  const across = (a: number, q: number) => new Vector2(ox + a * j.dx + q * j.dz, oz + a * j.dz - q * j.dx);
  const end = junctionCuts(j).asphalt - s0 + 0.3;
  const lane = j.tx * j.dz - j.tz * j.dx > 0 ? 1 : -1; // which way +b runs across the side road
  outline.push(across(end, -lane * j.sideHalf), across(end, lane * j.sideHalf));
  for (let k = 0; k <= ARC; k++) {
    const phi = -Math.PI / 2 - (k / ARC) * (Math.PI / 2);
    outline.push(world(R + R * Math.cos(phi), ws + R + R * Math.sin(phi)));
  }
  outline.push(world(a0, ws + R));

  // Stop line square across the lane that drives toward the main road (keeping right), set back
  // far enough to clear the main road's edge when the side road arrives at an angle.
  const back = 1.0 + (j.sideHalf * Math.abs(j.dx * j.tx + j.dz * j.tz)) / sin;
  const stop = [across(back, 0.2), across(back + 0.45, 0.2), across(back + 0.45, j.sideHalf - 0.5), across(back, j.sideHalf - 0.5)];
  // The mouth lies in the plane of the main road's surface, which may slope along its length.
  const surface = (lift: number) => (x: number, z: number) => j.h + j.slope * ((x - j.x) * j.tx + (z - j.z) * j.tz) + ROAD_LIFT + lift;
  return { asphalt: flatShape(outline, surface(MOUTH_LIFT), ROAD_WIDTH), stop: flatShape(stop, surface(MOUTH_LIFT + PAINT_LIFT), 1) };
}

/** A road mesh that is hidden, as far city detail, while the player is inside the HQ. */
function RoadMesh({ geometry, material }: { geometry: BufferGeometry; material: Material }) {
  const ref = useRef<Mesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    // The ribbons are built in world coordinates, so the bounding sphere is in world space.
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const sphere = geometry.boundingSphere;
    if (!sphere) return;
    return detailCull.registerObject(mesh, sphere.center.x, sphere.center.z, sphere.radius);
  }, [geometry]);
  return <mesh ref={ref} geometry={geometry} material={material} receiveShadow />;
}

export function Roads() {
  const { meshes, plazaMaterial } = useMemo(() => {
    const asphalt = asphaltTexture();
    const sidewalk = sidewalkTexture();
    const offset = (f: number) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    // Polygon offset decides who wins where surfaces overlap (see the top of the file).
    const majorMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, ...offset(-4) });
    const minorMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, ...offset(-3) });
    const driveMat = new MeshStandardMaterial({ map: asphalt, roughness: 0.92, ...offset(-2.5) });
    const walkMats = {
      major: new MeshStandardMaterial({ map: sidewalk, roughness: 0.95, ...offset(-1) }),
      minor: new MeshStandardMaterial({ map: sidewalk, roughness: 0.95, ...offset(-1.3) }),
      drive: new MeshStandardMaterial({ map: sidewalk, roughness: 0.95, ...offset(-1.6) }),
    };
    const mouthMat = new MeshStandardMaterial({ map: asphaltPlainTexture(), roughness: 0.92, ...offset(-5) });
    const paintMat = new MeshStandardMaterial({ color: "#dcdcd6", roughness: 0.8, ...offset(-6) });
    const paving = pavingTexture();
    paving.repeat.set((PLAZA_RADIUS * 2) / 12, (PLAZA_RADIUS * 2) / 12);
    const plazaMaterial = new MeshStandardMaterial({ map: paving, roughness: 0.9, ...offset(-2) });
    const meshes = ROADS.flatMap((road) => {
      const width = road.width ?? ROAD_WIDTH;
      const kind = road.id.startsWith("drive") ? "drive" : road.major ? "major" : "minor";
      return [
        // A side road's sidewalk laps onto the main road's by a hair, a little proud of it.
        { key: `${road.id}-walk`, geometry: ribbon(road, width / 2 + SIDEWALK, WALK_LIFT + (kind === "major" ? 0 : 0.025), 8, road.trimStart, road.trimEnd), material: walkMats[kind] },
        { key: road.id, geometry: ribbon(road, width / 2, ROAD_LIFT, width, road.cutStart, road.cutEnd), material: kind === "drive" ? driveMat : kind === "major" ? majorMat : minorMat },
      ];
    });
    for (const j of JUNCTIONS) {
      const { asphalt: a, stop } = mouth(j);
      meshes.push({ key: `${j.id}-mouth`, geometry: a, material: mouthMat }, { key: `${j.id}-stop`, geometry: stop, material: paintMat });
    }
    return { meshes, plazaMaterial };
  }, []);

  return (
    <group>
      {meshes.map((m) => (
        <RoadMesh key={m.key} geometry={m.geometry} material={m.material} />
      ))}
      <mesh position={[0, PLAZA_HEIGHT + 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]} material={plazaMaterial} receiveShadow>
        <circleGeometry args={[PLAZA_RADIUS, 96]} />
      </mesh>
    </group>
  );
}
