// The frame on screen with a drawing over it, as the picture a drawn note carries: what the user
// saw and circled is what the maker gets.

import type { Marks } from "../types";

const MAX_WIDTH = 1280;

/** A PNG data URL of the paused frame in `box` (its video or canvas) with the strokes drawn in the
 * accent colour, or undefined when the frame cannot be read. */
export function frameWithMarks(box: HTMLElement | null, marks: Marks, maxWidth = MAX_WIDTH): string | undefined {
  const media = box?.querySelector<HTMLVideoElement | HTMLCanvasElement>("video.med-screen-media, canvas.med-screen-media");
  if (!media) return undefined;
  const w = media instanceof HTMLVideoElement ? media.videoWidth : media.width;
  const h = media instanceof HTMLVideoElement ? media.videoHeight : media.height;
  if (!w || !h) return undefined;
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  try {
    ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
    const accent = getComputedStyle(box!).getPropertyValue("--pf-accent").trim() || "#7717ef";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const [color, width] of [
      ["rgba(255,255,255,0.9)", Math.max(6, canvas.width / 160)],
      [accent, Math.max(3.5, canvas.width / 280)],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      for (const stroke of marks) {
        ctx.beginPath();
        stroke.forEach(([x, y], i) => (i ? ctx.lineTo(x * canvas.width, y * canvas.height) : ctx.moveTo(x * canvas.width, y * canvas.height)));
        ctx.stroke();
      }
    }
    return canvas.toDataURL("image/png");
  } catch {
    // A frame from another origin cannot be read back.
    return undefined;
  }
}
