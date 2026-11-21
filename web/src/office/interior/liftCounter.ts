// The lift's floor indicator: one canvas per theme, drawn like a lit segment display (glowing
// digits and a direction arrow on black glass) and shown on the in-world display panels that
// liftCabin.ts builds (over the doors and on the hall station outside, over the doors, on the back
// wall and on the operating panel inside). They are ordinary depth-tested meshes, so the player and the walls hide them.
//
// Every floor's lift shows the same counter, so all of them share the theme's texture; whichever
// Lift sees a new value first redraws it. No React; three.js and the DOM canvas only.

import { CanvasTexture, Color, MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../shared/brand";
import { paletteFor } from "./palette";
import { levelMark } from "./specialFloors";
import type { Theme } from "./themes";

/** Canvas size. The display panels have the same 2:1 aspect, so the digits are not stretched. */
export const COUNTER_W = 256;
export const COUNTER_H = 128;

/** The arrow the indicator shows: the ride's direction (1 up, -1 down) while riding, else 0. */
export const counterArrow = (direction: number, riding: boolean): number => (riding ? Math.sign(direction) : 0);

/** Lit digits: the brand yellow by day, the pumpkin lamp colour at Halloween. */
function digitColor(theme: Theme): string {
  return theme === "halloween" ? `#${paletteFor(theme).lamp.getHexString()}` : brand.yellow;
}

type Entry = { canvas: HTMLCanvasElement | null; texture: CanvasTexture | null; material: MeshBasicMaterial; counter: number; arrow: number };
const entries = new Map<Theme, Entry>();

function entryFor(theme: Theme): Entry {
  let e = entries.get(theme);
  if (e) return e;
  const canvas = typeof document === "undefined" ? null : document.createElement("canvas");
  let texture: CanvasTexture | null = null;
  if (canvas) {
    canvas.width = COUNTER_W;
    canvas.height = COUNTER_H;
    texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
  }
  // Unlit and not tone mapped, like the cabin's other lit parts: it reads the same in any light.
  const material = new MeshBasicMaterial({ map: texture, color: texture ? new Color(1, 1, 1) : new Color("#0b0a0d"), toneMapped: false });
  e = { canvas, texture, material, counter: NaN, arrow: NaN };
  entries.set(theme, e);
  return e;
}

/** The material of the indicator panels in a theme. One per theme, kept for the session. */
export function counterMaterial(theme: Theme): MeshBasicMaterial {
  return entryFor(theme).material;
}

function draw(ctx: CanvasRenderingContext2D, theme: Theme, counter: number, arrow: number) {
  const w = COUNTER_W;
  const h = COUNTER_H;
  // Black glass with a faint inner rim.
  ctx.fillStyle = "#0b0a0d";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  const lit = digitColor(theme);
  ctx.fillStyle = lit;
  ctx.shadowColor = lit;
  ctx.shadowBlur = 14;
  // The floor, centred; pushed right when the arrow is shown. The special floors show a word
  // ("CEO", "Amenity"), shrunk to fit the glass.
  const text = levelMark(counter);
  const room = (arrow !== 0 ? 0.62 : 0.86) * w;
  let size = Math.round(h * 0.72);
  const face = (px: number) => `800 ${px}px ui-rounded, "SF Pro Rounded", -apple-system, system-ui, sans-serif`;
  ctx.font = face(size);
  const wide = ctx.measureText(text).width;
  if (wide > room) {
    size = Math.max(Math.floor((size * room) / wide), Math.round(h * 0.3));
    ctx.font = face(size);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, arrow !== 0 ? w * 0.6 : w / 2, h * 0.54);
  if (arrow !== 0) {
    // A solid triangle on the left, pointing the way the cabin moves.
    const cx = w * 0.2;
    const cy = h / 2;
    const s = h * 0.22;
    ctx.beginPath();
    if (arrow > 0) {
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + s, cy + s * 0.75);
      ctx.lineTo(cx - s, cy + s * 0.75);
    } else {
      ctx.moveTo(cx, cy + s);
      ctx.lineTo(cx + s, cy - s * 0.75);
      ctx.lineTo(cx - s, cy - s * 0.75);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

/**
 * Shows `counter` and `arrow` (see `counterArrow`) on the theme's indicator. Called every frame:
 * redraws only when either changed, and returns whether it did.
 */
export function showCounter(theme: Theme, counter: number, arrow: number): boolean {
  const e = entryFor(theme);
  if (counter === e.counter && arrow === e.arrow) return false;
  e.counter = counter;
  e.arrow = arrow;
  const ctx = e.canvas?.getContext("2d");
  if (ctx && e.texture) {
    draw(ctx, theme, counter, arrow);
    e.texture.needsUpdate = true;
  }
  return true;
}
