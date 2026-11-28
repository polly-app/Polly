// What a camera disc shows besides the video (CameraDisc.tsx): the person's initials on their
// colour while their camera is off (or its picture has not come yet), and the two round marks
// under the disc, over the head, for their mic and their camera, the way a meeting app shows them
// under each tile. Canvas textures drawn once and kept for the session; MeshBasicMaterial only, so
// no new shader program (a map, and a transparent map, as the face and the name already use).

import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';
const FACE_CANVAS = 256;
const BADGE_CANVAS = 128;

/** The badge's fill: a dark glass round while on, the error red with a slash while off. */
export const BADGE_ON = "rgba(24, 26, 36, 0.86)";
export const BADGE_OFF = "#d64541";

/** A name's initials: first and last word's ("Mia Chen" → "MC"), one letter for one word ("Mia" → "M"). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = Array.from(words[0]);
  if (words.length === 1) return first[0].toUpperCase();
  return (first[0] + Array.from(words[words.length - 1])[0]).toUpperCase();
}

// The glyphs, as SVG paths on a 24 x 24 grid (the HUD's icons).
const MIC = "M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3Z M6.5 11a5.5 5.5 0 0 0 11 0 M12 16.5v3.5";
const CAM = "M3.5 7.5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z M15.5 11l5-3v8l-5-3";
const SLASH = "M4 4l16 16";

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const paint = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    draw(ctx);
    texture.needsUpdate = true;
  };
  paint();
  void document.fonts?.ready.then(paint, () => {});
  return texture;
}

const badges = new Map<string, MeshBasicMaterial>();

/** The round mark for a mic or a camera, on or off. Shared by every disc. */
export function badgeMaterial(kind: "mic" | "cam", on: boolean): MeshBasicMaterial {
  const key = `${kind}:${on}`;
  let m = badges.get(key);
  if (!m) {
    const texture = canvasTexture(BADGE_CANVAS, (ctx) => {
      const c = BADGE_CANVAS / 2;
      ctx.beginPath();
      ctx.arc(c, c, c - 3, 0, Math.PI * 2);
      ctx.fillStyle = on ? BADGE_ON : BADGE_OFF;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.stroke();
      ctx.save();
      const k = (BADGE_CANVAS * 0.56) / 24;
      ctx.translate(c - 12 * k, c - 12 * k);
      ctx.scale(k, k);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(new Path2D(kind === "mic" ? MIC : CAM));
      if (!on) {
        ctx.lineWidth = 2.4;
        ctx.stroke(new Path2D(SLASH));
      }
      ctx.restore();
    });
    m = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    badges.set(key, m);
  }
  return m;
}

const faces = new Map<string, MeshBasicMaterial>();

/** The face while the camera is off: the person's colour, their initials large. One per person. */
export function placeholderMaterial(name: string, colour: string): MeshBasicMaterial {
  const key = `${colour}|${name}`;
  let m = faces.get(key);
  if (!m) {
    const texture = canvasTexture(FACE_CANVAS, (ctx) => {
      const s = FACE_CANVAS;
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, s, s);
      // A soft darker wash toward the bottom, so the name along the edge reads.
      const g = ctx.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, "rgba(255, 255, 255, 0.10)");
      g.addColorStop(1, "rgba(10, 8, 20, 0.28)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 ${Math.round(s * 0.3)}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initialsOf(name), s / 2, s * 0.45);
    });
    m = new MeshBasicMaterial({ map: texture, toneMapped: false });
    faces.set(key, m);
  }
  return m;
}
