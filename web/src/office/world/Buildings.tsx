// Glass towers around (and in) the office plaza, built per lot from city.ts.
//
// Street level: the ground under each lot is graded flat, and the tower stands on a paved
// forecourt with an entrance plaza on its road side. The driveway arrives at the plaza's front
// edge and continues as a granite drop-off apron to the main entrance: a glass vestibule under a
// canopy. Around it are bollards, planters, street trees, lamps, benches and the building sign;
// a side door and a loading dock serve the other faces. The lobby has a granite base course,
// stone piers and a head band.
//
// Shaft: curtain-wall glass (glass.ts) with aluminium fins and corner columns, terraces with
// parapets and roof gardens at each setback.
//
// Roof: a louvred screen around an open roof well holding the plant, laid out per tower type:
// lift overrun, air handlers, chillers, cooling towers, ducts, masts and dishes, the
// window-cleaning crane, a helipad on the chamfered towers, the spire on the HQ.
//
// Each tower has its own reflection probe: a cube map of the island rendered from inside the
// tower (with that tower hidden), so the glass mirrors the sky, clouds, sea, island and the other
// towers. Probes render at startup, one tower per frame, and again after the trees load.

import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useMemo, useRef } from "react";
import {
  type BufferGeometry,
  Color,
  CubeCamera,
  type Group,
  HalfFloatType,
  LinearMipmapLinearFilter,
  type Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  Vector4,
  WebGLCubeRenderTarget,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { courtLayout, DRIVEWAY_WIDTH, HQ_PLAZA, LOTS, type Lot } from "./city";
import { addCollider } from "./colliders";
import { detailCull } from "./detailCull";
import { type EnvUniforms, type GlassOpening, glassMaterial } from "./glass";
import { towerGrid } from "./towerGrid";
import { HQ_DOORWAY, HQ_PORCH_OPENINGS, hqPorch, hqPorchRoof, VESTIBULE, vestibule, vestibuleRoof } from "./hqEntrance";
import { HQ_GRID } from "./hqGrid";
import { lobbyGlass, towerLobbyGlass } from "../interior/approach";
import { TOWER_DOOR_HALF, towerEntrance } from "../interior/building";
import { CUT_OFF, CUT_PLANE } from "../interior/cutPlane";
import { checkHqTiers } from "../interior/specialFloors";
import { mulberry32 } from "./noise";
import { SHADOW_STATIC } from "./shadows/layers";
import { SKY_PROBE_MASK } from "./Sky";
import { pavingTexture } from "./textures";
import { addFinish, towerSolidMaterial } from "./towerSurface";
import { block, bounds, cap, chamfer, circle, edgeNormal, fin, Frame, Kit, Mesher, offset, parapet, type Pt, rect, type Values, walls } from "./towerKit";
import { buildPlaza, type PlazaMeshes } from "./plaza/buildPlaza";
import { Planting } from "./plaza/Planting";
import { Plaza } from "./plaza/Plaza";
import { PlazaModels } from "./plaza/PlazaModels";
import {
  airHandler,
  bench,
  bollard,
  canopy,
  chiller,
  cleaningCrane,
  COL,
  coolingTower,
  dish,
  drumCore,
  duct,
  hedgePlanter,
  helipad,
  lamp,
  liftCore,
  loadingDock,
  mast,
  rod,
  sideDoor,
  signPylon,
  solarRow,
  spire,
  treePlanter,
  vent,
} from "./towerParts";

const TAU = Math.PI * 2;
const LOBBY = 7; // height of the lobby glazing (matches the shader)

const TINTS = ["#4a7aa6", "#3f8580", "#5f7486", "#7d6f5f", "#93a3b0", "#2f5480", "#5c8a9e"].map((c) => new Color(c));
const HQ_TINT = new Color("#6f97bd");

type Tier = { poly: Pt[]; y0: number; y1: number; smooth: boolean };
type Box = ReturnType<typeof bounds>;
type Build = { lot: Lot; f: Frame; k: Kit; glass: Mesher; solid: Mesher; paving: Mesher; r: () => number; facade: (mode: number) => (u: number, y: number) => Values; panelW: number };

const colorOf = (c: Color): Values => ({ color: c.toArray() });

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

// ---------------------------------------------------------------------------
// Street level

/** Forecourt, entrance plaza, drop-off apron, main entrance and everything standing around. */
function buildSite({ lot, f, k, glass, solid, paving, r, facade }: Build): PlazaMeshes | null {
  const { z1, apron0, pw, trees } = courtLayout(lot);
  const hq = lot.style === "hq";
  const round = lot.style === "round";
  const half = lot.d / 2;
  const hw = lot.w / 2;

  // Paving: a forecourt around the tower and the entrance plaza in front, one level surface.
  const court = round ? circle(hw + 4.5, 48) : chamfer(lot.w + (hq ? 9 : 8), lot.d + (hq ? 9 : 8), hq ? 9 : 3);
  const plaza = rect(lot.plazaW, lot.front + 1, 0, half - 1 + (lot.front + 1) / 2);
  const pave = (tone: number) => (p: Vector3): Values => ({ uv: [p.x / 6, p.z / 6], color: [tone, tone, tone] });
  const kerb = colorOf(COL.granite);
  walls(solid, f, court, -2.5, 0, round, 1e6, () => kerb);
  walls(solid, f, plaza, -2.5, 0, false, 1e6, () => kerb);
  cap(paving, f, court, 0, pave(1));
  cap(paving, f, plaza, 0, pave(1));
  // Darker granite where cars pull in, and a lighter threshold under the canopy.
  if (lot.drive) cap(paving, f, rect(DRIVEWAY_WIDTH + 4.4, z1 - apron0, 0, (z1 + apron0) / 2), 0.03, pave(0.48));
  cap(paving, f, rect(9, 4.2, 0, half + 2.5), 0.02, pave(0.8));

  // Main entrance: a glass vestibule with the doors, under a canopy on two columns. The HQ's is an
  // open porch flush with the facade, with a 4 m doorway at both ends, so the player can walk in.
  if (hq) {
    walls(glass, f, hqPorch(half), 0, 3.4, false, 1.6, facade(0), false, HQ_PORCH_OPENINGS);
    block(solid, f, hqPorchRoof(half), 3.4, 3.64, COL.dark);
  } else {
    walls(glass, f, vestibule(half), 0, VESTIBULE.height, false, 1.6, facade(0));
    block(solid, f, vestibuleRoof(half), VESTIBULE.height, VESTIBULE.height + 0.24, COL.dark);
    k.box(0, VESTIBULE.transom, half + VESTIBULE.front + 0.02, VESTIBULE.halfWidth * 2, 0.14, 0.08, COL.dark);
  }
  k.at(0, 0, half, 0, () => canopy(k, 12, 4.6));

  if (lot.drive) {
    // Bollards guard the apron's edge either side of the way in: the doorway's width is kept clear
    // in line with the doors, a pair at its edges and a pair in line with the vestibule's corners.
    const door = hq ? HQ_DOORWAY.width / 2 : TOWER_DOOR_HALF;
    const corner = hq ? door + 1.7 : VESTIBULE.halfWidth + 0.5;
    for (const x of [-corner, -(door + 0.7), door + 0.7, corner]) k.at(x, 0, apron0 - 0.4, 0, () => bollard(k));
    k.at(-6.0, 0, z1 - 0.9, 0, () => signPylon(k));
  }

  // The other faces: a side door, a loading dock at the back.
  k.at(hw - (round ? 0.15 : 0), 0, 0, Math.PI / 2, () => sideDoor(k));
  if (hq) k.at(-hw, 0, 0, -Math.PI / 2, () => sideDoor(k));
  k.at(round ? 0 : -lot.w / 5, 0, -half + (round ? 0.35 : 0), Math.PI, () => loadingDock(k));

  // The HQ's forecourt and the plaza around it have their own layout (world/plaza).
  if (hq) return buildPlaza(HQ_PLAZA, f, k, solid);

  // Hedges flanking the apron, street trees at the plaza's front corners, lamps and benches.
  const hedge0 = apron0 + 0.4;
  const hedge1 = z1 - (trees.length ? 3.4 : 1.3);
  if (hedge1 - hedge0 > 1.5)
    for (const s of [-1, 1]) k.at(s * 6.95, 0, (hedge0 + hedge1) / 2, 0, () => hedgePlanter(k, 1.5, hedge1 - hedge0, s > 0));
  for (const [x, z] of trees) k.at(x, 0, z, 0, () => treePlanter(k));
  for (const s of [-1, 1]) {
    k.at(s * (pw - 0.7), 0, apron0 + 0.6, -s * (Math.PI / 2), () => lamp(k));
    if (lot.front >= 12.5) k.at(s * (pw - 1.2), 0, apron0 + 2.4, -s * (Math.PI / 2), () => bench(k));
  }

  // Planters along the forecourt.
  if (round) {
    for (const deg of [35, 145, 215, 325]) {
      const a = (deg / 180) * Math.PI;
      k.at(Math.cos(a) * (hw + 2.5), 0, Math.sin(a) * (hw + 2.5), -a - Math.PI / 2, () => hedgePlanter(k, 3.4, 1.2, r() < 0.5));
    }
  } else {
    const len = half - 3.5;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.at(sx * (hw + 2.5), 0, sz * (half / 2 + 0.75), 0, () => hedgePlanter(k, 1.2, len, r() < 0.5));
    k.at(lot.w / 4, 0, -(half + 2.5), 0, () => hedgePlanter(k, hw - 3, 1.2, true));
  }
  return null;
}

/** Granite base course, stone piers and a head band around the lobby glazing. */
function buildLobby({ lot, f, solid, panelW }: Build, t: Tier) {
  if (lot.style === "hq") {
    // Walls only (a cap at 0.55 m would cover the lobby floor), with the doorway cut through.
    const base = colorOf(COL.graniteDark);
    walls(solid, f, offset(t.poly, 0.1), 0, 0.55, t.smooth, 1e6, () => base, false, [HQ_DOORWAY]);
  } else {
    block(solid, f, offset(t.poly, 0.1), 0, 0.55, COL.graniteDark, COL.graniteDark, t.smooth);
  }
  block(solid, f, offset(t.poly, 0.22), LOBBY - 0.15, LOBBY + 0.45, COL.stone, COL.stone, t.smooth);
  const n = t.poly.length;
  // Piers stay clear of the main entrance, the side doors and the loading dock.
  const blocked = (p: Pt, nn: Pt) =>
    (nn[1] > 0.9 && Math.abs(p[0]) < 4.4) ||
    (Math.abs(nn[0]) > 0.9 && Math.abs(p[1]) < 2.2) ||
    (nn[1] < -0.9 && Math.abs(p[0] + lot.w / 5) < 3.4);
  if (t.smooth) {
    for (let k = 3; k < n; k += 6) {
      const p = t.poly[k];
      const len = Math.hypot(p[0], p[1]);
      const nr: Pt = [p[0] / len, p[1] / len];
      fin(solid, f, p, [-nr[1], nr[0]], nr, 0.55, 0.5, 0, LOBBY, COL.stone);
    }
    return;
  }
  for (let k = 0; k < n; k++) {
    const a = t.poly[k];
    const b = t.poly[(k + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const e: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const nn = edgeNormal(t.poly, k);
    fin(solid, f, a, e, nn, 0.7, 0.5, 0, LOBBY, COL.stone);
    const panels = Math.max(1, Math.round(len / panelW));
    const every = Math.max(2, Math.round(7.5 / (len / panels)));
    for (let j = every; j < panels - 1; j += every) {
      const s = (j / panels) * len;
      const p: Pt = [a[0] + e[0] * s, a[1] + e[1] * s];
      if (!blocked(p, nn)) fin(solid, f, p, e, nn, 0.5, 0.5, 0, LOBBY, COL.stone);
    }
  }
}

// ---------------------------------------------------------------------------
// Shaft

/** Aluminium fins on the panel lines and columns on the corners: real depth on the facade. */
function buildFins({ f, solid, panelW }: Build, t: Tier, finEvery: number, finDepth: number) {
  const n = t.poly.length;
  if (t.smooth) {
    if (finEvery)
      t.poly.forEach((p, k) => {
        if (k % finEvery) return;
        const len = Math.hypot(p[0], p[1]);
        const nr: Pt = [p[0] / len, p[1] / len];
        fin(solid, f, p, [-nr[1], nr[0]], nr, 0.12, finDepth, t.y0, t.y1, COL.aluminium);
      });
    return;
  }
  for (let k = 0; k < n; k++) {
    const a = t.poly[k];
    const b = t.poly[(k + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const e: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const nn = edgeNormal(t.poly, k);
    fin(solid, f, a, e, nn, 0.4, 0.3, t.y0, t.y1, COL.aluminium);
    if (!finEvery) continue;
    const panels = Math.max(1, Math.round(len / panelW));
    for (let j = finEvery; j < panels; j += finEvery) {
      const s = (j / panels) * len;
      fin(solid, f, [a[0] + e[0] * s, a[1] + e[1] * s], e, nn, 0.1, finDepth, t.y0, t.y1, COL.aluminium);
    }
  }
}

/** Terrace at a setback: paved deck, parapet, and a roof garden where there is room. */
function buildTerrace({ lot, f, k, solid }: Build, t: Tier, upper: Tier) {
  const y = t.y1 + 0.2;
  cap(solid, f, t.poly, y, () => colorOf(COL.terrace));
  parapet(solid, f, t.poly, t.y1, t.y1 + 1.25, 0.1, 0.12, COL.aluminium, t.smooth);
  if (lot.style === "round") {
    const rho = (lot.w / 2 + lot.w * 0.36) / 2;
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      k.at(Math.cos(a) * rho, y, Math.sin(a) * rho, -a - Math.PI / 2, () => hedgePlanter(k, 2.6, 1.1, i % 2 === 0));
    }
    return;
  }
  const lb = bounds(t.poly);
  const ub = bounds(upper.poly);
  // Each side of the terrace: [gap, centre x, centre z, runs along x?]
  const sides: [number, number, number, boolean][] = [
    [ub.x0 - lb.x0, lb.x0 + 1.05, lb.cz, false],
    [lb.x1 - ub.x1, lb.x1 - 1.05, lb.cz, false],
    [ub.z0 - lb.z0, lb.cx, lb.z0 + 1.05, true],
    [lb.z1 - ub.z1, lb.cx, lb.z1 - 1.05, true],
  ];
  sides.forEach(([gap, x, z, alongX], i) => {
    if (gap < 2.6) return;
    const len = (alongX ? lb.w : lb.d) * 0.42;
    k.at(x, y, z, 0, () => hedgePlanter(k, alongX ? len : 1.1, alongX ? 1.1 : len, i % 2 === 0));
    if (gap < 5) return;
    // A wide terrace also carries solar panels (and a couple of vents).
    const inward = (i === 0 ? 1 : i === 1 ? -1 : 0) * (gap / 2 - 0.3);
    const inwardZ = (i === 2 ? 1 : i === 3 ? -1 : 0) * (gap / 2 - 0.3);
    const count = Math.max(2, Math.floor(len / 1.2));
    k.at(x + inward, y, z + inwardZ, alongX ? 0 : Math.PI / 2, () => solarRow(k, count));
    for (const s of [-1, 1]) k.at(x + inward + (alongX ? s * (len / 2 + 1.5) : 0), y, z + inwardZ + (alongX ? 0 : s * (len / 2 + 1.5)), 0, () => vent(k));
  });
}

// ---------------------------------------------------------------------------
// Roofs, one layout per tower type. `b` is the usable deck (inside the screen), y its level.

type Roof = { k: Kit; r: () => number; y: number; b: Box; corners: Pt[] };

/** Setback towers: lift core with mast and dish, air handlers and the crane, chillers. */
function roofSetback({ k, r, y, b }: Roof) {
  const coreW = Math.min(5.6, b.w * 0.26);
  const coreD = Math.min(4.8, b.d * 0.45);
  const coreX = b.x0 + coreW / 2 + 0.4;
  k.at(coreX, y, b.cz, 0, () => liftCore(k, coreW, coreD, 3.4));
  k.at(coreX - coreW * 0.18, y + 3.6, b.cz - coreD * 0.18, 0, () => mast(k, 9 + r() * 5));
  k.at(coreX + coreW * 0.2, y + 3.6, b.cz + coreD * 0.2, r() * TAU, () => dish(k, 0.9));

  const len = Math.min(7.5, b.d - 2.5);
  const chillers = b.w > 21 ? 2 : 1;
  for (let i = 0; i < chillers; i++) k.at(b.x1 - 1.4 - i * 3.1, y, b.cz, 0, () => chiller(k, len));

  const x0 = coreX + coreW / 2 + 1.8;
  const x1 = b.x1 - chillers * 3.1 - 0.9;
  const mid = (x0 + x1) / 2;
  if (x1 - x0 > 3) {
    const w = Math.min(3.4, x1 - x0 - 0.4);
    k.at(mid, y, b.z0 + 1.4, Math.PI, () => airHandler(k, w, 2.0));
    duct(k, coreX + coreW / 2, b.z0 + 1.4, mid - w / 2, b.z0 + 1.4, y);
    if (b.d > 9.5) k.at(mid, y, b.z1 - 1.4, 0, () => airHandler(k, w, 2.0));
    if (x1 - x0 > 5 && b.d > 12.5) k.at(mid, y, b.cz, (r() - 0.5) * 1.2, () => cleaningCrane(k, b.d * 0.5 + 1.5));
  }
  for (let i = 0; i < 3; i++) k.at(coreX - coreW / 2 + 0.4 + i * 1.3, y, b.z1 - 0.7, 0, () => vent(k));
}

/** Stepped towers: a compact top with the core and a tall mast, cooling towers, one air handler. */
function roofTiers({ k, r, y, b, corners }: Roof) {
  const coreW = Math.min(4.6, b.w * 0.36);
  const coreD = Math.min(4.0, b.d * 0.4);
  k.at(b.cx, y, b.cz, 0, () => liftCore(k, coreW, coreD, 3.8));
  k.at(b.cx, y + 4.0, b.cz, 0, () => mast(k, 15 + r() * 8));
  const side = (b.w - coreW) / 2;
  if (side > 3.3) {
    const spread = b.d > 9 ? 1.9 : 0;
    for (const s of spread ? [-1, 1] : [0]) k.at(b.x0 + 1.55, y, b.cz + s * spread, Math.PI, () => coolingTower(k, 1.25));
  } else {
    for (const s of [-1, 1]) k.at(b.x0 + 0.8, y, b.cz + s * 1.2, 0, () => vent(k));
  }
  if (side > 4.2) k.at(b.x1 - 1.3, y, b.cz, Math.PI / 2, () => airHandler(k, Math.min(3.2, b.d - 2), 1.8));
  for (const p of corners) k.at(p[0], y, p[1], 0, () => rod(k, 5));
}

/** Chamfered towers: a helipad, with the core, mast and cooling towers behind it. */
function roofChamfer({ k, r, y, b, corners }: Roof) {
  const pad = Math.min(b.w, b.d) * 0.29;
  const padX = b.x1 - pad - 0.8;
  k.at(padX, y, b.cz, Math.PI / 2, () => helipad(k, pad));
  const zone = padX - pad - 1.6 - b.x0;
  k.at(b.x0 + 3.1, y, b.cz, Math.PI / 2, () => liftCore(k, 4.2, 4.6, 3.4));
  k.at(b.x0 + 2.4, y + 3.6, b.cz - 1, 0, () => mast(k, 10 + r() * 4));
  k.at(b.x0 + 3.6, y + 3.6, b.cz + 1.2, r() * TAU, () => dish(k, 0.8));
  if (zone > 9) {
    for (const s of [-1, 0, 1]) k.at(b.x0 + 7.6, y, b.cz + s * 3.3, Math.PI / 2, () => coolingTower(k, 1.3));
    duct(k, b.x0 + 5.5, b.cz, b.x0 + 6.2, b.cz, y);
  } else if (zone > 6.4) {
    k.at(b.x0 + 6.6, y, b.cz, Math.PI / 2, () => airHandler(k, Math.min(4, b.d * 0.3), 1.8));
  }
  for (const p of corners) k.at(p[0], y, p[1], 0, () => rod(k, 3));
}

/** Round towers: a central drum with mast and dishes, air handlers set radially around it. */
function roofRound({ k, r, y, b }: Roof) {
  const radius = b.w / 2;
  k.at(b.cx, y, b.cz, r() * TAU, () => drumCore(k, 2.3, 3.4));
  k.at(b.cx, y + 3.62, b.cz, 0, () => mast(k, 12 + r() * 6));
  for (const s of [-1, 1]) k.at(b.cx + s * 1.35, y + 3.62, b.cz + s * 0.3, s > 0 ? 0.6 : 3.4, () => dish(k, 0.75));
  const rho = radius * 0.66;
  const units = radius > 6.6 ? 4 : 3;
  for (let i = 0; i < units; i++) {
    const a = ((i + 0.5) / units) * TAU;
    k.at(b.cx + Math.cos(a) * rho, y, b.cz + Math.sin(a) * rho, Math.PI / 2 - a, () => airHandler(k, 2.6, 1.7));
    const v = a + TAU / units / 2;
    k.at(b.cx + Math.cos(v) * rho, y, b.cz + Math.sin(v) * rho, 0, () => vent(k));
  }
}

/** The HQ: spire on a drum, cooling towers in the corners, two cranes, air handlers. */
function roofHQ({ k, y, b, corners }: Roof) {
  k.at(b.cx, y, b.cz, 0, () => drumCore(k, 3.2, 4.4));
  k.at(b.cx, y + 4.62, b.cz, 0, () => spire(k, 46));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.at(b.cx + sx * 5.5, y, b.cz + sz * 5.5, sx * sz > 0 ? 0.8 : 2.4, () => coolingTower(k, 1.35));
  k.at(b.cx, y, b.cz + 6.7, 0, () => cleaningCrane(k, 7.5));
  k.at(b.cx, y, b.cz - 6.7, Math.PI, () => cleaningCrane(k, 7.5));
  for (const s of [-1, 1]) k.at(b.cx + s * 6.9, y, b.cz, s * (Math.PI / 2), () => airHandler(k, 3.2, 1.8));
  for (const p of corners) k.at(p[0], y, p[1], 0, () => rod(k, 4));
}

const ROOFS: Record<Lot["style"], (roof: Roof) => void> = { setback: roofSetback, tiers: roofTiers, chamfer: roofChamfer, round: roofRound, hq: roofHQ };

/** Height of the HQ crown. The CEO office check in `buildTower` compares against this. */
const HQ_CROWN_H = 5;

/** Crown: a louvred screen around an open roof well, with the plant standing in it. */
function buildCrown(build: Build, t: Tier) {
  const { lot, f, k, glass, solid, r, facade, panelW } = build;
  const crownH = lot.style === "hq" ? HQ_CROWN_H : 2.6 + r() * 1.4;
  const top = t.y1 + crownH;
  const deck = t.y1 + 0.3;
  const inner = offset(t.poly, -0.3);
  walls(glass, f, t.poly, t.y1, top, t.smooth, panelW, facade(1));
  walls(solid, f, inner, deck, top, t.smooth, 1e6, () => colorOf(COL.unitDark), true);
  const lip = offset(t.poly, 0.12);
  walls(solid, f, lip, top - 0.3, top, t.smooth, 1e6, () => colorOf(COL.aluminium));
  cap(solid, f, lip, top, () => colorOf(COL.aluminium), inner);
  cap(solid, f, t.poly, deck, () => colorOf(COL.roofDeck));
  // Walkway pads across the deck.
  const b = bounds(offset(t.poly, -1.4));
  k.box(b.cx, deck, b.z0 + 0.2, b.w * 0.9, 0.04, 0.9, COL.concrete);
  ROOFS[lot.style]({ k, r, y: deck, b, corners: offset(t.poly, -0.75) });
}

// ---------------------------------------------------------------------------
// Assembly

function buildTower(lot: Lot, paving: Mesher) {
  const glass = new Mesher({ aFacade: 2, aTint: 3, aGrid: 4, aFinish: 3 });
  const solid = new Mesher({ color: 3 });
  const f = new Frame(lot);
  const k = new Kit(f);
  const r = mulberry32(lot.seed);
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
  if (hq && import.meta.env.DEV && (floorH !== HQ_GRID.floorH || spandrel !== HQ_GRID.spandrel)) {
    console.warn("HQ facade grid drifted from hqGrid.ts: interior floors will not line up with the spandrels.");
  }
  const facade = (mode: number) => (u: number, y: number) => ({ aFacade: [u, y], aTint: tint, aGrid: grid, aFinish: [reflectivity, mode, mechEvery] });
  const tiers = tiersFor(lot, r);
  if (hq && import.meta.env.DEV) {
    // The special floors sit on these tier boundaries and widths: warn when the drawing drifts.
    const drawn = { tiers: tiers.map((t) => ({ y0: t.y0, y1: t.y1, width: bounds(t.poly).w })), crown: HQ_CROWN_H };
    for (const message of checkHqTiers(drawn)) console.warn(message);
  }
  if (!hq && import.meta.env.DEV) {
    // Department interiors put their slabs on this grid (towerGrid.ts): warn when it drifts.
    const g = towerGrid(lot);
    if (g.floorH !== floorH || g.spandrel !== spandrel || g.firstTierTop !== tiers[0].y1) console.warn(`Tower facade grid drifted from towerGrid.ts (lot seed ${lot.seed}).`);
  }
  const build: Build = { lot, f, k, glass, solid, paving, r, facade, panelW };

  const plaza = buildSite(build);
  buildLobby(build, tiers[0]);
  tiers.forEach((t, i) => {
    walls(glass, f, t.poly, t.y0, t.y1, t.smooth, panelW, facade(0), false, hq && i === 0 ? [HQ_DOORWAY] : undefined);
    buildFins(build, t, finEvery, finDepth);
    if (i < tiers.length - 1) buildTerrace(build, t, tiers[i + 1]);
    else buildCrown(build, t);
  });

  return {
    glass: glass.geometry(),
    solid: addFinish(mergeGeometries([solid.geometry(), ...k.solid]) as BufferGeometry),
    lights: k.lights.length ? (mergeGeometries(k.lights) as BufferGeometry) : null,
    plants: k.plants,
    models: k.models,
    plaza,
  };
}

const PROBE_SIZE = 256;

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
    // The Dollhouse cut must not be baked into the reflections of the other towers.
    const cut = CUT_PLANE.constant;
    CUT_PLANE.constant = CUT_OFF;
    SKY_PROBE_MASK.value = 1;
    try {
      cubeCamera.update(gl, scene);
    } finally {
      CUT_PLANE.constant = cut;
      SKY_PROBE_MASK.value = 0;
    }
    gl.shadowMap.autoUpdate = autoShadow;
    group.visible = true;
    tower.env.uEnvReady.value = 1;
  });
}

/**
 * Walls, canopies and street furniture block the player and the follow camera. Towers are static
 * shadow casters: they draw into the Static_Shadow_Map as well as the cascade (layer 0).
 */
const collide = (mesh: Mesh | null) => {
  if (!mesh) return undefined;
  mesh.layers.enable(SHADOW_STATIC);
  return addCollider(mesh);
};

/**
 * The street furniture, roofs and fins of a lot other than the HQ are far city detail: hidden
 * while the player is inside the HQ (their colliders stay). The glass shells and the HQ are not.
 */
const collideAndCull = (lot: Lot) => (mesh: Mesh | null) => {
  if (!mesh) return undefined;
  mesh.layers.enable(SHADOW_STATIC);
  const off = addCollider(mesh);
  // The meshes are built in world coordinates; a lot's detail lies within its site circle.
  const hide = lot.style === "hq" ? undefined : detailCull.registerObject(mesh, lot.x, lot.z, Math.max(lot.clear, lot.radius) + 4);
  return () => {
    off?.();
    hide?.();
  };
};
const cullOnly = (lot: Lot) => (mesh: Mesh | null) =>
  mesh && lot.style !== "hq" ? detailCull.registerObject(mesh, lot.x, lot.z, Math.max(lot.clear, lot.radius) + 4) : undefined;

/**
 * The front of a tower a department can be walked into (interior/building.ts): its window and
 * doorway in the glass shader's terms. Null for the HQ and the towers with no interior.
 */
function openingOf(lot: Lot): GlassOpening | null {
  const e = lot.style === "hq" ? null : towerEntrance(lot);
  if (!e) return null;
  return {
    a: new Vector4(lot.x, lot.z, lot.ry, lot.baseY),
    b: new Vector4(e.window, e.windowZ0, e.door.halfWidth, e.door.z1),
    c: new Vector4(e.door.frontZ, e.door.frontHeight, e.door.height, 0),
  };
}

/** The parameters of the shared solid and light materials, so the HQ copies cannot drift from them. */
const makeSolidMaterial = towerSolidMaterial;
const makeLightMaterial = () => new MeshBasicMaterial({ vertexColors: true });

export function Buildings() {
  const { towers, paving, pavingMaterial, plants, models, plaza } = useMemo(() => {
    const pavingMesh = new Mesher({ uv: 2, color: 3 });
    const solidMaterial = makeSolidMaterial();
    const lightMaterial = makeLightMaterial();
    // The HQ has its own copies that the Dollhouse cut clips (CUT_PLANE). With the plane at
    // CUT_OFF they draw exactly as the shared ones. Other lots keep the shared materials.
    const hqSolidMaterial = makeSolidMaterial();
    hqSolidMaterial.clippingPlanes = [CUT_PLANE];
    const hqLightMaterial = makeLightMaterial();
    hqLightMaterial.clippingPlanes = [CUT_PLANE];
    const towers = LOTS.map((lot) => {
      const hq = lot.style === "hq";
      const parts = buildTower(lot, pavingMesh);
      const probe = new WebGLCubeRenderTarget(PROBE_SIZE, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
      const at = new Vector3(lot.x, lot.baseY + lot.height * 0.45, lot.z);
      const env: EnvUniforms = { uEnv: { value: probe.texture }, uEnvPos: { value: at }, uEnvReady: { value: 0 } };
      // The HQ's lobby glazing turns see-through near its doors (interior/approach.ts), and so does
      // the front of a tower a department can be walked into, which also opens its doorway.
      const opening = openingOf(lot);
      const material = glassMaterial(env, hq ? lobbyGlass : opening ? towerLobbyGlass(lot) : undefined, opening ?? undefined);
      if (hq) material.clippingPlanes = [CUT_PLANE];
      return {
        key: lot.seed,
        ...parts,
        material,
        solidMaterial: hq ? hqSolidMaterial : solidMaterial,
        lightMaterial: hq ? hqLightMaterial : lightMaterial,
        probe,
        env,
        at,
        solidRef: collideAndCull(lot),
        lightsRef: cullOnly(lot),
      };
    });
    const map = pavingTexture();
    return {
      towers,
      paving: pavingMesh.geometry(),
      pavingMaterial: new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9 }),
      // Every planter's plants, on all the towers, drawn together as instanced foliage.
      plants: towers.flatMap((t) => t.plants),
      models: towers.flatMap((t) => t.models),
      plaza: towers.find((t) => t.plaza)?.plaza ?? null,
    };
  }, []);
  const groups = useRef<(Group | null)[]>([]);
  useProbes(towers, groups);

  return (
    <group>
      {towers.map((t, i) => (
        <group key={t.key} ref={(g) => void (groups.current[i] = g)}>
          {/* The HQ's glass is blended (see-through lobby): drawn after the lobby's own glass and shading. */}
          <mesh geometry={t.glass} material={t.material} castShadow receiveShadow ref={collide} renderOrder={t.material.transparent ? 10 : 0} />
          <mesh geometry={t.solid} material={t.solidMaterial} castShadow receiveShadow ref={t.solidRef} />
          {t.lights && <mesh geometry={t.lights} material={t.lightMaterial} ref={t.lightsRef} />}
        </group>
      ))}
      <mesh geometry={paving} material={pavingMaterial} receiveShadow />
      {plaza && <Plaza meshes={plaza} />}
      <Planting plants={plants} />
      <Suspense fallback={null}>
        <PlazaModels models={models} />
      </Suspense>
    </group>
  );
}
