// The name on a camera disc: written along the inside of its bottom edge, over the video, on a soft
// dark band so it reads on any picture. One square canvas per name, drawn once (and again when the
// bundled font arrives), kept for the session. Pure apart from the canvas it is given.

export const NAME_CANVAS = 512;

/** Where the letters sit, as shares of the canvas's half size. */
export const NAME_ARC = { baseline: 0.81, size: 0.165, bandFrom: 0.5 } as const;

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';

/** Angles (radians, canvas frame: 0 along +x, y down) for each character's centre along the bottom arc, centred at the bottom. */
export function arcLayout(widths: readonly number[], radius: number, tracking = 0): number[] {
  const total = widths.reduce((a, w) => a + w, 0) + tracking * Math.max(0, widths.length - 1);
  // Left to right along the bottom: the angle falls from past the bottom to before it.
  let at = Math.PI / 2 + total / radius / 2;
  return widths.map((w) => {
    const mid = at - w / radius / 2;
    at -= (w + tracking) / radius;
    return mid;
  });
}

/** Trims a name so it fits a share of the arc. */
export function fitName(name: string, measure: (s: string) => number, maxWidth: number): string {
  if (measure(name) <= maxWidth) return name;
  let s = name;
  while (s.length > 1 && measure(`${s}…`) > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Draws the band and the name on a transparent square canvas. */
export function drawDiscName(ctx: CanvasRenderingContext2D, name: string, size = NAME_CANVAS): void {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  // The band: a dark wash rising from the bottom edge, inside the circle only.
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.clip();
  const band = ctx.createLinearGradient(0, c * (1 + NAME_ARC.bandFrom), 0, size);
  band.addColorStop(0, "rgba(10, 8, 20, 0)");
  band.addColorStop(0.55, "rgba(10, 8, 20, 0.34)");
  band.addColorStop(1, "rgba(10, 8, 20, 0.62)");
  ctx.fillStyle = band;
  ctx.fillRect(0, c * (1 + NAME_ARC.bandFrom), size, size);
  ctx.restore();

  const px = Math.round(c * NAME_ARC.size);
  ctx.font = `600 ${px}px ${FONT}`;
  const r = c * NAME_ARC.baseline;
  // At most a third of the circle's way round.
  const text = fitName(name, (s) => ctx.measureText(s).width, r * (Math.PI * 0.62));
  const chars = Array.from(text);
  const tracking = px * 0.03;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const angles = arcLayout(widths, r, tracking);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = px * 0.18;
  ctx.shadowOffsetY = px * 0.04;
  chars.forEach((ch, i) => {
    const a = angles[i];
    ctx.save();
    ctx.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
    ctx.rotate(a - Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
}
