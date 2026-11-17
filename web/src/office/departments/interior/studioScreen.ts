// What a department's wall screen shows, and how it is drawn. Pure apart from the canvas it is
// given: the summary is worked out from the store's data, and `screenKey` changes only when what
// the screen shows changes, so the texture is redrawn on change and never per frame.

import { departmentParts, type DepartmentsData, waitingCount } from "../departmentState";
import { latestOf } from "../latest";
import type { Item } from "../types";

export type ScreenSummary = {
  name: string;
  /** The newest results, newest first (at most 6). */
  items: Item[];
  waiting: number;
  making: number;
  /** One line about the newest job. */
  brief: string;
};

export function screenSummary(data: DepartmentsData, deptId: string): ScreenSummary | null {
  const dept = data.departments[deptId];
  if (!dept) return null;
  const { jobs, items } = departmentParts(data, deptId);
  const newest = latestOf(items).sort((a, b) => b.updatedAt - a.updatedAt);
  const lastJob = [...jobs].sort((a, b) => b.createdAt - a.createdAt)[0];
  return {
    name: dept.name,
    items: newest.slice(0, 6),
    waiting: waitingCount(data, deptId),
    making: newest.filter((i) => i.state === "making").length + jobs.filter((j) => j.status === "making").reduce((n, j) => n + Math.max(0, j.count - items.filter((i) => i.jobId === j.id && i.version === 1).length), 0),
    brief: lastJob?.brief ?? "",
  };
}

export const screenKey = (s: ScreenSummary | null): string =>
  s ? JSON.stringify([s.name, s.waiting, s.making, s.brief, s.items.map((i) => [i.id, i.state, i.file])]) : "";

export const SCREEN_W = 1600;
export const SCREEN_H = 900;

export type ScreenColours = { background: string; panel: string; text: string; muted: string; accent: string; good: string; warn: string };

const STATE: Record<Item["state"], string> = {
  making: "Making…",
  review: "For review",
  approved: "Approved",
  commented: "Sent back",
  redo: "Sent back",
  failed: "Failed",
};

const DISPLAY = '"Anton", Impact, sans-serif';
const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';

/** Draws the screen. `pictures` holds the loaded image of each item id (missing ones draw a tile). */
export function drawScreen(ctx: CanvasRenderingContext2D, s: ScreenSummary | null, c: ScreenColours, pictures: ReadonlyMap<string, CanvasImageSource>): void {
  const W = SCREEN_W;
  const H = SCREEN_H;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c.accent;
  ctx.fillRect(0, H - 14, W, 14);
  ctx.textBaseline = "alphabetic";
  if (!s) {
    ctx.fillStyle = c.muted;
    ctx.font = `700 48px ${TEXT}`;
    ctx.fillText("Connecting…", 80, H / 2);
    return;
  }
  // Header: the name, then what waits and what is being made.
  ctx.fillStyle = c.text;
  ctx.font = `400 96px ${DISPLAY}`;
  ctx.fillText(s.name.toUpperCase(), 70, 140);
  const chip = (x: number, label: string, colour: string) => {
    ctx.font = `800 34px ${TEXT}`;
    const w = ctx.measureText(label).width + 56;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(x - w, 70, w, 64, 32);
    ctx.fill();
    ctx.fillStyle = c.background;
    ctx.fillText(label, x - w + 28, 114);
    return x - w - 18;
  };
  let x = W - 70;
  x = chip(x, `${s.waiting} waiting for you`, s.waiting ? c.warn : c.muted);
  if (s.making) chip(x, `${s.making} being made`, c.accent);
  ctx.fillStyle = c.muted;
  ctx.font = `600 32px ${TEXT}`;
  if (s.brief) ctx.fillText(`Latest brief: “${s.brief}”`.slice(0, 110), 72, 196);

  // The newest results as a grid of tiles.
  const cols = 3;
  const gap = 28;
  const top = 236;
  const tileW = (W - 140 - gap * (cols - 1)) / cols;
  const tileH = (H - top - 60 - gap) / 2;
  if (!s.items.length) {
    ctx.fillStyle = c.muted;
    ctx.font = `700 44px ${TEXT}`;
    ctx.fillText("Nothing made yet. Start a job from the tablet (B) or press F here.", 72, top + 120);
    return;
  }
  s.items.forEach((item, i) => {
    const tx = 70 + (i % cols) * (tileW + gap);
    const ty = top + Math.floor(i / cols) * (tileH + gap);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(tx, ty, tileW, tileH, 26);
    ctx.clip();
    ctx.fillStyle = c.panel;
    ctx.fillRect(tx, ty, tileW, tileH);
    const pic = pictures.get(item.id);
    if (pic && item.state !== "making") {
      const iw = (pic as HTMLImageElement).naturalWidth || tileW;
      const ih = (pic as HTMLImageElement).naturalHeight || tileH;
      const scale = Math.max(tileW / iw, tileH / ih);
      ctx.drawImage(pic, tx + (tileW - iw * scale) / 2, ty + (tileH - ih * scale) / 2, iw * scale, ih * scale);
    } else {
      ctx.fillStyle = c.muted;
      ctx.font = `700 36px ${TEXT}`;
      ctx.fillText(item.state === "making" ? "Making…" : item.state === "failed" ? "Failed" : "", tx + 28, ty + tileH / 2);
    }
    ctx.restore();
    // State label.
    const label = item.version > 1 ? `v${item.version} · ${STATE[item.state]}` : STATE[item.state];
    ctx.font = `800 30px ${TEXT}`;
    const lw = ctx.measureText(label).width + 36;
    ctx.fillStyle = item.state === "review" ? c.warn : item.state === "approved" ? c.good : c.background;
    ctx.beginPath();
    ctx.roundRect(tx + 18, ty + 18, lw, 50, 25);
    ctx.fill();
    ctx.fillStyle = item.state === "review" || item.state === "approved" ? c.background : c.text;
    ctx.fillText(label, tx + 36, ty + 53);
  });
}
