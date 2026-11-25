// The built-in demo's media, made in the page so the demo needs no files: posters as SVG, and a short
// video drawn frame by frame on a canvas (with the render report that describes it).

import { brand } from "../../shared/brand";
import type { RenderReport } from "./types";

export const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const SKIES: [string, string, string, string][] = [
  [brand.blue, "#f4f9ff", brand.purple, brand.yellow],
  ["#9e8cff", "#f6f4ff", brand.blue, "#ff9f1a"],
  ["#ffab52", "#ffecd2", "#7717ef", brand.white],
  ["#1c1640", "#4a3aa8", "#ff8a1f", "#f6f2ff"],
  ["#2fbf71", "#efff9c", brand.purple, brand.yellow],
];

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const escapeXml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c);

/** A small landscape picture for a brief, as a data URL (the old demo pictures). */
export function demoPicture(seedText: string): string {
  const h = hash(seedText);
  const [top, bottom, hill, sun] = SKIES[h % SKIES.length];
  const sx = 60 + (h % 140);
  const sy = 40 + ((h >> 8) % 50);
  const wave = (k: number) => {
    const base = 150 + k * 22;
    const amp = 8 + ((h >> (k * 5)) % 14);
    return `M0 ${base} Q 64 ${base - amp} 128 ${base} T 256 ${base} V256 H0Z`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="256" height="256" fill="url(#s)"/><circle cx="${sx}" cy="${sy}" r="${18 + (h % 16)}" fill="${sun}"/>${[0, 1, 2].map((k) => `<path d="${wave(k)}" fill="${hill}" opacity="${0.55 + k * 0.2}"/>`).join("")}</svg>`;
  return svgUrl(svg);
}

/** A poster of the given size: the landscape, a headline and a small line, as a data URL. */
export function demoPoster(seedText: string, title: string, width: number, height: number): string {
  const h = hash(seedText);
  const [top, bottom, hill, sun] = SKIES[h % SKIES.length];
  const w = width;
  const ht = height;
  const unit = Math.min(w, ht) / 100;
  // The headline on two short lines, as a poster would set it.
  const words = title.replace(/[:,.].*$/, "").split(/\s+/).slice(0, 6);
  const lines = [words.slice(0, 3).join(" "), words.slice(3).join(" ")].filter(Boolean);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}" viewBox="0 0 ${w} ${ht}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="${w}" height="${ht}" fill="url(#s)"/><circle cx="${w * 0.72}" cy="${ht * 0.3}" r="${unit * 14}" fill="${sun}"/><path d="M0 ${ht * 0.72} Q ${w * 0.25} ${ht * 0.62} ${w * 0.5} ${ht * 0.72} T ${w} ${ht * 0.7} V${ht} H0Z" fill="${hill}"/><text x="${w * 0.08}" y="${ht * 0.16}" font-family="-apple-system, Helvetica, Arial, sans-serif" font-weight="700" font-size="${unit * 9}" fill="${brand.ink}">${lines.map((l, i) => `<tspan x="${w * 0.08}" dy="${i ? unit * 10 : 0}">${escapeXml(l)}</tspan>`).join("")}</text><text x="${w * 0.08}" y="${ht * 0.16 + unit * (lines.length * 10 - 1)}" font-family="-apple-system, Helvetica, Arial, sans-serif" font-size="${unit * 4}" fill="${brand.ink}" opacity="0.7">Spring launch · polly.app</text><rect x="${w * 0.08}" y="${ht * 0.86}" width="${unit * 30}" height="${unit * 8}" rx="${unit * 2}" fill="${brand.purple}"/><text x="${w * 0.08 + unit * 15}" y="${ht * 0.86 + unit * 5.4}" text-anchor="middle" font-family="-apple-system, Helvetica, Arial, sans-serif" font-weight="600" font-size="${unit * 3.6}" fill="#fff">Try it free</text></svg>`;
  return svgUrl(svg);
}

// --- Video --------------------------------------------------------------------------------------

/** The demo video's size and scenes: a title card, the product, an end card. */
export function demoVideoReport(_seedText: string, seconds = 8): RenderReport {
  const third = seconds / 3;
  const r = (v: number) => Math.round(v * 100) / 100;
  const el = (id: string, label: string, from: number, to: number, tag: string, track: number, box: [number, number, number, number]) => ({ id, label, from: r(from), to: r(to), tag, track, box });
  const scenes = [
    { id: "scene-title", from: 0, to: third, title: "Title card", elements: [el("title", "Title", 0, third, "h1", 1, [0.1, 0.36, 0.8, 0.16]), el("subtitle", "Subtitle", 0.4, third, "p", 2, [0.1, 0.54, 0.6, 0.07])] },
    { id: "scene-product", from: third, to: third * 2, title: "The product", elements: [el("phone", "Phone screen", third, third * 2, "video", 1, [0.36, 0.12, 0.28, 0.78]), el("caption", "Caption", third + 0.5, third * 2, "p", 2, [0.06, 0.8, 0.28, 0.08])] },
    { id: "scene-end", from: third * 2, to: seconds, title: "End card", elements: [el("logo", "Logo", third * 2, seconds, "img", 1, [0.42, 0.3, 0.16, 0.24]), el("cta", "Call to action", third * 2 + 0.6, seconds, "a", 2, [0.35, 0.62, 0.3, 0.1])] },
  ];
  return {
    width: 1280,
    height: 720,
    duration: seconds,
    fps: 30,
    scenes,
    elements: [
      ...scenes.map((s) => ({ id: s.id, label: s.title, from: r(s.from), to: r(s.to), tag: "section", track: 0, scene: true })),
      ...scenes.flatMap((s) => s.elements.map(({ box: _box, ...e }) => ({ ...e, scene: false }))),
      { id: "music", label: "Music", from: 0, to: seconds, tag: "audio", track: 3, scene: false },
    ],
    checks: [{ code: "safe_area", why: "The caption sits close to the bottom edge, outside the title-safe area.", hint: "Move it up by about 40 px.", severity: "warning", element: "caption", at: r(third + 1) }],
  };
}

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3);

/** Draws the demo video's frame at time `t` (seconds) into a canvas of any size. */
export function drawDemoFrame(ctx: CanvasRenderingContext2D, seedText: string, title: string, t: number, report: RenderReport) {
  const { width: w, height: h } = ctx.canvas;
  const [top, bottom, hill, sun] = SKIES[hash(seedText) % SKIES.length];
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, top);
  sky.addColorStop(1, bottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const scene = report.scenes.findIndex((s) => t >= s.from && t < s.to);
  const s = report.scenes[scene < 0 ? report.scenes.length - 1 : scene];
  const local = (t - s.from) / Math.max(0.001, s.to - s.from);
  const u = h / 100;
  ctx.fillStyle = hill;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.78);
  for (let x = 0; x <= w; x += w / 24) ctx.lineTo(x, h * 0.78 + Math.sin(x / w * 6 + t * 1.2) * u * 2.2);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.fill();
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(w * (0.75 - t * 0.01), h * (0.24 + Math.sin(t) * 0.01), u * 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = "alphabetic";
  const font = (weight: number, size: number) => `${weight} ${size}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
  if (scene <= 0) {
    const a = ease(local * 3);
    ctx.globalAlpha = a;
    ctx.fillStyle = brand.ink;
    ctx.font = font(700, u * 11);
    ctx.fillText(title.split(/\s+/).slice(0, 4).join(" "), w * 0.1, h * 0.5 + (1 - a) * u * 4);
    ctx.font = font(400, u * 5);
    ctx.globalAlpha = ease(local * 3 - 0.6);
    ctx.fillText("Made in the Media Studio", w * 0.1, h * 0.6);
  } else if (scene === 1) {
    const a = ease(local * 2.5);
    const pw = w * 0.28;
    const ph = h * 0.78;
    const px = w * 0.36;
    const py = h * 0.12 + (1 - a) * h * 0.2;
    ctx.globalAlpha = a;
    ctx.fillStyle = brand.ink;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, u * 4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(px + u, py + u, pw - 2 * u, ph - 2 * u, u * 3);
    ctx.fill();
    ctx.fillStyle = brand.purple;
    for (let i = 0; i < 4; i++) {
      const rowA = ease(local * 4 - i * 0.4);
      ctx.globalAlpha = a * rowA;
      ctx.beginPath();
      ctx.roundRect(px + 3 * u, py + 8 * u + i * 12 * u, (pw - 6 * u) * (0.5 + 0.5 * rowA), 8 * u, u * 2);
      ctx.fill();
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = brand.ink;
    ctx.font = font(600, u * 4.2);
    ctx.fillText("Everything in one place", w * 0.06, h * 0.86);
  } else {
    const a = ease(local * 3);
    ctx.globalAlpha = a;
    ctx.fillStyle = brand.purple;
    ctx.beginPath();
    ctx.roundRect(w * 0.42, h * 0.3, w * 0.16, h * 0.24, u * 4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = font(700, u * 12);
    ctx.textAlign = "center";
    ctx.fillText("P", w * 0.5, h * 0.47);
    ctx.fillStyle = brand.ink;
    ctx.font = font(600, u * 5);
    ctx.fillText("Try it free today", w * 0.5, h * 0.69);
    ctx.textAlign = "left";
  }
  ctx.globalAlpha = 1;
}

/** A still of the demo video at a moment, as a PNG data URL (covers and note stills). */
export function demoFrameStill(seedText: string, title: string, t: number, report: RenderReport, width = 480): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round((width * report.height) / report.width);
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  drawDemoFrame(ctx, seedText, title, t, report);
  return canvas.toDataURL("image/png");
}
