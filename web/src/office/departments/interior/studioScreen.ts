// What one of a studio floor's four wall screens shows (Video, Posters, Audio or Games), and how it
// is drawn. Pure apart from the canvas it is given: the summary is worked out from the store's
// data, and `screenKey` changes only when what the screen shows changes, so the texture is redrawn
// on change and never per frame.
//
//   ┌ Video                                      2 waiting · 1 being made ┐
//   │ ┌ newest ─────────────────────┐   Making now                       │
//   │ │                             │   ▸ A teaser… ▬▬▬▬▬░░ 45% Theo, fl 1 │
//   │ │                             │   Waiting for you                   │
//   │ └ brief ──────────────────────┘   [ ] [ ] [ ]                       │
//   └ F to open ──────────────────────────────────────────────────────────┘

import type { DepartmentsData } from "../departmentState";
import type { Item, WorkGroup } from "../types";
import { GROUP_WORD, groupSummary, STAGE_WORD } from "../work";

export type ScreenSummary = {
  group: WorkGroup;
  title: string;
  newest: Item | null;
  making: { item: Item; done: number | null; stage: string; who: string }[];
  waiting: Item[];
};

/** Who makes an item and where they sit ("Theo, floor 2"). */
export type WhoOf = (agentId: string) => string;

export function screenSummary(data: DepartmentsData, deptId: string, group: WorkGroup, who: WhoOf = () => ""): ScreenSummary | null {
  if (!data.departments[deptId]) return null;
  const s = groupSummary(data, deptId, group);
  return {
    group,
    title: GROUP_WORD[group].title,
    newest: s.newest,
    making: s.making.slice(0, 3).map(({ item, progress }) => ({ item, done: progress?.done ?? null, stage: progress ? STAGE_WORD[progress.stage] : group === "designs" ? "Designing" : "Writing", who: who(item.madeBy) })),
    waiting: s.waiting,
  };
}

/** Changes only when the drawing would. Progress is rounded to tenths so a render redraws ten times. */
export const screenKey = (s: ScreenSummary | null): string =>
  s
    ? JSON.stringify([
        s.group,
        s.newest && [s.newest.id, s.newest.state, s.newest.file, s.newest.cover],
        s.making.map((m) => [m.item.id, m.done === null ? null : Math.round(m.done * 10), m.stage, m.who]),
        s.waiting.map((i) => [i.id, i.file, i.cover]),
      ])
    : "";

/** The items whose pictures the screen shows (newest, then up to three waiting). */
export const picturesOf = (s: ScreenSummary | null): Item[] => (s ? [...(s.newest ? [s.newest] : []), ...s.waiting.slice(0, 3)].filter((i) => i.file) : []);

export const SCREEN_W = 1024;
export const SCREEN_H = 576;

export type ScreenColours = { background: string; panel: string; text: string; muted: string; accent: string; good: string; warn: string };

const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';

const ellipsis = (ctx: CanvasRenderingContext2D, text: string, max: number): string => {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
};

/** A picture fitted whole (contain) or filling (cover) a rounded box. */
function picture(ctx: CanvasRenderingContext2D, pic: CanvasImageSource | undefined, x: number, y: number, w: number, h: number, r: number, fill: string, mode: "contain" | "cover") {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (pic) {
    const iw = (pic as HTMLImageElement).naturalWidth || w;
    const ih = (pic as HTMLImageElement).naturalHeight || h;
    const scale = mode === "cover" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    ctx.drawImage(pic, x + (w - iw * scale) / 2, y + (h - ih * scale) / 2, iw * scale, ih * scale);
  }
  ctx.restore();
}

/** Draws one screen. `pictures` holds the loaded picture of each item id (missing ones draw a panel). */
export function drawScreen(ctx: CanvasRenderingContext2D, s: ScreenSummary | null, c: ScreenColours, pictures: ReadonlyMap<string, CanvasImageSource>, targeted = false): void {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const pad = 40;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  if (!s) {
    ctx.fillStyle = c.muted;
    ctx.font = `600 30px ${TEXT}`;
    ctx.fillText("Connecting…", pad, H / 2);
    return;
  }

  // Header: the kind of work, and what waits or is being made, in words.
  ctx.fillStyle = c.text;
  ctx.font = `700 40px ${TEXT}`;
  ctx.fillText(s.title, pad, 74);
  const parts = [s.waiting.length ? `${s.waiting.length} waiting for you` : "", s.making.length ? `${s.making.length} being made` : ""].filter(Boolean);
  ctx.font = `600 24px ${TEXT}`;
  ctx.textAlign = "right";
  ctx.fillStyle = s.waiting.length ? c.warn : c.muted;
  ctx.fillText(parts.join("  ·  ") || "Nothing waiting", W - pad, 70);
  ctx.textAlign = "left";

  // Left: the newest piece large, its brief under it.
  const top = 104;
  const leftW = 560;
  const picH = 330;
  picture(ctx, s.newest ? pictures.get(s.newest.id) : undefined, pad, top, leftW, picH, 16, c.panel, s.group === "posters" || s.group === "designs" ? "contain" : "cover");
  if (!s.newest) {
    ctx.fillStyle = c.muted;
    ctx.font = `600 24px ${TEXT}`;
    ctx.fillText(`No ${GROUP_WORD[s.group].many} yet`, pad + 28, top + picH / 2 + 8);
  }
  ctx.font = `600 24px ${TEXT}`;
  ctx.fillStyle = c.text;
  if (s.newest) ctx.fillText(ellipsis(ctx, s.newest.brief, leftW), pad, top + picH + 40);
  ctx.font = `500 20px ${TEXT}`;
  ctx.fillStyle = c.muted;
  if (s.newest) ctx.fillText(s.newest.state === "approved" ? `Newest · approved · v${s.newest.version}` : `Newest · waiting for you · v${s.newest.version}`, pad, top + picH + 68);

  // Right: what is being made, then what waits.
  const rx = pad + leftW + 36;
  const rw = W - rx - pad;
  let y = top + 14;
  const label = (text: string) => {
    ctx.font = `700 19px ${TEXT}`;
    ctx.fillStyle = c.muted;
    ctx.fillText(text, rx, y);
    y += 18;
  };
  label("Making now");
  if (!s.making.length) {
    ctx.font = `500 21px ${TEXT}`;
    ctx.fillStyle = c.muted;
    ctx.fillText("Nothing right now", rx, y + 24);
    y += 52;
  }
  for (const m of s.making) {
    y += 14;
    ctx.font = `600 22px ${TEXT}`;
    ctx.fillStyle = c.text;
    ctx.fillText(ellipsis(ctx, m.item.brief, rw), rx, y + 18);
    ctx.fillStyle = c.panel;
    ctx.beginPath();
    ctx.roundRect(rx, y + 28, rw, 6, 3);
    ctx.fill();
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.roundRect(rx, y + 28, Math.max(6, rw * (m.done ?? 0.05)), 6, 3);
    ctx.fill();
    ctx.font = `500 19px ${TEXT}`;
    ctx.fillStyle = c.muted;
    ctx.fillText(ellipsis(ctx, [m.done === null ? m.stage : `${m.stage} · ${Math.round(m.done * 100)}%`, m.who].filter(Boolean).join(" · "), rw), rx, y + 56);
    y += 72;
  }
  y = Math.max(y + 18, top + 214);
  label("Waiting for you");
  y += 12;
  const thumbs = s.waiting.slice(0, 3);
  const tw = (rw - 2 * 12) / 3;
  if (!thumbs.length) {
    ctx.font = `500 20px ${TEXT}`;
    ctx.fillStyle = c.muted;
    ctx.fillText("All caught up", rx, y + 22);
  }
  thumbs.forEach((item, i) => picture(ctx, pictures.get(item.id), rx + i * (tw + 12), y, tw, tw * 0.75, 10, c.panel, "cover"));

  // The picked screen is framed in the accent.
  if (targeted) {
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, W - 12, H - 12);
  }

  // Footer: how to open it.
  ctx.fillStyle = targeted ? c.accent : c.panel;
  ctx.fillRect(0, H - 8, W, 8);
  ctx.font = `600 21px ${TEXT}`;
  ctx.fillStyle = targeted ? c.text : c.muted;
  ctx.fillText(targeted ? "Press F to open" : "Walk up and press F to open", pad, H - 28);
}
