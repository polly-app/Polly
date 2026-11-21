// The agents dashboard as the CEO office's wall screen draws it: a 2048 x 1024 canvas, redrawn
// only when what it shows changes (see WallScreen.tsx), never per frame. Pure apart from the 2D
// context it is given.
//
//   Good evening                                   Saturday 21 November  [ 3 agents working ]
//   Your office
//   ┌▍Team at work ──────┐ ┌▍Waiting on you ────┐ ┌▍Activity ──────────┐
//   │ 38%  Steady         │ │ 2         oldest … │ │ 14   +3 now   ╱╲╱ │
//   │ ▓▓▓▓▓░░░░░░ 3 · 5   │ │ ▮▮                 │ │                    │
//   └─────────────────────┘ └────────────────────┘ └────────────────────┘
//   ┌ Activity log ─────────────────────────────┐ ┌ Team ┊ ┊ ┊ ─────────┐
//   │ Time  Agent  Activity  Floor  Status  For │ │ Waiting on you      │
//   └───────────────────────────────────────────┘ └─────────────────────┘

import { brand } from "../../shared/brand";
import type { AgentState } from "../hub/contract";
import type { Dashboard } from "./dashboardModel";
import type { Theme } from "./themes";

export const SCREEN_WIDTH = 2048;
export const SCREEN_HEIGHT = 1024;

export type DashLook = {
  page: string;
  card: string;
  ink: string;
  muted: string;
  faint: string;
  line: string;
  headRow: string;
  purple: string;
  blue: string;
  amber: string;
  green: string;
  red: string;
  slate: string;
  /** The empty part of a bar. */
  track: string;
  /** The round tile behind a face. */
  tile: string;
  shadow: string;
};

export const DASH_LOOK: Record<Theme, DashLook> = {
  default: {
    page: "#eef0f4",
    card: "#ffffff",
    ink: "#16151d",
    muted: "#6f6c7b",
    faint: "#a3a0ad",
    line: "#eceaf0",
    headRow: "#f6f6f9",
    purple: brand.purple,
    blue: "#2f9bff",
    amber: "#f5a524",
    green: "#18b26b",
    red: "#e5484d",
    slate: "#8b8a99",
    track: "#ebe9f5",
    tile: "#eeecf6",
    shadow: "rgba(16, 14, 30, 0.08)",
  },
  halloween: {
    page: "#120f24",
    card: "#1f1a3a",
    ink: "#f6f2ff",
    muted: "#a49cc8",
    faint: "#7d75a6",
    line: "#2d2752",
    headRow: "#26204a",
    purple: "#a48bff",
    blue: "#5ab0ff",
    amber: "#ff8a1f",
    green: "#3ddc97",
    red: "#ff6b6b",
    slate: "#8a83b0",
    track: "#2d2752",
    tile: "#2d2752",
    shadow: "rgba(0, 0, 0, 0.35)",
  },
};

/** A face to draw for an agent id (its portrait, decoded), or none yet. */
export type FaceOf = (agentId: string) => CanvasImageSource | undefined;

const FONT = '"Urbanist", -apple-system, system-ui, sans-serif';
const PAD = 56;
const GAP = 24;

type Ctx = CanvasRenderingContext2D;

const font = (ctx: Ctx, size: number, weight = 500) => {
  ctx.font = `${weight} ${size}px ${FONT}`;
};

function fit(ctx: Ctx, text: string, max: number): string {
  if (max <= 0) return "";
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function text(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, weight = 500, max = 0, align: CanvasTextAlign = "left"): number {
  font(ctx, size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  const shown = max > 0 ? fit(ctx, s, max) : s;
  ctx.fillText(shown, x, y);
  return ctx.measureText(shown).width;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
  ctx.fill();
}

/** A colour at `a` opacity, for tints (hex or rgb()). */
function tint(color: string, a: number): string {
  if (color.startsWith("#") && color.length === 7) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  return color;
}

function card(ctx: Ctx, look: DashLook, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.shadowColor = look.shadow;
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  rr(ctx, x, y, w, h, 26, look.card);
  ctx.restore();
}

/** A card title with its coloured bar, as in the reference: ▍Title. */
function title(ctx: Ctx, look: DashLook, label: string, x: number, y: number, accent: string, size = 30) {
  rr(ctx, x, y - size * 0.82, 7, size * 0.98, 4, accent);
  text(ctx, label, x + 22, y, size, look.ink, 650);
}

/** A tinted chip: coloured text on a pale wash of the same colour. Returns its width. */
function chip(ctx: Ctx, label: string, x: number, y: number, color: string, size = 24, align: "left" | "right" = "left"): number {
  font(ctx, size, 700);
  const w = ctx.measureText(label).width + size * 1.1;
  const h = size * 1.6;
  const x0 = align === "right" ? x - w : x;
  rr(ctx, x0, y - h * 0.68, w, h, h / 2, tint(color, 0.14));
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.fillText(label, x0 + size * 0.55, y);
  return w;
}

function face(ctx: Ctx, look: DashLook, img: CanvasImageSource | undefined, cx: number, cy: number, r: number, initial: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = look.tile;
  ctx.fill();
  ctx.clip();
  if (img) {
    const iw = (img as HTMLImageElement).naturalWidth || 1;
    const ih = (img as HTMLImageElement).naturalHeight || 1;
    const s = (2.2 * r) / Math.min(iw, ih);
    ctx.drawImage(img, cx - (iw * s) / 2, cy - r * 0.92, iw * s, ih * s);
  } else text(ctx, initial, cx, cy + r * 0.36, r, look.muted, 600, 0, "center");
  ctx.restore();
}

export const stateColor = (look: DashLook, s: AgentState): string =>
  s === "working" ? look.green : s === "needs_you" ? look.amber : s === "stuck" ? look.red : s === "offline" ? look.slate : look.blue;

// --- The parts ----------------------------------------------------------------------------------

function header(ctx: Ctx, d: Dashboard, look: DashLook) {
  text(ctx, d.greeting, PAD, 88, 32, look.muted, 500);
  text(ctx, "Your office", PAD, 152, 62, look.ink, 700);
  const working = d.counts.working;
  const pill = working ? `${working} ${working === 1 ? "agent" : "agents"} working` : "Nobody working";
  const w = chip(ctx, pill, SCREEN_WIDTH - PAD, 140, working ? look.green : look.slate, 28, "right");
  text(ctx, d.date, SCREEN_WIDTH - PAD - w - 28, 140, 30, look.muted, 500, 0, "right");
}

const KPI_TOP = 186;
const KPI_H = 236;

function kpis(ctx: Ctx, d: Dashboard, look: DashLook) {
  const w = (SCREEN_WIDTH - 2 * PAD - 2 * GAP) / 3;
  const y = KPI_TOP;
  const xs = [0, 1, 2].map((i) => PAD + i * (w + GAP));
  for (const x of xs) card(ctx, look, x, y, w, KPI_H);

  // Team at work: the share working, a word for it, and the split as one bar.
  {
    const x = xs[0] + 34;
    title(ctx, look, "Team at work", x, y + 62, look.purple);
    const big = `${Math.round(d.share * 100)}%`;
    const bw = text(ctx, big, x, y + 152, 84, look.ink, 700);
    chip(ctx, d.mood, x + bw + 20, y + 140, d.mood === "Busy" ? look.purple : d.mood === "Steady" ? look.green : look.slate, 24);
    const words = `Working ${d.counts.working}   ·   Idle ${d.counts.idle}`;
    text(ctx, words, xs[0] + w - 34, y + 140, 24, look.muted, 600, 0, "right");
    const bx = x;
    const bww = w - 68;
    rr(ctx, bx, y + 180, bww, 26, 13, tint(look.purple, 0.14));
    if (d.share > 0) rr(ctx, bx, y + 180, Math.max(26, bww * d.share), 26, 13, look.purple);
  }

  // Waiting on you: the count, how long the oldest waited, one bar per ask by its wait.
  {
    const x = xs[1] + 34;
    const asks = d.asks.length;
    title(ctx, look, "Waiting on you", x, y + 62, look.amber);
    text(ctx, String(asks), x, y + 152, 84, asks ? look.amber : look.ink, 700);
    text(ctx, asks ? `oldest ${d.oldest}` : "All clear", xs[1] + w - 34, y + 140, 24, look.muted, 600, 0, "right");
    const n = Math.max(asks, 1);
    const slots = Math.min(n, 10);
    const bw = (w - 68 - (slots - 1) * 10) / slots;
    const most = Math.max(...d.askMinutes, 1);
    for (let i = 0; i < slots; i++) {
      const has = i < asks;
      const k = has ? 0.35 + 0.65 * Math.min(d.askMinutes[i] / most, 1) : 0;
      rr(ctx, x + i * (bw + 10), y + 180, bw, 26, 8, has ? tint(look.amber, k) : tint(look.amber, 0.14));
    }
  }

  // Activity: lines in the last two hours, the last ten minutes, a sparkline.
  {
    const x = xs[2] + 34;
    title(ctx, look, "Activity", x, y + 62, look.green);
    const bw = text(ctx, String(d.recent), x, y + 152, 84, look.ink, 700);
    const now = d.pulse[d.pulse.length - 1];
    chip(ctx, now ? `+${now} now` : "calm", x + bw + 20, y + 140, now ? look.green : look.slate, 24);
    text(ctx, "last 2 hours", xs[2] + w - 34, y + 62, 24, look.muted, 600, 0, "right");
    // The line, over the right half and the foot of the card.
    const gx = xs[2] + w * 0.42;
    const gw = w * 0.58 - 34;
    const gy = y + 110;
    const gh = 96;
    const most = Math.max(...d.pulse, 1);
    const pts = d.pulse.map((v, i) => [gx + (gw * i) / (d.pulse.length - 1), gy + gh - (gh * v) / most] as const);
    const fill = ctx.createLinearGradient(0, gy, 0, gy + gh);
    fill.addColorStop(0, tint(look.green, 0.28));
    fill.addColorStop(1, tint(look.green, 0));
    ctx.beginPath();
    ctx.moveTo(pts[0][0], gy + gh);
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.lineTo(pts[pts.length - 1][0], gy + gh);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.strokeStyle = look.green;
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

const MAIN_TOP = KPI_TOP + KPI_H + GAP;
const MAIN_BOTTOM = SCREEN_HEIGHT - 76;
const LOG_W = 1248;

function activity(ctx: Ctx, d: Dashboard, look: DashLook, faceOf: FaceOf) {
  const x = PAD;
  const y = MAIN_TOP;
  const w = LOG_W;
  const h = MAIN_BOTTOM - MAIN_TOP;
  card(ctx, look, x, y, w, h);
  title(ctx, look, "Activity log", x + 34, y + 62, look.blue);
  // Columns: time, agent, activity, floor, status, for.
  const cols = [x + 34, x + 160, x + 440, x + 790, x + 960, x + w - 40];
  const headY = y + 92;
  rr(ctx, x + 22, headY, w - 44, 50, 12, look.headRow);
  const heads = ["Time", "Agent", "Activity", "Floor", "Status", "For"];
  heads.forEach((hd, i) => text(ctx, hd, i === 5 ? cols[5] : cols[i] + (i === 0 ? 12 : 0), headY + 34, 22, look.muted, 650, 0, i === 5 ? "right" : "left"));
  if (!d.rows.length) {
    text(ctx, "Nothing has happened yet", x + w / 2, y + h / 2 + 40, 32, look.muted, 600, 0, "center");
    return;
  }
  const ROW = 62;
  const rows = Math.min(d.rows.length, Math.floor((h - 160) / ROW));
  for (let i = 0; i < rows; i++) {
    const r = d.rows[i];
    const ry = headY + 50 + i * ROW;
    if (i > 0) {
      ctx.fillStyle = look.line;
      ctx.fillRect(x + 34, ry, w - 68, 2);
    }
    const mid = ry + ROW / 2;
    text(ctx, r.time, cols[0] + 12, mid + 9, 26, look.ink, 550);
    face(ctx, look, faceOf(r.agentId), cols[1] + 18, mid, 18, r.who.slice(0, 1));
    text(ctx, r.who, cols[1] + 46, mid + 9, 26, look.ink, 650, cols[2] - cols[1] - 60);
    text(ctx, r.text, cols[2], mid + 9, 26, look.ink, 500, cols[3] - cols[2] - 24);
    text(ctx, r.place, cols[3], mid + 9, 24, look.muted, 550, cols[4] - cols[3] - 20);
    chip(ctx, r.stateLabel, cols[4], mid + 8, stateColor(look, r.state), 22);
    text(ctx, r.span || "—", cols[5], mid + 9, 26, r.span ? look.ink : look.faint, 550, 0, "right");
  }
}

function team(ctx: Ctx, d: Dashboard, look: DashLook) {
  const x = PAD + LOG_W + GAP;
  const y = MAIN_TOP;
  const w = SCREEN_WIDTH - PAD - x;
  const h = MAIN_BOTTOM - MAIN_TOP;
  card(ctx, look, x, y, w, h);
  title(ctx, look, "Team", x + 34, y + 62, look.purple);
  text(ctx, `${d.total} ${d.total === 1 ? "person" : "people"}`, x + w - 34, y + 62, 24, look.muted, 600, 0, "right");
  // Four columns split by dashed lines, a coloured bar under each (as in the reference).
  const cols: { label: string; n: number; color: string }[] = [
    { label: "Working", n: d.counts.working, color: look.green },
    { label: "Need you", n: d.counts.needs_you, color: look.amber },
    { label: "Stuck", n: d.counts.stuck + d.counts.offline, color: look.red },
    { label: "Idle", n: d.counts.idle, color: look.blue },
  ];
  const cw = (w - 68) / 4;
  const top = y + 92;
  cols.forEach((c, i) => {
    const cx = x + 34 + i * cw;
    if (i > 0) {
      ctx.save();
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = look.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 6, top);
      ctx.lineTo(cx - 6, top + 150);
      ctx.stroke();
      ctx.restore();
    }
    text(ctx, c.label, cx + 10, top + 32, 22, look.muted, 600, cw - 20);
    text(ctx, String(c.n), cx + 10, top + 100, 54, look.ink, 700);
    rr(ctx, cx + 10, top + 132, cw - 32, 10, 5, c.n ? c.color : tint(c.color, 0.18));
  });

  // Waiting on you, under it.
  const wy = top + 196;
  ctx.fillStyle = look.line;
  ctx.fillRect(x + 34, wy - 26, w - 68, 2);
  text(ctx, "Waiting on you", x + 34, wy + 14, 26, look.ink, 650);
  if (!d.asks.length) {
    text(ctx, "Nothing waits on you. Approvals and questions show up here.", x + 34, wy + 62, 24, look.muted, 500, w - 68);
  } else {
    const shown = d.asks.slice(0, 2);
    shown.forEach((a, i) => {
      const ry = wy + 44 + i * 92;
      const tw = chip(ctx, a.kind === "question" ? "Question" : "Approval", x + 34, ry + 22, a.kind === "question" ? look.purple : look.amber, 20);
      text(ctx, `${a.who} · ${a.age}`, x + 34 + tw + 14, ry + 22, 22, look.muted, 550, w - 68 - tw - 14);
      text(ctx, a.title, x + 34, ry + 66, 27, look.ink, 600, w - 68);
    });
    if (d.asks.length > shown.length) text(ctx, `+${d.asks.length - shown.length} more`, x + w - 34, wy + 14, 22, look.muted, 600, 0, "right");
  }
  if (d.departments.length) {
    const dp = d.departments[0];
    const bits = [dp.review ? `${dp.review} to review` : "", dp.making ? `${dp.making} being made` : ""].filter(Boolean).join(" · ");
    text(ctx, `${dp.name}: ${bits}${d.departments.length > 1 ? `  +${d.departments.length - 1}` : ""}`, x + 34, y + h - 30, 22, look.muted, 600, w - 68);
  }
}

function hint(ctx: Ctx, look: DashLook) {
  font(ctx, 28, 600);
  const label = "View the dashboard";
  const tw = ctx.measureText(label).width;
  const w = 56 + 18 + tw + 36;
  const x = (SCREEN_WIDTH - w) / 2;
  const y = SCREEN_HEIGHT - 62;
  card(ctx, look, x, y, w, 50);
  rr(ctx, x + 14, y + 9, 40, 32, 8, look.track);
  text(ctx, "F", x + 34, y + 35, 22, look.ink, 700, 0, "center");
  text(ctx, label, x + 72, y + 35, 28, look.ink, 600);
}

/** Draws the whole dashboard. `targeted`: the player stands at it (the F hint shows). */
export function drawDashboard(ctx: Ctx, d: Dashboard, look: DashLook, faceOf: FaceOf, targeted: boolean): void {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = look.page;
  ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  header(ctx, d, look);
  kpis(ctx, d, look);
  activity(ctx, d, look, faceOf);
  team(ctx, d, look);
  if (targeted) hint(ctx, look);
  ctx.restore();
}
