// Detailed models for the furniture types that look best as real models: the sit-stand desks,
// the ultrawide monitors, the mesh office chairs, the lounge chairs, coffee tables, plants and
// shelving. Each model is turned so its front faces +z (the kit's convention), scaled into the
// type's footprint from `FURNITURE_SIZE` (so layouts, collision and seating are unchanged), and
// baked into parts: one geometry per material, ready to instance.
//
// Sources: Poly Haven (CC0) and Sketchfab (CC-BY, credited in public/models/interior/CREDITS.md).

import { type ArtName, LANDSCAPE_PHOTOS, PORTRAIT_PHOTOS } from "./artPhotos";
import { lookKey } from "./building";
import { Box3, BufferGeometry, Color, Float32BufferAttribute, Matrix4, type Material, type Mesh, type MeshPhysicalMaterial, type MeshStandardMaterial, type Object3D, type Texture, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clearHeight } from "./dimensions";
import { DARTBOARD, FURNITURE_SIZE } from "./furniture";
import { PLANT_POT } from "./gameRoomKit";
import { AMENITY_LEVEL } from "./specialFloors";
import { interiorTexture } from "./interiorTextures";
import { MONITOR_BASE_Y } from "./furnitureKit";
import { paletteFor } from "./palette";
import { boxUV, onInteriorEnvMap, solidSurface, surfaceMaterial } from "./surfaces";
import type { FurnitureType } from "./types";

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
export const modelUrl = (name: string) => `${base}models/interior/${name}.glb`;

export type ModelSpec = {
  file: string;
  /** "box" stretches the model into the footprint; "height" and "width" scale it uniformly. */
  fit: "box" | "height" | "width";
  /** Overrides of the footprint size from FURNITURE_SIZE. */
  size?: { w?: number; h?: number; d?: number };
  /** Turn about +y (radians) that makes the model face +z. */
  yaw?: number;
  /** Height above the floor (a monitor stands on its desk). */
  y?: number;
  /**
   * "wall": the model's back face (its -z side after the turn) sits on z = 0 instead of being
   * centred there, so a piece placed on a wall's surface hangs proud of it whatever its depth.
   */
  mount?: "wall";
  /** Also draw the kit's own pieces (a planter box under model plants, a sofa under cushions). */
  keepKit?: boolean;
  /** Where copies of the model go relative to the placement, in its frame; one copy at the centre by default. */
  copies?: { x: number; z: number; yaw?: number; scale?: number; y?: number }[];
  /** The name of the material that shows a screen (gets the screens of screens.ts). */
  screen?: string;
  /** Replaces or tweaks a material by its name in the file. */
  material?: (name: string, m: MeshStandardMaterial) => Material | null;
  /**
   * Changes this model's copy of a file material in place (by its name), keeping the file's UVs:
   * for a texture laid on the model's own unwrap, which `material` would re-lay in metres.
   */
  adjust?: (name: string, m: MeshStandardMaterial) => void;
};

const Q = Math.PI / 2;
/** The dart cabinet's board centre above its base (scripts/agents/game_room_v3_anchors.json). */
const DART_CABINET_BOARD_Y = 0.3011;
/** The Game Room's ceiling, where its lights hang from. */
const GAME_CEILING = clearHeight(AMENITY_LEVEL);
/** A light's bulb or lamp glass glows warm (its name says so); the rest stays as the file has it. */
const LIGHT_PART = /bulb|lampochka|ampoule|glass_lamp|shade/i;
function bulbGlow(name: string, m: MeshStandardMaterial): void {
  if (!LIGHT_PART.test(name)) return;
  m.emissive.setRGB(1.0, 0.78, 0.5);
  m.emissiveIntensity = 1.4;
  m.toneMapped = false;
}
/** The star's light rays: the oak veneer bleached (its grain kept, its colour lifted). */
const BLEACHED = new Color(1.62, 1.55, 1.45);
/** The place panels: frosted glass set in the oak (the partitions' glass tint, a little wood through it), glossy and a shade deeper than the top. */
const FROSTED = 0.42;

/** The palette's plain white ceramic, for urns and vases. */
const whiteCeramic: ModelSpec["material"] = (_name, _m) => solidSurface("ceramic", paletteFor().plantPot);
/** Plant files' pot material (`potted_plant_0N_pot`) as white ceramic; the leaves stay as scanned. */
const whitePot: ModelSpec["material"] = (name, m) => (name.endsWith("_pot") ? whiteCeramic(name, m) : null);

/** Which types draw a model, and how. */
export const MODEL_SPECS: Partial<Record<FurnitureType, ModelSpec>> = {
  desk: {
    file: "desk_sitstand",
    fit: "box",
    // The control panel is on the near edge (+z in the file); our desks put the person at -z.
    yaw: Math.PI,
    // The light laminate top becomes oak veneer.
    material: (name, _m) => (name === "wire_200200200" ? surfaceMaterial("oak") : null),
  },
  monitor: { file: "monitor_ultrawide", fit: "width", size: { w: 0.86 }, y: MONITOR_BASE_Y },
  chair: { file: "office_chair", fit: "height", size: { h: 1.1 }, yaw: -Q },
  armchair: { file: "lounge_chair", fit: "height", size: { h: 0.92 } },
  coffeeTable: { file: "coffee_table", fit: "box", size: { h: 0.4 }, yaw: Q },
  // The scanned terracotta urns become plain white ceramic; the leaves stay as scanned.
  plant: { file: "plant_medium", fit: "height", size: { h: 1.0 }, material: whitePot },
  tallPlant: { file: "plant_large", fit: "height", size: { h: 1.85 }, material: whitePot },
  shelf: { file: "shelf_steel", fit: "box" },
  // A curved velvet sofa on a brass base; its length runs along the file's z axis.
  sofa: {
    file: "sofa_curved",
    fit: "box",
    yaw: -Q,
    material: (name, _m) =>
      name.includes("velvet")
        ? solidSurface("fabric", paletteFor().sofa)
        : name.includes("Brass")
          ? solidSurface("brass", paletteFor().liftTrim)
          : null,
  },
  // The CEO's L-desk and leather chair: in the file the person faces -x; a quarter turn faces them +z.
  executiveDesk: {
    file: "exec_desk",
    fit: "box",
    yaw: Q,
    // The file's materials lost their textures: the body, top and drawers become walnut, and the
    // panel that was walnut becomes a dark accent.
    material: (name, _m) =>
      name === "Material.002" ? solidSurface("powder", paletteFor().monitor) : surfaceMaterial("walnut"),
  },
  executiveChair: { file: "exec_chair", fit: "height", yaw: Q },
  // The CEO suite (Poly Haven, CC0): a tufted leather sofa, a mid-century leather lounge chair,
  // leather and oak guest chairs, a walnut credenza, cube bookcases and a round side table.
  leatherSofa: { file: "sofa_leather", fit: "height" },
  loungeChair: { file: "lounge_mid", fit: "height" },
  guestChair: { file: "guest_chair", fit: "height" },
  // The Meeting floor's chairs: the same oak frame, the cushions in light oatmeal fabric.
  meetingChair: {
    file: "guest_chair",
    fit: "height",
    material: (name, _m) => (name.endsWith("_pillow") ? solidSurface("fabric", paletteFor().sofaAlt) : null),
  },
  credenza: { file: "credenza", fit: "box" },
  bookcase: { file: "shelf_cubes", fit: "height", yaw: -Q },
  sideTable: { file: "side_table", fit: "height" },
  // The Meeting floor's round table (built by web/scripts/agents/build_round_table.py): an oak top and
  // drum, frosted glass place panels, a compass star of walnut and bleached oak, a brass ring.
  roundTable: {
    file: "round_table",
    fit: "box",
    material: (name, _m) => {
      const p = paletteFor();
      if (name === "Top" || name === "Base") return surfaceMaterial("oak");
      if (name === "InlayDark") return surfaceMaterial("walnut");
      if (name === "InlayLight") return solidSurface("oak", BLEACHED);
      if (name === "Inset") return solidSurface("lacquer", p.glass.clone().lerp(p.tableTop, 0.3).multiplyScalar(FROSTED));
      if (name === "Ring") return solidSurface("brass", p.liftTrim);
      if (name === "Plinth") return solidSurface("powder", p.metal);
      return null;
    },
  },
  roundCoffeeTable: { file: "coffee_table_round", fit: "box" },
  // The Game Room's realistic pieces, from Sketchfab downloads (see scripts/agents/convert_game_room.py):
  // the dartboard (its face repainted to regulation by paint_dartboard.mjs) in the kit's black
  // surround, and the ball return with its rack of balls.
  dartboard: {
    file: "dartboard",
    fit: "width",
    size: { w: 2 * DARTBOARD.radius },
    mount: "wall",
    // The cabinet (dartCabinet) is its surround now.
    copies: [{ x: 0, z: -FURNITURE_SIZE.dartboard.d / 2 + DARTBOARD.surroundDepth, y: DARTBOARD.bullY - DARTBOARD.radius }],
  },
  ballReturn: { file: "ball_return", fit: "box" },
  // The Game Room v3 (docs/plans/game-room-v3.md, scripts/agents/convert_game_room_v3.py): each
  // file is at its real size, front toward +z, standing on y = 0 (a wall piece's back on z = 0, a
  // hanging light hung from y = 0); the footprints in FURNITURE_SIZE are their sizes. The long
  // tables are turned a quarter so they run along z as the footprints do.
  arcade: { file: "arcade_cabinet", fit: "box", adjust: (name, m) => name === "ArcadeScreen" && m.color.setRGB(0, 0, 0) },
  // The table's one material is glass in the file (blended, with transmission): it is solid wood and felt.
  poolTable: { file: "pool_table", fit: "box", yaw: Q, adjust: (name, m) => void (name === "pool_table_mat" && Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, transmission: 0 })) },
  pingPong: { file: "table_tennis", fit: "box", yaw: Q },
  foosball: { file: "foosball_table", fit: "box", yaw: Q },
  airHockey: { file: "air_hockey", fit: "box", yaw: Q },
  // The stool's mustard seat taken to a deep cognac leather, the bar's colour.
  barStool: { file: "bar_stool", fit: "box", adjust: (name, m) => name === "Sedalo_LP" && m.color.setRGB(0.5, 0.27, 0.17) },
  jukebox: { file: "jukebox", fit: "box" },
  pinball: { file: "pinball", fit: "box" },
  clawMachine: { file: "claw_machine", fit: "box" },
  // Hung so its board's hole is on the bull (the converter measured the hole's centre, 0.30 m up).
  dartCabinet: { file: "dart_cabinet", fit: "box", mount: "wall", y: DARTBOARD.bullY - DART_CABINET_BOARD_Y },
  barCounter: { file: "bar_counter", fit: "box" },
  backBar: { file: "back_bar", fit: "box" },
  // The bean bags' red plaid taken to a deep navy.
  beanBag: { file: "bean_bag", fit: "box", adjust: (_name, m) => void m.color.setRGB(0.16, 0.2, 0.42) },
  // The white sectional in a charcoal fabric, so it sits in the dark room.
  sectionalSofa: { file: "sofa_sectional", fit: "box", adjust: (_name, m) => void m.color.setRGB(0.075, 0.07, 0.068) },
  // Hung from the ceiling: the bulbs glow warm.
  poolLight: { file: "pool_light", fit: "box", y: GAME_CEILING - FURNITURE_SIZE.poolLight.h, adjust: bulbGlow },
  pendantLight: { file: "pendant_edison", fit: "box", y: GAME_CEILING - FURNITURE_SIZE.pendantLight.h, adjust: bulbGlow },
  trackSpot: { file: "track_spot", fit: "box", y: GAME_CEILING - FURNITURE_SIZE.trackSpot.h, adjust: bulbGlow },
  // Small pieces stand on others: the trophies on the library's low bookcase, the globe and the
  // banker's lamp on the side tables, the decanter on the bar.
  trophy: { file: "trophy", fit: "box", y: FURNITURE_SIZE.bookcaseSmall.h },
  globe: { file: "globe", fit: "box", y: FURNITURE_SIZE.antiqueSideTable.h },
  bankersLamp: { file: "bankers_lamp", fit: "box", y: FURNITURE_SIZE.antiqueSideTable.h, adjust: bulbGlow },
  decanter: { file: "decanter", fit: "box", y: FURNITURE_SIZE.barCounter.h },
  shoeRack: { file: "shoe_rack", fit: "box" },
  sportsBag: { file: "sports_bag", fit: "box" },
  // Plants stand in the kit's glazed pot.
  plantBanana: { file: "plant_banana", fit: "height", y: PLANT_POT.h - 0.04, keepKit: true },
  plantPalm: { file: "plant_palm", fit: "height", y: PLANT_POT.h - 0.04, keepKit: true },
  plantMonstera: { file: "plant_monstera", fit: "height", y: PLANT_POT.h - 0.04, keepKit: true },
  plantFern: { file: "plant_fern", fit: "height", y: PLANT_POT.h - 0.04, keepKit: true },
  chesterfield: { file: "chesterfield", fit: "box" },
  bookcaseTall: { file: "bookcase_tall", fit: "box" },
  bookcaseSmall: { file: "bookcase_small", fit: "box" },
  brassFloorLamp: { file: "floor_lamp_brass", fit: "box", adjust: bulbGlow },
  antiqueSideTable: { file: "side_table_antique", fit: "box" },
  dinerBooth: { file: "diner_booth", fit: "box" },
  drawingTable: { file: "drawing_table", fit: "box", adjust: bulbGlow },
  chalkboard: { file: "chalkboard", fit: "box" },
  cornerBooth: { file: "corner_booth", fit: "box" },
  easel: { file: "easel", fit: "box" },
  accentChair: { file: "accent_chair", fit: "box" },
  pouf: { file: "pouf", fit: "box" },
  // On the drawing corner's coffee table.
  paintBrushes: { file: "paint_brushes", fit: "box", y: FURNITURE_SIZE.coffeeTable.h },
  planter: {
    file: "plant_calathea",
    fit: "height",
    size: { h: 0.42 },
    keepKit: true,
    copies: [
      { x: -0.5, z: 0, y: 0.45, yaw: 0.3 },
      { x: 0, z: 0, y: 0.45, yaw: 2.1, scale: 1.15 },
      { x: 0.5, z: 0, y: 0.45, yaw: 4.2 },
    ],
  },
};

/** One baked part of a model: geometry in the placement's frame and its material. */
export type ModelPart = { geometry: BufferGeometry; material: Material; screen: boolean };

/** The attributes a part keeps: `uv1` is the baked occlusion map's unwrap (scripts/ao). */
const ATTRIBUTES = ["position", "normal", "uv", "uv1"];

/**
 * A copy of a geometry with plain float attributes (position, normal, uv, uv1 only). The
 * compressed files store them as quantised integers, which would clamp anything baked into them.
 */
export function floatCopy(src: BufferGeometry, aoOnUv0 = false): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of ATTRIBUTES) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(aoOnUv0 && name === "uv" ? "uv1" : name, new Float32BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}

/** Splits a non-indexed geometry into triangles facing +z (front) and the rest. */
function splitByFacing(g: BufferGeometry): [BufferGeometry | null, BufferGeometry | null] {
  const pos = g.getAttribute("position");
  const names = ATTRIBUTES.filter((n) => g.getAttribute(n));
  const front: Record<string, number[]> = {};
  const back: Record<string, number[]> = {};
  for (const n of names) {
    front[n] = [];
    back[n] = [];
  }
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const nz = b.sub(a).cross(c.sub(a)).normalize().z;
    const out = nz > 0.5 ? front : back;
    for (const n of names) {
      const attr = g.getAttribute(n);
      for (let k = i; k < i + 3; k++) for (let j = 0; j < attr.itemSize; j++) out[n].push(attr.getComponent(k, j));
    }
  }
  const make = (data: Record<string, number[]>) => {
    if (data.position.length === 0) return null;
    const out = new BufferGeometry();
    for (const n of names) out.setAttribute(n, new Float32BufferAttribute(data[n], g.getAttribute(n).itemSize));
    return out;
  };
  return [make(front), make(back)];
}

/** Strips lights, cameras and helpers, keeps meshes. */
function meshesOf(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}

/**
 * The occlusion map's strength on a material. A metal shows almost nothing but its reflections,
 * which three.js also occludes, so the same map darkens it far more (a laptop's keyboard went
 * black): metals take half.
 */
const aoIntensity = (m: MeshStandardMaterial) => (m.metalness > 0.5 ? 0.5 : 1);

const occluded = new Map<Material, Map<unknown, MeshStandardMaterial>>();

/**
 * A copy of a shared interior surface material with a model's occlusion map: one per (surface,
 * model), so every instance of the model shares it, and the file's materials that the spec swaps
 * for the same surface still merge into one part. Keyed by the map's image: the glTF loader
 * gives each material its own copy of a texture read from a second UV set. It follows the
 * room's environment map like the original.
 */
function withOcclusion(base: MeshStandardMaterial, aoMap: Texture): MeshStandardMaterial {
  let byMap = occluded.get(base);
  if (!byMap) occluded.set(base, (byMap = new Map()));
  let m = byMap.get(aoMap.source);
  if (!m) {
    const c = base.clone();
    c.aoMap = aoMap;
    c.aoMapIntensity = aoIntensity(c);
    onInteriorEnvMap((t) => {
      c.envMap = t;
      c.needsUpdate = true;
    });
    byMap.set(aoMap.source, (m = c));
  }
  return m;
}

/**
 * The matrix that takes a model's file coordinates into the placement frame: turned by
 * `spec.yaw`, scaled into the type's footprint (or `spec.size`), centred on x and z (or backed onto
 * z = 0 for a wall mount) and stood on y = 0 (or `spec.y`). `box` is the bounds of the file's vertices after the turn. Pure: the AO
 * bake (scripts/ao) uses it too, so its maps line up with what is drawn.
 */
export function fitMatrix(key0: string, spec: ModelSpec, box: Box3): Matrix4 {
  const size = { ...(FURNITURE_SIZE[key0 as FurnitureType] ?? { w: 1, h: 1, d: 1 }), ...spec.size };
  const ext = box.getSize(new Vector3());
  const centre = box.getCenter(new Vector3());
  let sx: number;
  let sy: number;
  let sz: number;
  if (spec.fit === "box") {
    sx = size.w / ext.x;
    sy = size.h / ext.y;
    sz = size.d / ext.z;
  } else {
    const k = spec.fit === "height" ? size.h / ext.y : size.w / ext.x;
    sx = sy = sz = k;
  }
  return new Matrix4()
    .makeTranslation(0, spec.y ?? 0, 0)
    .multiply(new Matrix4().makeScale(sx, sy, sz))
    .multiply(new Matrix4().makeTranslation(-centre.x, -box.min.y, spec.mount === "wall" ? -box.min.z : -centre.z))
    .multiply(new Matrix4().makeRotationY(spec.yaw ?? 0));
}

const prepared = new Map<string, ModelPart[]>();

/**
 * The parts of a model, from its loaded scene: turned, normalised to the footprint
 * (or to `spec.size` for props that are not furniture), with each copy baked in and parts sharing
 * a material merged. Cached per key (and building look); `key` is a furniture type or a decor name.
 */
export function prepareModel(key0: string, spec: ModelSpec, scene: Object3D): ModelPart[] {
  const key = `${key0}:${lookKey()}`;
  const hit = prepared.get(key);
  if (hit) return hit;
  const meshes = meshesOf(scene);

  // Turn, then measure.
  const turn = new Matrix4().makeRotationY(spec.yaw ?? 0);
  const box = new Box3();
  const v = new Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute("position");
    const m = new Matrix4().multiplyMatrices(turn, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m));
  }
  const normalise = fitMatrix(key0, spec, box);

  // Materials: the file's own, tweaked, or a replacement; all get the room environment map.
  const materials = new Map<Material, Material>();
  /** Materials swapped for an interior surface: their parts get UVs in metres. */
  const surfaced = new Set<Material>();
  const materialOf = (src: Material): Material => {
    let m = materials.get(src);
    if (m) return m;
    const std = src as MeshStandardMaterial;
    const replaced = spec.material?.(src.name, std) ?? null;
    if (replaced) {
      // A shared interior surface: this model's copy of it carries the model's occlusion map.
      m = std.aoMap ? withOcclusion(replaced as MeshStandardMaterial, std.aoMap) : replaced;
      if ((replaced as MeshStandardMaterial).map) surfaced.add(m);
    }
    else {
      const c = std.clone();
      spec.adjust?.(src.name, c);
      if (c.aoMap) c.aoMapIntensity = aoIntensity(c);
      // Physical transmission (the clock's glass) makes three.js render the opaque scene a second
      // time, into a transmission buffer, every frame it is in view. At prop scale plain alpha
      // reads the same.
      const glass = c as MeshPhysicalMaterial;
      if (glass.isMeshPhysicalMaterial && glass.transmission > 0) {
        glass.opacity = Math.min(glass.opacity, 1 - 0.85 * glass.transmission);
        glass.transmission = 0;
        glass.transparent = true;
        glass.depthWrite = false;
      }
      onInteriorEnvMap((t) => {
        c.envMap = t;
        c.needsUpdate = true;
      });
      m = c;
    }
    materials.set(src, m);
    return m;
  };

  const copies = spec.copies ?? [{ x: 0, z: 0 }];
  const byMaterial = new Map<Material, BufferGeometry[]>();
  for (const mesh of meshes) {
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    // A file whose only UV set is the occlusion unwrap: the asset pipeline's prune moves it from
    // TEXCOORD_1 to TEXCOORD_0 (models-opt). Keep it as uv1, so a surface swapped in can lay its
    // own uv (boxUV) without moving the occlusion.
    const aoMap = (src as MeshStandardMaterial).aoMap;
    const aoOnUv0 = !!aoMap && !mesh.geometry.getAttribute("uv1") && !!mesh.geometry.getAttribute("uv");
    if (aoOnUv0) aoMap.channel = 1;
    const mat = materialOf(src);
    for (const c of copies) {
      const place = new Matrix4()
        .makeTranslation(c.x, c.y ?? 0, c.z)
        .multiply(new Matrix4().makeRotationY(c.yaw ?? 0))
        .multiply(new Matrix4().makeScale(c.scale ?? 1, c.scale ?? 1, c.scale ?? 1));
      const g = floatCopy(mesh.geometry, aoOnUv0);
      g.applyMatrix4(new Matrix4().multiplyMatrices(place, normalise).multiply(mesh.matrixWorld));
      const list = byMaterial.get(mat) ?? [];
      list.push(g.index ? g.toNonIndexed() : g);
      byMaterial.set(mat, list);
    }
  }
  // A screen mesh may wrap round the panel: only its forward-facing triangles (normal toward +z,
  // the way the model faces) show the screen; the rest join the body.
  const screenName = spec.screen ?? "Screen";
  const body = [...byMaterial.keys()].find((m) => m.name === "Body");
  for (const [material, list] of [...byMaterial]) {
    if (material.name !== screenName) continue;
    const front: BufferGeometry[] = [];
    const back: BufferGeometry[] = [];
    for (const g of list) {
      const [f, b] = splitByFacing(g);
      if (f) front.push(f);
      if (b) back.push(b);
      g.dispose();
    }
    byMaterial.set(material, front);
    if (back.length) {
      const target = body ?? material;
      byMaterial.set(target, [...(target === material ? [] : (byMaterial.get(target) ?? [])), ...back]);
    }
  }
  const parts: ModelPart[] = [];
  for (const [material, list] of byMaterial) {
    if (list.length === 0) continue;
    const merged = list.length === 1 ? list[0] : mergeGeometries(list);
    if (!merged) {
      for (const g of list) parts.push({ geometry: g, material, screen: material.name === screenName });
      continue;
    }
    if (merged !== list[0]) list.forEach((g) => g.dispose());
    if (surfaced.has(material)) boxUV(merged); // parts are non-indexed (see above)
    merged.computeBoundingSphere();
    parts.push({ geometry: merged, material, screen: material.name === screenName });
  }
  prepared.set(key, parts);
  return parts;
}

export const MODEL_TYPES = Object.keys(MODEL_SPECS) as FurnitureType[];

/**
 * The Visual_Bounds of prepared parts (they are already in the placement frame): x and z extents
 * and the height, rounded to the centimetre. Used to fill `visualBounds.ts` and, in development,
 * to check it.
 */
export function partsBounds(parts: readonly ModelPart[]): { minX: number; maxX: number; minZ: number; maxZ: number; h: number } {
  const b = new Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) b.union(p.geometry.boundingBox);
  }
  const r = (v: number) => Math.round(v * 100) / 100;
  return { minX: r(b.min.x), maxX: r(b.max.x), minZ: r(b.min.z), maxZ: r(b.max.z), h: r(b.max.y) };
}

/** Development: the bounds measured for each model type as it loads (see `__interior.dumpBounds`). */
export const measuredBounds = new Map<FurnitureType, ReturnType<typeof partsBounds>>();

/** Props that are not furniture: they block nobody and come from `decorLayout.ts`. */
export type DecorName =
  | "pendant"
  | "art_1"
  | "art_2"
  | ArtName
  | "clock"
  | "vase_1"
  | "vase_2"
  | "desk_lamp"
  | "floor_lamp"
  | "laptop"
  | "books"
  | "bust"
  | "vase_brass"
  | "plant_pot"
  | "coffee_set";

/** The laptop's finishes (it is a product, not the room). */
const LAPTOP = {
  aluminium: new Color("#b9bcc0"),
  trackpad: new Color("#c4c7cb"),
  bezel: new Color("#060607"),
  keys: new Color("#141517"),
  well: new Color("#1d1e21"),
};

/**
 * Where each frame's picture sits in its file's unwrap (glTF UVs, v down): art_1 is the portrait
 * frame, art_2 the landscape one. Measured from the `*_artwork` quads of the Poly Haven models.
 */
const ART_WINDOW = {
  art_1: { u0: 0.165, u1: 0.835, v0: 0.002, v1: 0.998 },
  art_2: { u0: 0.007, u1: 0.993, v0: 0.223, v1: 0.801 },
} as const;

const artTextures = new Map<string, Texture>();
/** A photo's texture, stretched over its frame's picture window (one per photo; each photo hangs in one frame shape). */
function artTexture(frame: keyof typeof ART_WINDOW, photo: string): Texture {
  const key = `${frame}:${photo}`;
  let t = artTextures.get(key);
  if (t) return t;
  t = interiorTexture(`${base}textures/interior/art_${photo}_diff.webp`, true);
  // Interior textures sample as flipped images (t = 1 at the top); the unwrap's v runs down.
  const { u0, u1, v0, v1 } = ART_WINDOW[frame];
  t.repeat.set(1 / (u1 - u0), -1 / (v1 - v0));
  t.offset.set(-u0 / (u1 - u0), 1 + v0 / (v1 - v0));
  t.anisotropy = 4;
  artTextures.set(key, t);
  return t;
}

/**
 * A frame with a photograph: the picture takes the photo as a satin print (no canvas relief), and
 * the glass becomes a faint clear sheet. The files' glass reads its colour and opacity from the
 * frame's texture alpha, which the KTX2 copies do not keep, so it covered the picture in black.
 */
function artSpec(frame: keyof typeof ART_WINDOW, photo: string): ModelSpec {
  return {
    file: frame,
    ...(frame === "art_1" ? { fit: "height", size: { h: 1.3 } } : { fit: "width", size: { w: 1.6 } }),
    mount: "wall",
    adjust: (name, m) => {
      if (name.endsWith("_artwork")) {
        m.map = artTexture(frame, photo);
        m.color.set("#ffffff");
        m.normalMap = null;
        m.metalnessMap = null;
        m.roughnessMap = null;
        m.metalness = 0;
        m.roughness = 0.55;
      } else if (name.endsWith("_glass")) {
        m.map = null;
        m.normalMap = null;
        m.metalnessMap = null;
        m.roughnessMap = null;
        m.color.set("#ffffff");
        m.metalness = 0;
        m.roughness = 0.06;
        m.transparent = true;
        m.opacity = 0.07;
        m.depthWrite = false;
      }
    },
  };
}

export const DECOR_SPECS: Record<DecorName, ModelSpec> = {
  pendant: {
    file: "pendant",
    fit: "height",
    size: { h: 0.62 },
    // The globe glows warm; the cord and the cap stay as they are.
    material: (name, m) => {
      if (!name.includes("glass") && !name.includes("globe")) return null;
      const c = m.clone();
      c.emissive.copy(paletteFor().lamp);
      c.emissiveIntensity = name.includes("glass") ? 1.6 : 0.9;
      c.toneMapped = false;
      return c;
    },
  },
  // Wall pieces hang from their back face (`mount`): placed on a wall's surface, they sit proud of it.
  // The frames show photographs (artPhotos.ts); a bare art_1 or art_2 takes the first of its set.
  art_1: artSpec("art_1", PORTRAIT_PHOTOS[0]),
  art_2: artSpec("art_2", LANDSCAPE_PHOTOS[0]),
  ...(Object.fromEntries([
    ...PORTRAIT_PHOTOS.map((p) => [`art_1_${p}`, artSpec("art_1", p)]),
    ...LANDSCAPE_PHOTOS.map((p) => [`art_2_${p}`, artSpec("art_2", p)]),
  ]) as Record<ArtName, ModelSpec>),
  clock: { file: "clock", fit: "width", size: { w: 0.45 }, mount: "wall" },
  // The scanned ceramic vases were terracotta; they take the plant urns' white ceramic.
  vase_1: { file: "vase_1", fit: "height", size: { h: 0.42 }, material: whiteCeramic },
  vase_2: { file: "vase_2", fit: "height", size: { h: 0.5 }, material: whiteCeramic },
  desk_lamp: { file: "desk_lamp", fit: "height", size: { h: 0.55 } },
  floor_lamp: {
    file: "floor_lamp",
    fit: "height",
    size: { h: 1.45 },
    material: (name, m) => {
      if (name !== "Interior_lamp" && name !== "Glass") return null;
      const c = m.clone();
      c.emissive.copy(paletteFor().lamp);
      c.emissiveIntensity = name === "Glass" ? 0.9 : 1.4;
      c.toneMapped = false;
      return c;
    },
  },
  books: { file: "books", fit: "width", size: { w: 0.34 } },
  bust: { file: "bust", fit: "height", size: { h: 0.42 } },
  vase_brass: { file: "vase_brass", fit: "height", size: { h: 0.38 } },
  plant_pot: { file: "plant_pot", fit: "height", size: { h: 0.32 } },
  // Built by scripts/agents/build_laptop.py: open about 110°, the keyboard toward +z and the
  // display facing +z, so the person sits on +z. Aluminium body and trackpad, satin black keys in
  // a black well, a gloss black bezel; the office draws its screen on `Screen`.
  // The Meeting floor's coffee point (built by web/scripts/agents/build_coffee_set.py): an espresso
  // machine, a grinder, an oak tray of cups and a milk jug.
  coffee_set: {
    file: "coffee_set",
    fit: "width",
    size: { w: 0.86 },
    material: (name, _m) => {
      const p = paletteFor();
      if (name === "Steel") return solidSurface("metal", p.doorLeaf);
      if (name === "Dark") return solidSurface("powder", p.monitor);
      if (name === "Ceramic") return whiteCeramic(name, _m);
      if (name === "Wood") return surfaceMaterial("oak");
      if (name === "Glass") return surfaceMaterial("glass");
      return null;
    },
  },
  laptop: {
    file: "laptop",
    fit: "width",
    size: { w: 0.32 },
    screen: "Screen",
    material: (name, _m) => {
      if (name === "Screen") return null;
      if (name === "Body") return solidSurface("metal", LAPTOP.aluminium);
      if (name === "Trackpad") return solidSurface("metal", LAPTOP.trackpad);
      if (name === "Bezel") return solidSurface("lacquer", LAPTOP.bezel);
      if (name === "Keys") return solidSurface("powder", LAPTOP.keys);
      return solidSurface("powder", LAPTOP.well);
    },
  },
};
