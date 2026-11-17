// The Halloween props of a floor (see dressing.ts for where they go): one instanced mesh of
// pumpkins and one of cobwebs. Geometries and materials are built once per theme and kept; only
// the instance buffers belong to a mount and are freed with it.
//
// Coordinates are HQ-local with y up from the floor of the level (the group lifts it there).

import { lookKey } from "./building";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  type InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { floorY } from "./dimensions";
import { selectDressing } from "./dressing";
import { paletteFor } from "./palette";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

const paint = (g: BufferGeometry, c: Color) => {
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return g;
};

type Gfx = { pumpkin: BufferGeometry; pumpkinMaterial: MeshStandardMaterial; cobweb: BufferGeometry; cobwebMaterial: MeshBasicMaterial };
const kits = new Map<string, Gfx>();

/** A quarter web drawn from the top-left corner of the canvas: radial threads and sagging rings. */
function webTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    const spokes = 7;
    for (let i = 0; i <= spokes; i++) {
      const a = (i / spokes) * (Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * size, Math.sin(a) * size);
      ctx.stroke();
    }
    ctx.lineWidth = 1.5;
    for (let r = 28; r < size; r += 30) {
      ctx.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const a = (i / spokes) * (Math.PI / 2);
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else {
          // Each ring sags a little between two spokes.
          const m = ((i - 0.5) / spokes) * (Math.PI / 2);
          ctx.quadraticCurveTo(Math.cos(m) * (r - 9), Math.sin(m) * (r - 9), x, y);
        }
      }
      ctx.stroke();
    }
  }
  return new CanvasTexture(canvas);
}

function gfxFor(theme: Theme): Gfx {
  let g = kits.get(lookKey(theme));
  if (g) return g;
  const p = paletteFor(theme);
  // A ribbed pumpkin (a squashed sphere) and its stem; 1 unit is a desk pumpkin.
  const body = paint(new SphereGeometry(0.11, 7, 5).scale(1, 0.78, 1).translate(0, 0.085, 0), p.pumpkin).toNonIndexed();
  const stem = paint(new CylinderGeometry(0.012, 0.018, 0.06, 4, 1, true).translate(0, 0.19, 0), p.pumpkinStem).toNonIndexed();
  const pumpkin = mergeGeometries([body, stem])!;
  body.dispose();
  stem.dispose();
  // A web sheet in the plane of the corner: from the corner along the ceiling into the room (+z)
  // and down the corner (-y). One triangle, UV origin at the corner.
  const cobweb = new BufferGeometry();
  cobweb.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 0, 0, 0.85, 0, -0.85, 0], 3));
  cobweb.setAttribute("uv", new Float32BufferAttribute([0, 1, 1, 1, 0, 0], 2));
  cobweb.computeVertexNormals();
  g = {
    pumpkin,
    pumpkinMaterial: new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: p.pumpkin, emissiveIntensity: 0.35 }),
    cobweb,
    cobwebMaterial: new MeshBasicMaterial({ map: webTexture(), color: p.cobweb, transparent: true, side: DoubleSide, depthWrite: false }),
  };
  kits.set(lookKey(theme), g);
  return g;
}

export function DressingLayer({ layout, theme }: { layout: FloorLayout; theme: Theme }) {
  const props = useMemo(() => selectDressing(layout, theme), [layout, theme]);
  const pumpkins = useMemo(() => props.filter((p) => p.kind === "pumpkin"), [props]);
  const webs = useMemo(() => props.filter((p) => p.kind === "cobweb"), [props]);
  const pumpkinMesh = useRef<InstancedMesh>(null);
  const webMesh = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new Object3D();
    const fill = (mesh: InstancedMesh | null, list: typeof props) => {
      if (!mesh) return;
      list.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    fill(pumpkinMesh.current, pumpkins);
    fill(webMesh.current, webs);
    const a = pumpkinMesh.current;
    const b = webMesh.current;
    return () => {
      a?.dispose();
      b?.dispose();
    };
  }, [pumpkins, webs]);

  if (props.length === 0) return null;
  const gfx = gfxFor(theme);
  return (
    <group position={[0, floorY(layout.level, 0), 0]}>
      {pumpkins.length > 0 && <instancedMesh key={`p${pumpkins.length}`} ref={pumpkinMesh} args={[gfx.pumpkin, gfx.pumpkinMaterial, pumpkins.length]} castShadow frustumCulled={false} />}
      {webs.length > 0 && <instancedMesh key={`w${webs.length}`} ref={webMesh} args={[gfx.cobweb, gfx.cobwebMaterial, webs.length]} frustumCulled={false} renderOrder={3} />}
    </group>
  );
}
