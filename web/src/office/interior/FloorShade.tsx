// Baked contact shadows for one floor: a transparent plane just above the floor (and the rugs)
// carrying a canvas of soft dark patches under every piece of furniture and along the foot of the
// walls and the Core. Inside the HQ nothing casts a real shadow (the sun is blocked by the tower
// and the interior lights cast none), so without this every desk and sofa seems to float.
//
// The canvas is drawn once per mount from the layout, the same data walkability uses, so the
// shade always matches what is there. One texture per mounted floor, freed on unmount.
//
// Under each piece goes its baked stamp (furnitureStamps.json, from `pnpm bake:ao`): the occlusion
// the piece casts on the floor, so a desk shows its two feet and the shade of its top, a chair its
// star base, a sofa a dark line along its base. Pieces without a stamp keep a soft rectangle.
//
// Where the floor's shell is baked (bake/lightmaps.ts), the lightmap already holds the daylight by
// the glass and the occlusion at the foot of the Core and the columns, so those are left out here;
// the furniture and the glass partitions (which move from floor to floor) keep their shade.

import { useEffect, useMemo } from "react";
import { AdditiveBlending, CanvasTexture, MeshBasicMaterial, PlaneGeometry } from "three";
import { bakedShellFor } from "./bake/lightmaps";
import { turn } from "./footprint";
import STAMPS from "./furnitureStamps.json";
import { visualBlocker, yawOfPlacement } from "./furniture";
import { floorY } from "./dimensions";
import { wallLineCorners } from "./panelPosts";
import { type Plate } from "./specialFloors";
import type { FloorLayout, FurnitureType, Placement } from "./types";

/** Pixels of the shade canvas along each side. */
const RES = 1024;
/** Height of the shade above the floor surface: above the rugs, below everything else. */
export const SHADE_LIFT = 0.016;

/**
 * The depth offset of everything layered flat on the floor: the zone patches
 * (`patchMaterial` in floorTextures.ts), the rugs (rugs.ts) and this shade. Equal
 * offsets cancel between parallel layers, so their heights (patch 4 mm, rugs 12-14 mm, shade
 * 16 mm) order them at any viewing angle, while each still wins over the floor cap.
 */
export const DECAL_OFFSET = { factor: -2, units: -2 };

/** How dark (alpha) and how soft (metres of blur) the patch under each type is. */
const SHADE: Partial<Record<FurnitureType, { a: number; blur: number; grow: number }>> = {
  leatherSofa: { a: 0.55, blur: 0.2, grow: 0.0 },
  loungeChair: { a: 0.45, blur: 0.16, grow: -0.05 },
  guestChair: { a: 0.4, blur: 0.14, grow: -0.04 },
  meetingChair: { a: 0.4, blur: 0.14, grow: -0.04 },
  credenza: { a: 0.5, blur: 0.18, grow: 0.02 },
  bookcase: { a: 0.5, blur: 0.2, grow: 0.02 },
  sideTable: { a: 0.3, blur: 0.12, grow: -0.05 },
  desk: { a: 0.32, blur: 0.18, grow: -0.05 },
  chair: { a: 0.3, blur: 0.12, grow: -0.06 },
  sofa: { a: 0.55, blur: 0.2, grow: 0.02 },
  armchair: { a: 0.5, blur: 0.16, grow: 0 },
  meetingTable: { a: 0.3, blur: 0.25, grow: -0.1 },
  diningTable: { a: 0.3, blur: 0.2, grow: -0.1 },
  coffeeTable: { a: 0.35, blur: 0.14, grow: -0.04 },
  kitchenCounter: { a: 0.5, blur: 0.18, grow: 0.02 },
  receptionDesk: { a: 0.55, blur: 0.25, grow: 0.04 },
  executiveDesk: { a: 0.4, blur: 0.2, grow: -0.05 },
  plant: { a: 0.45, blur: 0.14, grow: -0.05 },
  planter: { a: 0.5, blur: 0.18, grow: 0 },
  shelf: { a: 0.5, blur: 0.2, grow: 0.02 },
  booth: { a: 0.55, blur: 0.25, grow: 0.04 },
  wallScreen: { a: 0.35, blur: 0.2, grow: 0.05 },
  fridge: { a: 0.5, blur: 0.16, grow: 0.02 },
  whiteboard: { a: 0.25, blur: 0.15, grow: 0 },
  stool: { a: 0.3, blur: 0.1, grow: -0.08 },
  kiosk: { a: 0.45, blur: 0.15, grow: 0.02 },
};

/**
 * How the baked occlusion becomes shade: `1 - (1 - occlusion)^STAMP_CURVE`, times
 * STAMP_STRENGTH. The core under a piece is hidden by the piece itself; what shows is the rim
 * round its base, where the occlusion is only 0.2-0.4. The curve deepens that rim so the piece
 * reads as standing on the floor (as in a softly lit room), and leaves the far fade soft.
 */
const STAMP_CURVE = 2.2;
const STAMP_STRENGTH = 0.95;

type StampData = { rect: [number, number, number, number]; size: [number, number]; shade: string };
const STAMP_DATA = (STAMPS as unknown as { types: Partial<Record<FurnitureType, StampData>> }).types;
const stampImages = new Map<FurnitureType, { canvas: HTMLCanvasElement; rect: StampData["rect"] } | null>();

/** A type's stamp as a small canvas (black, alpha = shade), decoded once and kept. */
function stampOf(type: FurnitureType) {
  let s = stampImages.get(type);
  if (s !== undefined) return s;
  const data = STAMP_DATA[type];
  s = null;
  if (data) {
    const [w, h] = data.size;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const bytes = atob(data.shade);
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const occ = bytes.charCodeAt(i) / 255;
        img.data[i * 4 + 3] = Math.round((1 - (1 - occ) ** STAMP_CURVE) * 255);
      }
      ctx.putImageData(img, 0, 0);
      s = { canvas, rect: data.rect };
    }
  }
  stampImages.set(type, s);
  return s;
}

/** Draws only the blurred shadow of a path: the path itself is moved off the canvas. */
function shadowFill(ctx: CanvasRenderingContext2D, path: () => void, alpha: number, blurPx: number) {
  const off = RES * 4;
  ctx.save();
  ctx.shadowColor = `rgba(0, 0, 0, ${alpha})`;
  ctx.shadowBlur = blurPx;
  ctx.shadowOffsetX = off;
  ctx.translate(-off, 0);
  ctx.beginPath();
  path();
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();
}

function drawShade(layout: FloorLayout, plate: Plate, baked: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = RES;
  canvas.height = RES;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const size = plate.half * 2;
  const px = RES / size;
  const X = (x: number) => (x + plate.half) * px;
  const Z = (z: number) => (z + plate.half) * px;

  // Keep everything inside the wall line, so nothing leaks onto the forecourt.
  const corners = wallLineCorners(plate);
  const outline = () => {
    ctx.moveTo(X(corners[0][0]), Z(corners[0][1]));
    for (const [x, z] of corners.slice(1)) ctx.lineTo(X(x), Z(z));
    ctx.closePath();
  };
  ctx.save();
  ctx.beginPath();
  outline();
  ctx.clip();

  // Along the foot of the curtain wall: a soft band inside the outline.
  if (!baked) {
    ctx.save();
    ctx.lineWidth = 0.5 * px;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.12)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
    ctx.shadowBlur = 0.6 * px;
    ctx.beginPath();
    outline();
    ctx.stroke();
    ctx.restore();
  }

  /** A rectangle turned by `angle` about its centre, grown by `g` metres. */
  const turned = (r: { x0: number; z0: number; x1: number; z1: number }, angle: number, g = 0) => () => {
    const cx = X((r.x0 + r.x1) / 2);
    const cz = Z((r.z0 + r.z1) / 2);
    const hw = ((r.x1 - r.x0) / 2 + g) * px;
    const hd = ((r.z1 - r.z0) / 2 + g) * px;
    // Canvas x and y are HQ x and z, so the turn is the same as `turn` in footprint.ts.
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    const pt = (x: number, z: number): [number, number] => [cx + c * x + sn * z, cz - sn * x + c * z];
    const corners = [pt(-hw, -hd), pt(hw, -hd), pt(hw, hd), pt(-hw, hd)];
    ctx.moveTo(...corners[0]);
    for (const q of corners.slice(1)) ctx.lineTo(...q);
    ctx.closePath();
  };

  // The Core, the columns, the partition walls and the porch jambs: ambient occlusion at their base.
  for (const b of layout.walkable.blockers) {
    if (b.kind === "furniture") continue;
    // Baked: the Core and the corner columns are in the lightmap.
    if (baked && (b.kind === "core" || (!b.partition && b.angle !== undefined))) continue;
    shadowFill(ctx, turned(b.rect, b.angle ?? 0), b.glass ? 0.12 : 0.38, (b.glass ? 0.15 : 0.45) * px);
  }

  // Furniture: the baked stamp in the placement's frame (the same turn as its instance matrix).
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  for (const p of layout.furniture as Placement[]) {
    const stamp = stampOf(p.type);
    if (!stamp) continue;
    const [c, n] = turn(1, 0, yawOfPlacement(p));
    // Local (x, z) -> canvas: x' = px (c x - n z) + X, z' = px (n x + c z) + Z, as turn() does.
    ctx.setTransform(c * px, n * px, -n * px, c * px, X(p.x), Z(p.z));
    ctx.globalAlpha = STAMP_STRENGTH;
    const [x0, z0, x1, z1] = stamp.rect;
    ctx.drawImage(stamp.canvas, x0, z0, x1 - x0, z1 - z0);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;

  // The bowling lane lies flat, 3 cm proud of the floor: seen along it at a low angle, the shade's
  // depth offset would lift the dark middle of its stamp over the lane's top, so the shade under
  // the lane is cleared, keeping the soft rim round its edge.
  for (const p of layout.furniture as Placement[]) {
    if (p.type !== "bowlingLane" || !p.footprint) continue;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    turned(p.footprint, 0, -0.03)();
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
  }

  // Pieces without a stamp: a soft rectangle (or a disc for plants).
  for (const p of layout.furniture as Placement[]) {
    const s = SHADE[p.type];
    const f = p.footprint;
    if (!s || !f || stampOf(p.type)) continue;
    if (p.type === "plant" || p.type === "planter") {
      const cx = X((f.x0 + f.x1) / 2);
      const cz = Z((f.z0 + f.z1) / 2);
      const rad = (Math.min(f.x1 - f.x0, f.z1 - f.z0) / 2 + s.grow) * px;
      shadowFill(ctx, () => ctx.arc(cx, cz, Math.max(rad, 1), 0, Math.PI * 2), s.a, s.blur * px);
      continue;
    }
    const v = visualBlocker(p);
    shadowFill(ctx, turned(v?.rect ?? f, v?.angle ?? 0, s.grow), s.a, s.blur * px);
  }
  ctx.restore();
  return canvas;
}

/**
 * Daylight on the floor near the glass: a soft bright band along the wall line, drawn once per
 * plate and added over the floor (additive), fading out about 2.5 m in.
 */
function drawDaylight(plate: Plate): HTMLCanvasElement {
  const res = 512;
  const canvas = document.createElement("canvas");
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const px = res / (plate.half * 2);
  const P = (v: number) => (v + plate.half) * px;
  const corners = wallLineCorners(plate);
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(P(corners[0][0]), P(corners[0][1]));
    for (const [x, z] of corners.slice(1)) ctx.lineTo(P(x), P(z));
    ctx.closePath();
  };
  ctx.save();
  outline();
  ctx.clip();
  for (const [w, a] of [[5.0, 0.05], [3.0, 0.06], [1.4, 0.08]] as const) {
    ctx.lineWidth = w * px;
    ctx.strokeStyle = `rgba(255, 244, 226, ${a})`;
    ctx.filter = `blur(${0.6 * px}px)`;
    outline();
    ctx.stroke();
  }
  ctx.restore();
  return canvas;
}

const daylight = new Map<string, { texture: CanvasTexture; material: MeshBasicMaterial; geometry: PlaneGeometry }>();

/** The daylight band of a plate: built once and kept for the session. */
function daylightOf(plate: Plate) {
  let d = daylight.get(plate.id);
  if (!d) {
    const texture = new CanvasTexture(drawDaylight(plate));
    const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false, blending: AdditiveBlending });
    material.polygonOffset = true;
    material.polygonOffsetFactor = DECAL_OFFSET.factor;
    material.polygonOffsetUnits = DECAL_OFFSET.units;
    const geometry = new PlaneGeometry(plate.half * 2, plate.half * 2).rotateX(-Math.PI / 2);
    d = { texture, material, geometry };
    daylight.set(plate.id, d);
  }
  return d;
}

type Props = { layout: FloorLayout; plate: Plate; theme?: "default" | "halloween" };

export function FloorShade({ layout, plate, theme = "default" }: Props) {
  const baked = bakedShellFor(layout.level) !== null;
  const gfx = useMemo(() => {
    const texture = new CanvasTexture(drawShade(layout, plate, baked));
    texture.anisotropy = 4;
    const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    material.polygonOffset = true;
    material.polygonOffsetFactor = DECAL_OFFSET.factor;
    material.polygonOffsetUnits = DECAL_OFFSET.units;
    const geometry = new PlaneGeometry(plate.half * 2, plate.half * 2).rotateX(-Math.PI / 2);
    return { texture, material, geometry };
  }, [layout, plate, baked]);
  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
      gfx.geometry.dispose();
    },
    [gfx],
  );
  const y = floorY(layout.level, 0) + SHADE_LIFT;
  const day = theme === "default" && !baked ? daylightOf(plate) : null;
  return (
    <>
      <mesh geometry={gfx.geometry} material={gfx.material} position={[0, y, 0]} renderOrder={1} />
      {day && <mesh geometry={day.geometry} material={day.material} position={[0, y + 0.001, 0]} renderOrder={1} />}
    </>
  );
}
