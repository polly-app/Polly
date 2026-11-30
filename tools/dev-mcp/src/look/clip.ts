// Short clips of a page for the clip tool. Frames come from Chrome's own screencast (CDP
// Page.startScreencast): the compositor sends a JPEG whenever the page paints, stamped with its
// time, and each must be acked before the next arrives. A 3D canvas paints every frame, so the
// stream is steady; the frames are then resampled onto an even fps grid (a slot with no new paint
// repeats the last frame) and written as an animated WebP or GIF with sharp, plus a strip of a
// few frames as one PNG for a model to look at.

import type { CDPSession, Page } from "playwright-core";
import sharp from "sharp";
import { contactSheet } from "./contactSheet.ts";

export type Frame = { t: number; jpeg: Buffer };

/**
 * For each slot of an even grid from `t0` (`fps` slots a second, `seconds` long), the index of the
 * latest frame at or before the slot's time; -1 before the first frame. `times` ascending, seconds.
 */
export function resample(times: readonly number[], t0: number, seconds: number, fps: number): number[] {
  const slots = Math.max(1, Math.round(seconds * fps));
  const out: number[] = [];
  let i = -1;
  for (let k = 0; k < slots; k++) {
    const at = t0 + k / fps + 1e-9;
    while (i + 1 < times.length && times[i + 1] <= at) i++;
    out.push(i);
  }
  return out;
}

/** `count` indexes spread evenly over `n` items, first and last included. */
export function spread(n: number, count: number): number[] {
  if (n <= 0) return [];
  const c = Math.min(n, Math.max(1, count));
  if (c === 1) return [0];
  return Array.from({ length: c }, (_, i) => Math.round((i * (n - 1)) / (c - 1)));
}

export type Recorder = { stop(): Promise<Frame[]>; mode: "screencast" | "screenshots" };

/**
 * Starts recording the page. Screencast when Chrome allows it; else repeated screenshots at
 * `fps` (slower, and the page's own frame rate drops while it runs).
 */
export async function startRecording(page: Page, opts: { fps: number; width: number }): Promise<Recorder> {
  const frames: Frame[] = [];
  let cdp: CDPSession | null = null;
  try {
    cdp = await page.context().newCDPSession(page);
    const session = cdp;
    session.on("Page.screencastFrame", (f) => {
      frames.push({ t: f.metadata.timestamp ?? Date.now() / 1000, jpeg: Buffer.from(f.data, "base64") });
      session.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
    });
    const vp = page.viewportSize() ?? { width: 1440, height: 813 };
    await session.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: opts.width, maxHeight: Math.ceil((opts.width * vp.height) / vp.width), everyNthFrame: 1 });
    return {
      mode: "screencast",
      async stop() {
        await session.send("Page.stopScreencast").catch(() => undefined);
        await session.detach().catch(() => undefined);
        return frames;
      },
    };
  } catch {
    await cdp?.detach().catch(() => undefined);
  }
  let running = true;
  const loop = (async () => {
    while (running) {
      const t = Date.now() / 1000;
      try {
        frames.push({ t, jpeg: await page.screenshot({ type: "jpeg", quality: 80 }) });
      } catch {
        break;
      }
      const wait = 1000 / opts.fps - (Date.now() / 1000 - t) * 1000;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
  })();
  return {
    mode: "screenshots",
    async stop() {
      running = false;
      await loop;
      return frames;
    },
  };
}

/** Each slot's frame as raw RGB of one size (the first frame's, scaled to `width`). */
async function slotFrames(frames: Frame[], slots: number[], width: number): Promise<{ raws: Buffer[]; width: number; height: number }> {
  const first = await sharp(frames[0].jpeg).metadata();
  const w = Math.min(width, first.width ?? width);
  const h = Math.round((w * (first.height ?? 1)) / (first.width ?? 1));
  const cache = new Map<number, Buffer>();
  const raws: Buffer[] = [];
  for (const s of slots) {
    const i = Math.max(0, s);
    let raw = cache.get(i);
    if (!raw) cache.set(i, (raw = await sharp(frames[i].jpeg).resize(w, h, { fit: "fill" }).removeAlpha().raw().toBuffer()));
    raws.push(raw);
  }
  return { raws, width: w, height: h };
}

export type Encoded = { data: Buffer; frames: number; width: number; height: number; distinct: number };

/**
 * The frames resampled to `fps` from `t0` for `seconds`, as an animated WebP (or GIF). Frames
 * stack into one tall raw image with `pageHeight`, which sharp writes as an animation.
 */
export async function encodeClip(frames: Frame[], opts: { t0: number; seconds: number; fps: number; width: number; format: "webp" | "gif" }): Promise<Encoded> {
  if (frames.length === 0) throw new Error("no frames were recorded");
  const slots = resample(frames.map((f) => f.t), opts.t0, opts.seconds, opts.fps);
  const { raws, width, height } = await slotFrames(frames, slots, opts.width);
  const tall = sharp(Buffer.concat(raws), { raw: { width, height: height * raws.length, channels: 3, pageHeight: height } });
  const delay = Math.round(1000 / opts.fps);
  const data =
    opts.format === "gif"
      ? await tall.gif({ loop: 0, delay: raws.map(() => delay), effort: 3 }).toBuffer()
      : await tall.webp({ loop: 0, delay: raws.map(() => delay), quality: 70, effort: 2 }).toBuffer();
  return { data, frames: raws.length, width, height, distinct: new Set(slots).size };
}

/** A strip of `count` frames spread over the clip, labelled with their time, as one PNG. */
export async function clipStrip(frames: Frame[], opts: { t0: number; seconds: number; fps: number; count: number }): Promise<Buffer> {
  const slots = resample(frames.map((f) => f.t), opts.t0, opts.seconds, opts.fps);
  const picks = spread(slots.length, opts.count);
  const images = picks.map((k) => frames[Math.max(0, slots[k])].jpeg);
  const labels = picks.map((k) => `${(k / opts.fps).toFixed(1)} s`);
  const { png } = await contactSheet(images, { cols: Math.min(3, images.length), tileWidth: 480, labels });
  return png;
}
