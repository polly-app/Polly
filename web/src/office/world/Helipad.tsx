// The helipad (helipadSite.ts): a round concrete pad with its markings painted on (a white edge line,
// the yellow touchdown circle, a white H along the landing heading), green inset lights round the
// edge, a windsock on a mast beside it, and a paved path to the sidewalk.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  type Group,
  type Material,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { HELIPAD_AT, HELIPAD_RADIUS, HELIPAD_YAW, helipadPath, helipadTop, padPoint } from "./helipadSite";
import { groundHeight } from "./island";
import { SHADOW_STATIC } from "./shadows/layers";
import { markSceneChange } from "./shadows/sceneChange";

const TEX = 2048;
/** Metres per texture pixel across the pad's top. */
const M = (HELIPAD_RADIUS * 2) / TEX;

/** The pad's top: concrete with a little mottling, and its markings (metres converted to pixels). */
function markings(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = TEX;
  const g = c.getContext("2d")!;
  const px = (m: number) => m / M;
  const mid = TEX / 2;
  g.fillStyle = "#8c8f8f";
  g.fillRect(0, 0, TEX, TEX);
  // Mottling and fine grit, seeded so it is the same every launch.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const r = 4 + rnd() * 60;
    g.fillStyle = `rgba(${rnd() < 0.5 ? "60,62,62" : "190,190,186"},${0.025 + rnd() * 0.035})`;
    g.beginPath();
    g.arc(rnd() * TEX, rnd() * TEX, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 40000; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "40,40,40" : "230,230,225"},${0.08 + rnd() * 0.1})`;
    g.fillRect(rnd() * TEX, rnd() * TEX, 2, 2);
  }
  // Expansion joints: a cross and a ring, pale grey.
  g.strokeStyle = "rgba(70,72,72,0.55)";
  g.lineWidth = px(0.02);
  g.beginPath();
  g.moveTo(0, mid);
  g.lineTo(TEX, mid);
  g.moveTo(mid, 0);
  g.lineTo(mid, TEX);
  g.stroke();
  g.beginPath();
  g.arc(mid, mid, px(6.2), 0, Math.PI * 2);
  g.stroke();

  const paint = (color: string, draw: () => void) => {
    g.save();
    g.fillStyle = color;
    g.strokeStyle = color;
    draw();
    g.restore();
  };
  // The edge line: 0.3 m, just inside the edge.
  paint("#f2f1ec", () => {
    g.lineWidth = px(0.3);
    g.beginPath();
    g.arc(mid, mid, px(HELIPAD_RADIUS - 0.45), 0, Math.PI * 2);
    g.stroke();
  });
  // The touchdown circle: yellow, 0.5 m wide, 6 m across its inner edge.
  paint("#e9b520", () => {
    g.lineWidth = px(0.5);
    g.beginPath();
    g.arc(mid, mid, px(3.25), 0, Math.PI * 2);
    g.stroke();
  });
  // The H: 3 m wide, 4 m tall, 0.75 m strokes; turned a quarter on the cap so it reads upright to a
  // pilot landing on the heading: its uprights along the fuselage, under the skids.
  paint("#f2f1ec", () => {
    g.translate(mid, mid);
    g.rotate(Math.PI / 2);
    g.translate(-mid, -mid);
    const w = px(3);
    const h = px(4);
    const s = px(0.75);
    g.fillRect(mid - w / 2, mid - h / 2, s, h);
    g.fillRect(mid + w / 2 - s, mid - h / 2, s, h);
    g.fillRect(mid - w / 2, mid - s / 2, w, s);
  });
  // Wear: tyre-less, but the skids scuff the touchdown area a little.
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r = px(rnd() * 3);
    g.strokeStyle = `rgba(55,55,55,${0.04 + rnd() * 0.05})`;
    g.lineWidth = 1 + rnd() * 3;
    g.beginPath();
    const x = mid + Math.cos(a) * r;
    const y = mid + Math.sin(a) * r;
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * px(1.2), y + (rnd() - 0.5) * px(0.2));
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The windsock: orange and white bands, narrowing to its tail; built along +x from the mast's head. */
function sockGeometry(): BufferGeometry {
  const seg = 5;
  const around = 16;
  const len = 2.4;
  const r0 = 0.32;
  const r1 = 0.14;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const orange = new Color("#ff5a1a");
  const white = new Color("#f4f2ee");
  // Two rings per band so each band has one flat colour.
  for (let b = 0; b < seg; b++) {
    const c = b % 2 === 0 ? orange : white;
    for (const e of [0, 1]) {
      const k = (b + e) / seg;
      const x = k * len;
      const r = r0 + (r1 - r0) * k;
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2;
        pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
        col.push(c.r, c.g, c.b);
      }
    }
    const base = b * 2 * (around + 1);
    for (let i = 0; i < around; i++) {
      const a = base + i;
      const d = base + around + 1 + i;
      idx.push(a, d, a + 1, a + 1, d, d + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A paved strip along the path, its two long edges following the ground. */
function pathGeometry(): BufferGeometry {
  const p = helipadPath();
  const len = Math.hypot(p.bx - p.ax, p.bz - p.az);
  const n = Math.max(2, Math.ceil(len / 0.75) + 1);
  const dx = (p.bx - p.ax) / len;
  const dz = (p.bz - p.az) / len;
  const sx = -dz * p.half;
  const sz = dx * p.half;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const cx = p.ax + (p.bx - p.ax) * t;
    const cz = p.az + (p.bz - p.az) * t;
    for (const side of [-1, 1]) {
      const x = cx + sx * side;
      const z = cz + sz * side;
      pos.push(x, groundHeight(x, z) + 0.12, z);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  // Kerb faces down to the ground along both edges.
  const top = pos.length / 3;
  for (let i = 0; i < n; i++) {
    for (const side of [0, 1]) {
      const v = (i * 2 + side) * 3;
      pos.push(pos[v], pos[v + 1] - 0.3, pos[v + 2]);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, top + a, a + 2, a + 2, top + a, top + a + 2);
      idx.push(a + 1, a + 3, top + a + 1, a + 3, top + a + 3, top + a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Where the windsock's mast stands: off the pad's right-hand rear, clear of the approach and the walk out. */
const SOCK_AT = padPoint(-9.5, -9.5);
const SOCK_MAST = 4.2;
/** The wind: from the sea, so the sock streams in toward the island (about y, the way it points). */
const WIND_YAW = HELIPAD_YAW + 0.5;

export function Helipad() {
  const sock = useRef<Group>(null);
  const built = useMemo(() => {
    const top = helipadTop();
    const ground = groundHeight(HELIPAD_AT.x, HELIPAD_AT.z);
    const map = markings();
    const concrete = new MeshStandardMaterial({ color: new Color("#9a9c9b"), roughness: 0.95 });
    const face = new MeshStandardMaterial({ map, roughness: 0.88 });
    const depth = top - ground + 0.5;
    // The slab: its top face carries the markings (the texture's +y along the landing heading).
    const slab = new Mesh(new CylinderGeometry(HELIPAD_RADIUS, HELIPAD_RADIUS + 0.06, depth, 96, 1), [concrete, face, concrete]);
    slab.position.set(HELIPAD_AT.x, top - depth / 2, HELIPAD_AT.z);
    slab.rotation.y = HELIPAD_YAW + Math.PI;
    slab.receiveShadow = true;

    // Inset edge lights: green, every 22.5 degrees.
    const lightMat = new MeshStandardMaterial({ color: new Color("#2c6a3c"), emissive: new Color("#39ff7a"), emissiveIntensity: 0.9, roughness: 0.3 });
    const rimMat = new MeshStandardMaterial({ color: new Color("#6c7072"), metalness: 0.6, roughness: 0.4 });
    const lights: Mesh[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = HELIPAD_RADIUS - 0.2;
      const x = HELIPAD_AT.x + Math.cos(a) * r;
      const z = HELIPAD_AT.z + Math.sin(a) * r;
      const rim = new Mesh(new CylinderGeometry(0.11, 0.12, 0.02, 16), rimMat);
      rim.position.set(x, top + 0.01, z);
      const lens = new Mesh(new CylinderGeometry(0.07, 0.07, 0.03, 16), lightMat);
      lens.position.set(x, top + 0.015, z);
      lights.push(rim, lens);
    }

    // The path: paving like the sidewalks.
    const paving = new MeshStandardMaterial({ color: new Color("#b9b6ae"), roughness: 0.92 });
    const path = new Mesh(pathGeometry(), paving);
    path.receiveShadow = true;

    // Windsock: mast, a swivel ring at the top, the sock.
    const steel = new MeshStandardMaterial({ color: new Color("#d9dcde"), metalness: 0.55, roughness: 0.4 });
    const [mx, mz] = SOCK_AT;
    const mg = groundHeight(mx, mz);
    const mast = new Mesh(new CylinderGeometry(0.05, 0.07, SOCK_MAST, 12), steel);
    mast.position.set(mx, mg + SOCK_MAST / 2, mz);
    mast.castShadow = true;
    const foot = new Mesh(new CylinderGeometry(0.35, 0.4, 0.25, 16), concrete);
    foot.position.set(mx, mg + 0.05, mz);
    foot.receiveShadow = true;
    const sockMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: DoubleSide });
    const cloth = new Mesh(sockGeometry(), sockMat);
    cloth.castShadow = true;
    const ring = new Mesh(new CylinderGeometry(0.33, 0.33, 0.04, 20).rotateZ(Math.PI / 2), steel);

    const statics = [slab, ...lights, path, mast, foot];
    for (const m of statics) {
      m.layers.enable(SHADOW_STATIC);
      m.updateMatrixWorld(true);
    }
    return { statics, cloth, ring, sockTop: [mx, mg + SOCK_MAST - 0.25, mz] as const, materials: [concrete, face, lightMat, rimMat, paving, steel, sockMat], map };
  }, []);

  useEffect(() => {
    markSceneChange();
    return () => {
      for (const m of [...built.statics, built.cloth, built.ring]) m.geometry.dispose();
      for (const m of built.materials as Material[]) m.dispose();
      built.map.dispose();
    };
  }, [built]);

  // The sock streams with the wind: a slow swing and a flutter, drooping a little in the lulls.
  const t = useRef(0);
  useFrame((_, dt) => {
    const g = sock.current;
    if (!g) return;
    t.current += Math.min(dt, 0.1);
    const s = t.current;
    const gust = 0.5 + 0.5 * Math.sin(s * 0.37) * Math.sin(s * 0.23 + 1);
    g.rotation.set(0, WIND_YAW - Math.PI / 2 + 0.18 * Math.sin(s * 0.5) + 0.05 * Math.sin(s * 3.1), 0);
    built.cloth.rotation.set(0.06 * Math.sin(s * 7.3), 0, -0.32 + 0.24 * gust + 0.03 * Math.sin(s * 5.7));
  });

  return (
    <group>
      {built.statics.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <group ref={sock} position={built.sockTop}>
        <primitive object={built.ring} />
        <primitive object={built.cloth} />
      </group>
    </group>
  );
}
