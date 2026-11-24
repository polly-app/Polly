// What the Meeting floor's four screens show while nothing is put on them: with no meeting,
// "Meeting floor" and "No meeting right now" on the room's light paper colour, under a compass
// emblem that echoes the table's inlaid star; while a meeting runs (spec meetings), its title, its
// host and who is in the hall. One picture shared by all four screens (one texture, no new
// program), drawn again only when what it says changes. `meeting-screens` puts a board or a share
// on each screen instead. Pure apart from the canvas it is given.

import { Color } from "three";
import { paletteFor } from "../../interior/palette";
import type { Theme } from "../../interior/themes";

/** The picture's grid, 16:9 like the screens. */
export const PICTURE_W = 1600;
export const PICTURE_H = 900;

export const EMPTY_TEXT = { title: "Meeting floor", line: "No meeting right now" } as const;

/** A running meeting as the screens and the foyer sign say it. */
export type MeetingBoard = { title: string; host: string; here: readonly string[] };

/** The people line: names joined by middots, as many as fit `lines` lines of `width`, then "+N more". */
export function peopleLines(names: readonly string[], measure: (s: string) => number, width: number, lines = 2): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < names.length && out.length < lines) {
    let line = names[i++];
    while (i < names.length && measure(`${line} · ${names[i]}`) <= width) line = `${line} · ${names[i++]}`;
    out.push(line);
  }
  const rest = names.length - i;
  if (rest > 0 && out.length) {
    let last = out[out.length - 1];
    const tail = () => ` · +${names.length - i} more`;
    while (measure(last + tail()) > width && last.includes(" · ")) {
      last = last.slice(0, last.lastIndexOf(" · "));
      i--;
    }
    out[out.length - 1] = last + tail();
  }
  return out;
}

/** The biggest font size (down to `min`) at which `text` fits `width`. */
export function fitSize(text: string, measureAt: (s: string, px: number) => number, width: number, max: number, min: number): number {
  let px = max;
  while (px > min && measureAt(text, px) > width) px -= 2;
  return px;
}

export type PictureColours = { paper: string; ink: string; muted: string; accent: string; rule: string };

const css = (c: Color): string => `#${c.getHexString()}`;

/**
 * The picture's colours in a theme, from the interior palette: warm paper and deep green ink in
 * the default theme (the hall's own wall colours), a dark ground with warm lamp-lit type in
 * Halloween.
 */
export function pictureColours(theme: Theme): PictureColours {
  const p = paletteFor(theme);
  if (theme === "halloween") {
    return { paper: css(p.screenBackground), ink: css(p.lamp), muted: css(p.lamp.clone().multiplyScalar(0.62)), accent: css(p.liftTrim), rule: css(p.liftTrim.clone().multiplyScalar(0.6)) };
  }
  const paper = p.ceiling.clone().lerp(p.sofaAlt, 0.18);
  return {
    paper: css(paper),
    ink: css(p.accentMeeting.clone().multiplyScalar(0.78)),
    muted: css(p.accentMeeting.clone().lerp(paper, 0.45)),
    accent: css(p.liftTrim),
    rule: css(paper.clone().lerp(p.accentMeeting, 0.18)),
  };
}

const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';

/** The picture's layout on the 1600 x 900 grid. */
export const PICTURE_LAYOUT = {
  emblem: { cx: 800, cy: 330, r: 118, ticks: 12 },
  titleY: 560,
  titleSize: 92,
  ruleY: 622,
  ruleW: 132,
  lineY: 690,
  lineSize: 40,
  /** A frame inset from the edges, so the picture reads as a page and not a wash of colour. */
  frame: 44,
} as const;

/** The emblem: a ring with twelve ticks (the twelve places) round a twelve-point star. */
function drawEmblem(ctx: CanvasRenderingContext2D, c: PictureColours, cx: number, cy: number, r: number, ticks: number): void {
  const k = r / PICTURE_LAYOUT.emblem.r;
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 5 * k;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 6 * k;
  ctx.lineCap = "round";
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * (r + 18 * k), cy - Math.cos(a) * (r + 18 * k));
    ctx.lineTo(cx + Math.sin(a) * (r + 40 * k), cy - Math.cos(a) * (r + 40 * k));
    ctx.stroke();
  }
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * Math.PI * 2;
    const tip = r - 16 * k;
    const notch = r * 0.36;
    const da = Math.PI / ticks;
    // Each ray in two halves, ink and accent, like the inlay.
    for (const [side, colour] of [[-1, c.ink], [1, c.accent]] as const) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.sin(a) * tip, cy - Math.cos(a) * tip);
      ctx.lineTo(cx + Math.sin(a + side * da) * notch, cy - Math.cos(a + side * da) * notch);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** The layout while a meeting runs, on the same grid. */
export const MEETING_LAYOUT = {
  emblem: { cx: 800, cy: 178, r: 52 },
  kickerY: 312,
  kickerSize: 30,
  titleY: 420,
  titleMax: 96,
  titleMin: 52,
  titleWidth: 1340,
  ruleY: 478,
  hostY: 548,
  hostSize: 38,
  hereY: 660,
  hereSize: 28,
  namesY: 724,
  namesSize: 44,
  namesGap: 60,
} as const;

/** Draws the picture on a 1600 x 900 canvas: the meeting when one runs, else the floor's own. */
export function drawEmptyPicture(ctx: CanvasRenderingContext2D, c: PictureColours, board: MeetingBoard | null = null): void {
  if (board) return drawMeetingPicture(ctx, c, board);
  const L = PICTURE_LAYOUT;
  ctx.save();
  ctx.clearRect(0, 0, PICTURE_W, PICTURE_H);
  ctx.fillStyle = c.paper;
  ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
  // A hairline frame.
  ctx.strokeStyle = c.rule;
  ctx.lineWidth = 3;
  ctx.strokeRect(L.frame, L.frame, PICTURE_W - 2 * L.frame, PICTURE_H - 2 * L.frame);

  drawEmblem(ctx, c, L.emblem.cx, L.emblem.cy, L.emblem.r, L.emblem.ticks);

  // The words.
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = c.ink;
  ctx.font = `700 ${L.titleSize}px ${TEXT}`;
  ctx.fillText(EMPTY_TEXT.title, PICTURE_W / 2, L.titleY);
  ctx.fillStyle = c.accent;
  ctx.fillRect(PICTURE_W / 2 - L.ruleW / 2, L.ruleY - 2, L.ruleW, 4);
  ctx.fillStyle = c.muted;
  ctx.font = `500 ${L.lineSize}px ${TEXT}`;
  ctx.fillText(EMPTY_TEXT.line, PICTURE_W / 2, L.lineY);
  ctx.restore();
}

function drawMeetingPicture(ctx: CanvasRenderingContext2D, c: PictureColours, b: MeetingBoard): void {
  const L = PICTURE_LAYOUT;
  const M = MEETING_LAYOUT;
  ctx.save();
  ctx.clearRect(0, 0, PICTURE_W, PICTURE_H);
  ctx.fillStyle = c.paper;
  ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
  ctx.strokeStyle = c.rule;
  ctx.lineWidth = 3;
  ctx.strokeRect(L.frame, L.frame, PICTURE_W - 2 * L.frame, PICTURE_H - 2 * L.frame);
  drawEmblem(ctx, c, M.emblem.cx, M.emblem.cy, M.emblem.r, L.emblem.ticks);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = c.accent;
  ctx.font = `600 ${M.kickerSize}px ${TEXT}`;
  ctx.fillText("MEETING IN PROGRESS", PICTURE_W / 2, M.kickerY);

  const titlePx = fitSize(b.title, (s, px) => ((ctx.font = `700 ${px}px ${TEXT}`), ctx.measureText(s).width), M.titleWidth, M.titleMax, M.titleMin);
  ctx.font = `700 ${titlePx}px ${TEXT}`;
  ctx.fillStyle = c.ink;
  let title = b.title;
  while (title.length > 1 && ctx.measureText(title).width > M.titleWidth) title = `${title.slice(0, -2).trimEnd()}…`;
  ctx.fillText(title, PICTURE_W / 2, M.titleY);
  ctx.fillStyle = c.accent;
  ctx.fillRect(PICTURE_W / 2 - L.ruleW / 2, M.ruleY - 2, L.ruleW, 4);

  ctx.fillStyle = c.muted;
  ctx.font = `500 ${M.hostSize}px ${TEXT}`;
  ctx.fillText(`Hosted by ${b.host}`, PICTURE_W / 2, M.hostY);

  ctx.font = `600 ${M.hereSize}px ${TEXT}`;
  ctx.fillText(b.here.length === 0 ? "WAITING FOR PEOPLE" : b.here.length === 1 ? "1 HERE" : `${b.here.length} HERE`, PICTURE_W / 2, M.hereY);
  if (b.here.length > 0) {
    ctx.fillStyle = c.ink;
    ctx.font = `500 ${M.namesSize}px ${TEXT}`;
    peopleLines(b.here, (s) => ctx.measureText(s).width, M.titleWidth).forEach((line, i) => ctx.fillText(line, PICTURE_W / 2, M.namesY + i * M.namesGap));
  }
  ctx.restore();
}
