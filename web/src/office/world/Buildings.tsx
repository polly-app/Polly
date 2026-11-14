// Glass towers around (and in) the office plaza. Each tower is a few extruded footprints (box,
// setback, stepped, chamfered, round, or the HQ) on a paved forecourt, with aluminium fins and
// corner columns, a louvred crown screening the rooftop plant, and terraces at each setback.
//
// The curtain wall lives in the glass shader: mullions, floor-edge spandrels, mechanical floors,
// a tall lobby, offices with real depth behind the glass (interior mapping), and reflections.
// Each tower gets its own reflection probe: a cube map of the island rendered from inside the
// tower (with that tower hidden), so the glass mirrors the sky, clouds, sea, island and the other
// towers. Probes render once at startup, one tower per frame, and again after the trees load.

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  BufferGeometry,
  Color,
  CubeCamera,
  Float32BufferAttribute,
  type Group,
  HalfFloatType,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  ShapeUtils,
  Vector2,
  Vector3,
  WebGLCubeRenderTarget,
} from "three";
import { atmosphereGLSL, atmosphereUniforms } from "./atmosphere";
import { LOTS, type Lot } from "./city";
import { mulberry32 } from "./noise";
import { pavingTexture } from "./textures";

type Pt = readonly [number, number];
type Values = Record<string, readonly number[]>;

// ---------------------------------------------------------------------------
// Footprints

const rect = (w: number, d: number, ox = 0, oz = 0): Pt[] => [
  [ox - w / 2, oz - d / 2],
  [ox + w / 2, oz - d / 2],
  [ox + w / 2, oz + d / 2],
  [ox - w / 2, oz + d / 2],
];

const chamfer = (w: number, d: number, c: number, ox = 0, oz = 0): Pt[] => {
  const x = w / 2;
  const z = d / 2;
  const pts: Pt[] = [
    [-x + c, -z], [x - c, -z], [x, -z + c], [x, z - c],
    [x - c, z], [-x + c, z], [-x, z - c], [-x, -z + c],
  ];
  return pts.map((p) => [p[0] + ox, p[1] + oz] as const);
};

const circle = (r: number, n: number): Pt[] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r] as const);

function centroid(poly: Pt[]): Pt {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0];
    z += p[1];
  }
  return [x / poly.length, z / poly.length];
}

/** Outward unit normal of edge i (from vertex i to i+1) of a convex polygon. */
function edgeNormal(poly: Pt[], i: number): Pt {
  const a = poly[i];
  const b = poly[(i + 1) % poly.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let nx = (b[1] - a[1]) / len;
  let nz = -(b[0] - a[0]) / len;
  const c = centroid(poly);
  if (nx * ((a[0] + b[0]) / 2 - c[0]) + nz * ((a[1] + b[1]) / 2 - c[1]) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return [nx, nz];
}

/** Grows a convex polygon outward by m (every edge moves out by exactly m). */
function offset(poly: Pt[], m: number): Pt[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const n1 = edgeNormal(poly, (i - 1 + n) % n);
    const n2 = edgeNormal(poly, i);
    const k = m / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k] as const;
  });
}

// ---------------------------------------------------------------------------
// Mesh building

class Mesher {
  private pos: number[] = [];
  private nrm: number[] = [];
  private idx: number[] = [];
  private extra: Record<string, number[]> = {};
  private count = 0;
  private a = new Vector3();
  private b = new Vector3();
  private c = new Vector3();

  constructor(private sizes: Record<string, number>) {
    for (const k of Object.keys(sizes)) this.extra[k] = [];
  }

  vert(p: Vector3, n: Vector3, values: Values): number {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    for (const k of Object.keys(this.sizes)) this.extra[k].push(...values[k]);
    return this.count++;
  }

  /** Adds a triangle, flipping its winding if needed so it faces along `facing`. */
  tri(i: number, j: number, k: number, facing: Vector3) {
    const P = this.pos;
    this.a.set(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]);
    this.b.set(P[k * 3] - P[i * 3], P[k * 3 + 1] - P[i * 3 + 1], P[k * 3 + 2] - P[i * 3 + 2]);
    if (this.c.crossVectors(this.a, this.b).dot(facing) >= 0) this.idx.push(i, j, k);
    else this.idx.push(i, k, j);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nrm, 3));
    for (const [k, size] of Object.entries(this.sizes)) g.setAttribute(k, new Float32BufferAttribute(this.extra[k], size));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** A tower's local frame: y up from its base, rotated and placed on its lot. */
class Frame {
  private cos: number;
  private sin: number;
  constructor(private lot: Lot) {
    this.cos = Math.cos(lot.ry);
    this.sin = Math.sin(lot.ry);
  }
  point(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(this.lot.x + this.cos * x + this.sin * z, this.lot.baseY + y, this.lot.z - this.sin * x + this.cos * z);
  }
  dir(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(this.cos * x + this.sin * z, y, -this.sin * x + this.cos * z).normalize();
  }
}

/**
 * Vertical walls of an extruded footprint. `values(u, y)` gives the extra attributes per vertex.
 * u runs along the wall in whole panels (every wall starts and ends on a mullion) and always
 * increases along cross(up, normal), which the shader relies on to orient the rooms behind.
 */
function walls(m: Mesher, f: Frame, poly: Pt[], y0: number, y1: number, smooth: boolean, panelW: number, values: (u: number, y: number) => Values) {
  const n = poly.length;
  const lens = poly.map((p, i) => Math.hypot(poly[(i + 1) % n][0] - p[0], poly[(i + 1) % n][1] - p[1]));
  const perimeter = lens.reduce((s, l) => s + l, 0);
  const roundScale = Math.max(1, Math.round(perimeter / panelW)) / perimeter;
  // Winding: does a->b run along cross(up, normal) = (nz, -nx)?
  const n0 = edgeNormal(poly, 0);
  const forward = (poly[1][0] - poly[0][0]) * n0[1] - (poly[1][1] - poly[0][1]) * n0[0] >= 0;
  let run = 0;
  const facing = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const len = lens[i];
    const en = edgeNormal(poly, i);
    f.dir(en[0], 0, en[1], facing);
    let ua: number;
    let ub: number;
    if (smooth) {
      ua = (forward ? run : perimeter - run) * roundScale;
      ub = (forward ? run + len : perimeter - run - len) * roundScale;
    } else {
      const panels = Math.max(1, Math.round(len / panelW));
      ua = forward ? 0 : panels;
      ub = forward ? panels : 0;
    }
    run += len;
    const na = smooth ? f.dir(a[0], 0, a[1]) : facing;
    const nb = smooth ? f.dir(b[0], 0, b[1]) : facing;
    const v00 = m.vert(f.point(a[0], y0, a[1]), na, values(ua, y0));
    const v10 = m.vert(f.point(b[0], y0, b[1]), nb, values(ub, y0));
    const v11 = m.vert(f.point(b[0], y1, b[1]), nb, values(ub, y1));
    const v01 = m.vert(f.point(a[0], y1, a[1]), na, values(ua, y1));
    m.tri(v00, v10, v11, facing);
    m.tri(v00, v11, v01, facing);
  }
}

const UP = new Vector3(0, 1, 0);

function cap(m: Mesher, f: Frame, poly: Pt[], y: number, values: (p: Vector3) => Values) {
  const tris = ShapeUtils.triangulateShape(poly.map((p) => new Vector2(p[0], p[1])), []);
  const ids = poly.map((p) => {
    const w = f.point(p[0], y, p[1]);
    return m.vert(w, UP, values(w));
  });
  for (const [a, b, c] of tris) m.tri(ids[a], ids[b], ids[c], UP);
}

/** Solid extrusion: walls in one colour, a roof cap in another. */
function block(m: Mesher, f: Frame, poly: Pt[], y0: number, y1: number, wall: Color, roof: Color, smooth = false) {
  const w = { color: wall.toArray() };
  const r = { color: roof.toArray() };
  walls(m, f, poly, y0, y1, smooth, 1e6, () => w);
  cap(m, f, poly, y1, () => r);
}

/** A slim box standing on the wall at c, `hw` either side along e, `depth` out along n. */
function fin(m: Mesher, f: Frame, c: Pt, e: Pt, n: Pt, hw: number, depth: number, y0: number, y1: number, color: Color) {
  const at = (s: number, t: number): Pt => [c[0] + e[0] * s + n[0] * t, c[1] + e[1] * s + n[1] * t];
  block(m, f, [at(-hw, -0.05), at(hw, -0.05), at(hw, depth), at(-hw, depth)], y0, y1, color, color);
}

// ---------------------------------------------------------------------------
// Towers

const TINTS = ["#4a7aa6", "#3f8580", "#5f7486", "#7d6f5f", "#93a3b0", "#2f5480", "#5c8a9e"].map((c) => new Color(c));
const HQ_TINT = new Color("#6f97bd");
const PLINTH = new Color("#b8b2a6");
const ROOF = new Color("#7d7f80");
const ALUMINIUM = new Color("#a3a9b0");
const PLANT = new Color("#b3b5b2");
const SPIRE = new Color("#c9ced4");

type Tier = { poly: Pt[]; y0: number; y1: number; smooth: boolean };

function tiersFor(lot: Lot, r: () => number): Tier[] {
  const { w, d, height: H } = lot;
  switch (lot.style) {
    case "setback": {
      // Two stacked volumes, the upper one shifted toward one side.
      const split = H * (0.45 + r() * 0.2);
      const side = r() < 0.5 ? -1 : 1;
      return [
        { poly: rect(w, d), y0: 0, y1: split, smooth: false },
        { poly: rect(w * 0.78, d * 0.74, side * w * 0.11, d * 0.09), y0: split, y1: H, smooth: false },
      ];
    }
    case "tiers": {
      const a = H * 0.5;
      const b = H * 0.8;
      return [
        { poly: rect(w, d), y0: 0, y1: a, smooth: false },
        { poly: rect(w * 0.78, d * 0.78), y0: a, y1: b, smooth: false },
        { poly: rect(w * 0.56, d * 0.56), y0: b, y1: H, smooth: false },
      ];
    }
    case "chamfer":
      return [{ poly: chamfer(w, d, Math.min(w, d) * 0.22), y0: 0, y1: H, smooth: false }];
    case "round":
      return [
        { poly: circle(w / 2, 48), y0: 0, y1: H * 0.84, smooth: true },
        { poly: circle(w * 0.36, 40), y0: H * 0.84, y1: H, smooth: true },
      ];
    case "hq":
      return [
        { poly: chamfer(w, d, 7), y0: 0, y1: H * 0.58, smooth: false },
        { poly: chamfer(w * 0.8, d * 0.8, 5.5), y0: H * 0.58, y1: H * 0.84, smooth: false },
        { poly: chamfer(w * 0.6, d * 0.6, 4), y0: H * 0.84, y1: H, smooth: false },
      ];
  }
}

type Parts = { glass: Mesher; solid: Mesher };

function buildTower(lot: Lot, parts: Parts, paving: Mesher) {
  const { glass, solid } = parts;
  const r = mulberry32(lot.seed);
  const f = new Frame(lot);
  const hq = lot.style === "hq";
  const tint = (hq ? HQ_TINT : TINTS[Math.floor(r() * TINTS.length)]).toArray();
  const panelW = hq ? 1.8 : 1.5 + r() * 1.2;
  const floorH = 3.7 + r() * 0.5;
  const spandrel = r() < 0.3 ? 0.12 : 0.2 + r() * 0.15;
  const seed = lot.seed % 997;
  const reflectivity = hq ? 0.9 : r();
  const mechEvery = hq ? 16 : r() < 0.6 ? 12 + Math.floor(r() * 8) : 0;
  const finEvery = hq ? 2 : r() < 0.7 ? 2 + Math.floor(r() * 2) : 0;
  const finDepth = 0.35 + r() * 0.35;
  const grid = [panelW, floorH, spandrel, seed];
  const facade = (mode: number) => (u: number, y: number) => ({
    aFacade: [u, y],
    aTint: tint,
    aGrid: grid,
    aFinish: [reflectivity, mode, mechEvery],
  });
  const tiers = tiersFor(lot, r);

  // Forecourt: a paved podium that reaches below the lowest ground under the tower.
  const court = offset(tiers[0].poly, 3);
  walls(solid, f, court, lot.groundMin - lot.baseY - 2, 0, tiers[0].smooth, 1e6, () => ({ color: PLINTH.toArray() }));
  cap(paving, f, court, 0, (p) => ({ uv: [p.x / 12, p.z / 12] }));

  tiers.forEach((t, i) => {
    walls(glass, f, t.poly, t.y0, t.y1, t.smooth, panelW, facade(0));

    // Aluminium fins on the panel lines and columns on the corners: real depth on the facade.
    const n = t.poly.length;
    if (t.smooth) {
      if (finEvery)
        t.poly.forEach((p, k) => {
          if (k % finEvery) return;
          const len = Math.hypot(p[0], p[1]);
          const nr: Pt = [p[0] / len, p[1] / len];
          fin(solid, f, p, [-nr[1], nr[0]], nr, 0.12, finDepth, t.y0, t.y1, ALUMINIUM);
        });
    } else {
      for (let k = 0; k < n; k++) {
        const a = t.poly[k];
        const b = t.poly[(k + 1) % n];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const e: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        const nn = edgeNormal(t.poly, k);
        fin(solid, f, a, e, nn, 0.4, 0.3, t.y0, t.y1, ALUMINIUM);
        if (!finEvery) continue;
        const panels = Math.max(1, Math.round(len / panelW));
        for (let j = finEvery; j < panels; j += finEvery) {
          const s = (j / panels) * len;
          fin(solid, f, [a[0] + e[0] * s, a[1] + e[1] * s], e, nn, 0.1, finDepth, t.y0, t.y1, ALUMINIUM);
        }
      }
    }

    const top = i === tiers.length - 1;
    if (!top) {
      // Terrace at the setback: glass balustrade line in aluminium, roof deck.
      block(solid, f, offset(t.poly, 0.12), t.y1, t.y1 + 1.1, ALUMINIUM, ROOF, t.smooth);
      return;
    }

    // Crown: a louvred screen hiding the rooftop plant, with a slim coping.
    const crownH = hq ? 10 : 5 + r() * 4;
    walls(glass, f, t.poly, t.y1, t.y1 + crownH, t.smooth, panelW, facade(1));
    cap(solid, f, t.poly, t.y1 + crownH - 0.6, () => ({ color: ROOF.toArray() }));
    block(solid, f, offset(t.poly, 0.15), t.y1 + crownH, t.y1 + crownH + 0.35, ALUMINIUM, ALUMINIUM, t.smooth);
    const roofY = t.y1 + crownH - 0.6;

    // Rooftop plant, mostly hidden behind the screen.
    const xs = t.poly.map((p) => p[0]);
    const zs = t.poly.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const bw = Math.max(...xs) - Math.min(...xs);
    const bd = Math.max(...zs) - Math.min(...zs);
    const units = 2 + Math.floor(r() * 3);
    for (let k = 0; k < units; k++) {
      const pw = bw * (0.12 + r() * 0.16);
      const pd = bd * (0.12 + r() * 0.16);
      const ox = cx + (r() - 0.5) * bw * 0.4;
      const oz = cz + (r() - 0.5) * bd * 0.4;
      block(solid, f, rect(pw, pd, ox, oz), roofY, roofY + 2 + r() * 3.5, PLANT, PLANT);
    }

    // Spire on the tallest: three tapering stages.
    if (hq || (lot.height > 115 && lot.style !== "setback")) {
      let y = t.y1 + crownH;
      const stages = hq ? [[1.6, 14], [1.0, 16], [0.45, 18]] : [[1.0, 8], [0.6, 10], [0.3, 10]];
      for (const [rad, h] of stages) {
        block(solid, f, circle(rad, 12), y, y + h, SPIRE, SPIRE, true);
        y += h;
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Glass shader

const ENV_RADIUS = 280;
const PROBE_SIZE = 256;

type EnvUniforms = {
  uEnv: { value: WebGLCubeRenderTarget["texture"] };
  uEnvPos: { value: Vector3 };
  uEnvReady: { value: number };
};

const glassVertex = /* glsl */ `
attribute vec2 aFacade;
attribute vec3 aTint;
attribute vec4 aGrid;
attribute vec3 aFinish;
varying vec2 vFacade;
varying vec3 vTint;
varying vec4 vGrid;
varying vec3 vFinish;
varying vec3 vWPos;
varying vec3 vWNormal;
`;

const glassFragmentHead = /* glsl */ `
varying vec2 vFacade;
varying vec3 vTint;
varying vec4 vGrid;
varying vec3 vFinish;
varying vec3 vWPos;
varying vec3 vWNormal;
uniform samplerCube uEnv;
uniform vec3 uEnvPos;
uniform float uEnvReady;
${atmosphereGLSL}
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
const float LOBBY = 7.0;
const float ENV_RADIUS = ${ENV_RADIUS.toFixed(1)};

// Reflection lookup with parallax: the probe sits inside the tower, so trace the reflected ray
// out to a sphere around the probe and look up the direction from the probe to where it lands.
vec3 sampleEnv(vec3 P, vec3 R) {
  if (uEnvReady < 0.5) {
    vec3 sky = skyGradient(normalize(vec3(R.x, max(R.y, 0.0), R.z)));
    vec3 ground = mix(uHorizon * 0.75, vec3(0.12, 0.15, 0.15), smoothstep(0.0, 0.3, -R.y));
    return mix(sky, ground, smoothstep(-0.002, 0.012, -R.y));
  }
  vec3 o = P - uEnvPos;
  float b = dot(o, R);
  float c = dot(o, o) - ENV_RADIUS * ENV_RADIUS;
  float t = -b + sqrt(max(b * b - c, 0.0));
  return min(texture(uEnv, normalize(o + R * t)).rgb, vec3(60.0));
}

// Offices behind the glass, by interior mapping: trace the view ray into a box room behind each
// pair of panels and shade whichever surface it hits.
vec3 room(vec2 lc, vec2 size, float depth, vec3 d, float h, float h2, bool lobby) {
  vec3 p = vec3(lc * size, 0.0);
  vec3 t3 = vec3(
    d.x > 0.0 ? (size.x - p.x) / d.x : -p.x / min(d.x, -1e-4),
    d.y > 0.0 ? (size.y - p.y) / d.y : -p.y / min(d.y, -1e-4),
    depth / max(d.z, 1e-4)
  );
  float t = min(min(t3.x, t3.y), t3.z);
  vec3 hit = p + d * t;
  bool lit = h > 0.72 || lobby;
  vec3 col;
  if (t == t3.z) {
    // Back wall: partitions, the odd bright window to the far side.
    col = vec3(0.06, 0.06, 0.058) * (0.7 + 0.6 * h2);
  } else if (t == t3.y) {
    if (d.y > 0.0) {
      // Ceiling with a row of light panels.
      float panel = step(0.35, fract(hit.z / 2.4)) * step(fract(hit.z / 2.4), 0.65);
      col = vec3(0.075) + (lit ? vec3(0.9, 0.82, 0.62) * panel : vec3(0.0));
    } else {
      // Carpet, with desks as dark blocks.
      float desk = step(0.5, fract(hit.z / 3.0)) * step(0.25, fract(hit.x / size.x + 0.1));
      col = mix(vec3(0.035, 0.035, 0.04), vec3(0.015), desk);
    }
  } else {
    col = vec3(0.07, 0.068, 0.064);
  }
  col *= lit ? 1.9 : 1.0;
  col *= exp(-t * 0.06); // further in is darker
  return col;
}
`;

function glassMaterial(env: EnvUniforms): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.05, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphereUniforms(), env);
    shader.vertexShader =
      glassVertex +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
  vFacade = aFacade;
  vTint = aTint;
  vGrid = aGrid;
  vFinish = aFinish;
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vWNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${glassFragmentHead}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
  // Curtain-wall grid. u counts panels along the wall, v is metres above the base.
  float panelW = vGrid.x;
  float floorH = vGrid.y;
  float seed = vGrid.w;
  bool screen = vFinish.y > 0.5;
  bool lobby = vFacade.y < LOBBY && !screen;
  float rowH = lobby ? LOBBY : floorH;
  float fy = lobby ? vFacade.y : vFacade.y - LOBBY;
  vec2 cell = vec2(floor(vFacade.x), lobby ? -1.0 : floor(fy / rowH));
  vec2 lc = vec2(fract(vFacade.x), lobby ? fy / rowH : fract(fy / rowH));
  vec2 aa = max(fwidth(vec2(vFacade.x * panelW, vFacade.y)), vec2(1e-4));
  vec2 dm = vec2(min(lc.x, 1.0 - lc.x) * panelW, min(lc.y, 1.0 - lc.y) * rowH);
  float mull = max(1.0 - smoothstep(0.045 - aa.x, 0.045 + aa.x, dm.x),
                   1.0 - smoothstep(0.055 - aa.y, 0.055 + aa.y, dm.y));
  // Opaque spandrel band hiding each floor slab.
  float sp = lobby ? 0.0 : 1.0 - smoothstep(vGrid.z * rowH - aa.y, vGrid.z * rowH + aa.y, lc.y * rowH);
  // Where a panel shrinks under a few pixels, fade the pattern to its average instead of shimmering.
  float fadeX = smoothstep(0.1, 0.4, aa.x / panelW);
  float fadeY = smoothstep(0.1, 0.4, aa.y / rowH);
  float fade = max(fadeX, fadeY);
  mull = mix(mull, 0.09 / panelW + 0.11 / rowH, fade);
  sp = mix(sp, lobby ? 0.0 : vGrid.z, fadeY);

  // Louvres: the rooftop screen and every few floors a plant-room band.
  float mechK = vFinish.z;
  float louvre = screen ? 1.0 : (!lobby && mechK > 0.5 && mod(cell.y + floor(seed), mechK) > mechK - 1.5) ? 1.0 : 0.0;
  float slat = smoothstep(0.35, 0.65, fract(vFacade.y / 0.32));
  slat = mix(slat, 0.5, smoothstep(0.08, 0.25, aa.y / 0.32));
  float glassAmt = (1.0 - mull) * (1.0 - sp) * (1.0 - louvre);
  vec2 cellId = cell + seed + floor(vWNormal.xz * 4.0 + 0.5) * vec2(17.0, 31.0);
  float h1 = gHash(cellId);

  vec3 glassBody = vTint * 0.05;
  vec3 spandrelCol = vTint * 0.22 + 0.012;
  vec3 mullionCol = vec3(0.36, 0.38, 0.41);
  vec3 louvreCol = mix(vec3(0.05, 0.055, 0.06), vec3(0.16, 0.17, 0.18), slat);
  diffuseColor.rgb = mix(mix(glassBody, spandrelCol, sp), louvreCol, louvre * (1.0 - mull));
  diffuseColor.rgb = mix(diffuseColor.rgb, mullionCol, mull);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
  roughnessFactor = mix(mix(mix(0.04, 0.35, sp), 0.55, louvre), 0.4, mull);`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `{
    vec3 V = normalize(cameraPosition - vWPos);
    vec3 N0 = normalize(vWNormal);
    // Panes are never perfectly coplanar: each tilts a hair, so reflections break up per panel.
    vec3 jitter = vec3(gHash(cellId + 3.1) - 0.5, (gHash(cellId + 7.7) - 0.5) * 0.5, gHash(cellId + 5.3) - 0.5);
    vec3 N = normalize(N0 + jitter * 0.018 * (1.0 - fade));
    vec3 R = reflect(-V, N);
    vec3 env = sampleEnv(vWPos, R);
    vec3 tintN = vTint / max(max(vTint.r, vTint.g), vTint.b);
    // Coated curtain-wall glass: reflections pick up a little of the coating colour.
    env *= mix(vec3(1.0), tintN, 0.22);

    float F0 = mix(0.28, 0.5, vFinish.x);
    float F = F0 + (1.0 - F0) * pow(1.0 - max(dot(N, V), 0.0), 5.0);

    // Rooms two panels wide, one floor tall, 7 m deep (the lobby is double height and deeper).
    vec3 T = normalize(vec3(N0.z, 0.0, -N0.x));
    vec3 d = -V;
    vec3 rd = normalize(vec3(dot(d, T), d.y, -dot(d, N0)));
    vec2 roomLc = vec2(fract(vFacade.x * 0.5), lc.y);
    vec2 roomSize = vec2(panelW * 2.0, rowH);
    vec3 inside = room(roomLc, roomSize, lobby ? 12.0 : 7.0, rd, h1, gHash(cellId + 9.2), lobby);
    // Some offices have their blinds down.
    float blindLine = 1.0 - (gHash(cellId + 2.4) * 0.8 + 0.2);
    if (!lobby && h1 > 0.45 && h1 < 0.72 && lc.y > blindLine) inside = vec3(0.13, 0.13, 0.12);
    inside = mix(inside, vec3(0.045), fade);
    inside *= mix(vec3(1.0), tintN, 0.6);

    outgoingLight = outgoingLight * (1.0 - F * glassAmt)
                  + (env * F + inside * (1.0 - F)) * glassAmt
                  + env * 0.06 * (sp + louvre * 0.5) * (1.0 - mull);
  }
  #include <opaque_fragment>`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// Reflection probes

/** Re-renders each tower's probe, one per frame, in sweeps at these frame numbers. */
const SWEEPS = [15, 120, 420];

function useProbes(towers: { probe: WebGLCubeRenderTarget; env: EnvUniforms; at: Vector3 }[], groups: React.RefObject<(Group | null)[]>) {
  const cubeCamera = useMemo(() => new CubeCamera(1, 30000, towers[0].probe), [towers]);
  const frame = useRef(0);
  const { gl, scene } = useThree();
  useFrame(() => {
    const f = frame.current++;
    const sweep = SWEEPS.find((s) => f >= s && f < s + towers.length);
    if (sweep === undefined) return;
    const i = f - sweep;
    const tower = towers[i];
    const group = groups.current[i];
    if (!group) return;
    group.visible = false;
    const autoShadow = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    cubeCamera.renderTarget = tower.probe;
    cubeCamera.position.copy(tower.at);
    cubeCamera.updateMatrixWorld();
    cubeCamera.update(gl, scene);
    gl.shadowMap.autoUpdate = autoShadow;
    group.visible = true;
    tower.env.uEnvReady.value = 1;
  });
}

export function Buildings() {
  const { towers, paving, pavingMaterial, solidMaterial } = useMemo(() => {
    const pavingMesh = new Mesher({ uv: 2 });
    const towers = LOTS.map((lot) => {
      const parts = { glass: new Mesher({ aFacade: 2, aTint: 3, aGrid: 4, aFinish: 3 }), solid: new Mesher({ color: 3 }) };
      buildTower(lot, parts, pavingMesh);
      const probe = new WebGLCubeRenderTarget(PROBE_SIZE, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
      const at = new Vector3(lot.x, lot.baseY + lot.height * 0.45, lot.z);
      const env: EnvUniforms = { uEnv: { value: probe.texture }, uEnvPos: { value: at }, uEnvReady: { value: 0 } };
      return { key: lot.seed, glass: parts.glass.geometry(), solid: parts.solid.geometry(), material: glassMaterial(env), probe, env, at };
    });
    const map = pavingTexture();
    return {
      towers,
      paving: pavingMesh.geometry(),
      pavingMaterial: new MeshStandardMaterial({ map, roughness: 0.9 }),
      solidMaterial: new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }),
    };
  }, []);
  const groups = useRef<(Group | null)[]>([]);
  useProbes(towers, groups);

  return (
    <group>
      {towers.map((t, i) => (
        <group key={t.key} ref={(g) => void (groups.current[i] = g)}>
          <mesh geometry={t.glass} material={t.material} castShadow receiveShadow />
          <mesh geometry={t.solid} material={solidMaterial} castShadow receiveShadow />
        </group>
      ))}
      <mesh geometry={paving} material={pavingMaterial} receiveShadow />
    </group>
  );
}
