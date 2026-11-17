// Shapes for the iPad: rounded rectangles with circular corners (so they match CSS
// border-radius exactly), the extruded aluminium body, and the glass bezel ring.

import { ExtrudeGeometry, Path, Shape, ShapeGeometry, type BufferGeometry } from "three";

/** Bezel width and body thickness, metres (close to an 11-inch iPad Air). */
export const BEZEL = 0.0062;
export const THICKNESS = 0.0062;
const BEVEL = 0.0017;

function roundedRect<T extends Path>(p: T, w: number, h: number, r: number): T {
  const x = -w / 2;
  const y = -h / 2;
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  p.lineTo(x + w, y + h - r);
  p.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  p.lineTo(x + r, y + h);
  p.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(x, y + r);
  p.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}

export type DeviceGeometry = {
  body: BufferGeometry;
  bezel: BufferGeometry;
  screen: BufferGeometry;
  outerW: number;
  outerH: number;
  dispose(): void;
};

/**
 * Builds the body around a screen of `w` x `h` metres with corner radius `r`. `inset` pulls the
 * screen opening in (one CSS pixel), so the opening never shows past the DOM screen's corners.
 */
export function buildDevice(w: number, h: number, r: number, inset: number): DeviceGeometry {
  const outerW = w + 2 * BEZEL;
  const outerH = h + 2 * BEZEL;
  const outerR = r + BEZEL * 1.05;

  const bodyShape = roundedRect(new Shape(), outerW - 2 * BEVEL, outerH - 2 * BEVEL, outerR - BEVEL);
  const core = THICKNESS - 2 * BEVEL;
  const body = new ExtrudeGeometry(bodyShape, { depth: core, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 6, curveSegments: 28 });
  // Front of the aluminium just behind the glass.
  body.translate(0, 0, -0.00025 - (core + BEVEL));

  const sw = w - 2 * inset;
  const sh = h - 2 * inset;
  const sr = Math.max(0, r - inset);
  // Inset from the aluminium, so a thin bright metal rim shows around the glass.
  const ring = roundedRect(new Shape(), outerW - 0.0022, outerH - 0.0022, outerR - 0.0011);
  ring.holes.push(roundedRect(new Path(), sw, sh, sr));
  const bezel = new ShapeGeometry(ring, 28);

  const screen = new ShapeGeometry(roundedRect(new Shape(), sw, sh, sr), 28);

  return {
    body,
    bezel,
    screen,
    outerW,
    outerH,
    dispose() {
      body.dispose();
      bezel.dispose();
      screen.dispose();
    },
  };
}
