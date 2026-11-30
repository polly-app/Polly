// Materials of the shell (walls, ceiling, Core cladding, glass), built on first use
// and kept for the session. All of them take the interior environment map, so the plaster, the
// ceiling and the glass are lit by the soft room light from every side, not only by the two
// lights (a downward-facing ceiling otherwise shows the outdoor ground colour).

import { lookKey } from "./building";
import { CanvasTexture, Color, DoubleSide, FrontSide, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import { mulberry32 } from "../world/noise";
import { paletteFor } from "./palette";
import { onInteriorEnvMap, surfaceMaterial, textureUrl, tilingTexture } from "./surfaces";

export type ShellMaterial =
  | "plaster"
  | "ceiling"
  | "soffit"
  | "ceilingDark"
  | "soffitDark"
  | "slats"
  | "dark"
  | "bronze"
  | "glass"
  | "frost"
  | "glow"
  | "column"
  | "accentMeeting"
  | "accentKitchen"
  | "accentLobby"
  | "display";

/** Every shell material, for the prewarm. */
export const SHELL_MATERIALS: readonly ShellMaterial[] = [
  "plaster",
  "ceiling",
  "soffit",
  "ceilingDark",
  "soffitDark",
  "slats",
  "dark",
  "bronze",
  "glass",
  "frost",
  "glow",
  "column",
  "accentMeeting",
  "accentKitchen",
  "accentLobby",
  "display",
];

/** Metres covered by one repeat of the ceiling tile texture (4 x 4 tiles of 600 mm). */
const CEILING_TILE_M = 2.4;

function ceilingTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const res = 512;
  const canvas = document.createElement("canvas");
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const base = paletteFor().ceiling;
    const css = (c: Color) => `#${c.getHexString()}`;
    const rand = mulberry32(61);
    const n = 4;
    const s = res / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        // Each tile a hair different, so the ceiling does not look printed.
        ctx.fillStyle = css(base.clone().multiplyScalar(0.985 + rand() * 0.02));
        ctx.fillRect(i * s, j * s, s, s);
      }
    // Fine perforation of an acoustic tile.
    ctx.fillStyle = css(base.clone().multiplyScalar(0.9));
    ctx.globalAlpha = 0.35;
    for (let k = 0; k < 7000; k++) ctx.fillRect(rand() * res, rand() * res, 1, 1);
    ctx.globalAlpha = 1;
    // The grid: a slim recessed T-bar between tiles.
    ctx.fillStyle = css(base.clone().multiplyScalar(0.78));
    for (let k = 0; k <= n; k++) {
      ctx.fillRect(k * s - 1.5, 0, 3, res);
      ctx.fillRect(0, k * s - 1.5, res, 3);
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.repeat.set(1 / CEILING_TILE_M, 1 / CEILING_TILE_M);
  t.anisotropy = 8;
  return t;
}

const cache = new Map<string, MeshStandardMaterial | MeshBasicMaterial>();

function withEnv(m: MeshStandardMaterial): MeshStandardMaterial {
  onInteriorEnvMap((t) => {
    m.envMap = t;
    m.needsUpdate = true;
  });
  return m;
}

function build(kind: ShellMaterial): MeshStandardMaterial | MeshBasicMaterial {
  const p = paletteFor();
  switch (kind) {
    case "plaster":
    case "column":
    case "accentMeeting":
    case "accentKitchen":
    case "accentLobby": {
      // Feature walls are the same matte plaster (the same shader program), painted.
      const color = kind === "plaster" ? p.core : kind === "column" ? p.wall : p[kind];
      const m = new MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, envMapIntensity: 0.55 });
      m.normalMap = tilingTexture(textureUrl("plaster_grey_04", "nor"), 2.5, false);
      if (m.normalMap) m.normalScale.set(0.35, 0.35);
      return withEnv(m);
    }
    case "ceiling": {
      const m = new MeshStandardMaterial({ color: 0xffffff, map: ceilingTexture(), roughness: 0.95, metalness: 0, envMapIntensity: 0.6 });
      // Light bounced up from the floor and the desks: the ceiling never goes grey or green.
      m.emissive.copy(p.ceiling).multiplyScalar(0.22);
      if (m.map) m.emissiveMap = m.map;
      return withEnv(m);
    }
    case "ceilingDark":
    case "soffitDark": {
      // The Game Room: a charcoal acoustic ceiling, matte, a hint of the room's warm light on it.
      const m = new MeshStandardMaterial({ color: new Color("#2a2a30"), roughness: 0.97, metalness: 0, envMapIntensity: 0.4, side: kind === "soffitDark" ? DoubleSide : FrontSide });
      m.normalMap = tilingTexture(textureUrl("plaster_grey_04", "nor"), 2.5, false);
      if (m.normalMap) m.normalScale.set(0.25, 0.25);
      return withEnv(m);
    }
    case "soffit": {
      const m = new MeshStandardMaterial({ color: p.ceiling, roughness: 0.9, metalness: 0, envMapIntensity: 0.6, side: DoubleSide });
      m.emissive.copy(p.ceiling).multiplyScalar(0.2);
      return withEnv(m);
    }
    case "slats":
      return surfaceMaterial("oak");
    case "dark":
      return withEnv(new MeshStandardMaterial({ color: p.panelDark, roughness: 0.85, metalness: 0, envMapIntensity: 0.3 }));
    case "display":
      // A wall display, switched off: black glass that mirrors the room.
      return withEnv(new MeshStandardMaterial({ color: p.screenOff, roughness: 0.2, metalness: 0, envMapIntensity: 0.6 }));
    case "bronze":
      return withEnv(new MeshStandardMaterial({ color: p.bronze, roughness: 0.35, metalness: 0.85, envMapIntensity: 1.0 }));
    case "glass":
      // Clear glass: mostly reflection, no transmission pass. Drawn after the opaque pass.
      return withEnv(
        new MeshStandardMaterial({ color: p.glass, transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.4, depthWrite: false }),
      );
    case "frost":
      return withEnv(new MeshStandardMaterial({ color: p.frost, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0, depthWrite: false }));
    case "glow":
      return new MeshBasicMaterial({ color: p.lamp, toneMapped: false });
  }
}

/** The shell material of a kind. One per kind, kept for the session. */
export function shellMaterial(kind: ShellMaterial): MeshStandardMaterial | MeshBasicMaterial {
  const key = `${lookKey()}:${kind}`;
  let m = cache.get(key);
  if (!m) {
    m = build(kind);
    cache.set(key, m);
  }
  return m;
}
