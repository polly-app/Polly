import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { loadBaseline, saveBaseline } from "../src/look/baseline.ts";
import { encodeClip, type Frame, resample, spread } from "../src/look/clip.ts";
import { diffImages, diffPasses, diffPicture, diffPixels } from "../src/look/diff.ts";

const tmp = mkdtempSync(join(tmpdir(), "polly-dev-look-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A w x h RGB picture, all `bg`, with the given pixels set. */
function raw(w: number, h: number, bg: number, set: Array<[number, number, [number, number, number]]> = []): Uint8Array {
  const a = new Uint8Array(w * h * 3).fill(bg);
  for (const [x, y, c] of set) a.set(c, (y * w + x) * 3);
  return a;
}

describe("diffPixels", () => {
  it("counts pixels over the tolerance and boxes them", () => {
    const a = raw(10, 5, 100);
    const b = raw(10, 5, 100, [
      [2, 1, [100, 130, 100]],
      [7, 3, [0, 0, 0]],
      [5, 2, [105, 100, 95]], // within tolerance
    ]);
    const { stats, mask } = diffPixels(a, b, 10, 5, 3, 12);
    expect(stats).toMatchObject({ changed: 2, total: 50, pct: 4, bbox: { x: 2, y: 1, width: 6, height: 3 }, maxDelta: 100 });
    expect(mask[1 * 10 + 2]).toBe(1);
    expect(mask[2 * 10 + 5]).toBe(0);
    expect(diffPasses(stats, 0.5)).toBe(false);
    expect(diffPasses(stats, 4)).toBe(true);
  });

  it("reports nothing for equal pictures and refuses different sizes", () => {
    const a = raw(4, 4, 7);
    expect(diffPixels(a, a.slice(), 4, 4, 3, 0).stats).toMatchObject({ changed: 0, pct: 0, bbox: null, maxDelta: 0 });
    expect(() => diffPixels(a, raw(4, 3, 7), 4, 4, 3, 0)).toThrow(/differ in size/);
  });

  it("draws changed pixels red over a greyed picture", () => {
    const cur = raw(3, 1, 90, [[1, 0, [255, 255, 255]]]);
    const { stats, mask } = diffPixels(raw(3, 1, 90), cur, 3, 1, 3, 12);
    const pic = diffPicture(cur, 3, mask, stats);
    expect([...pic.subarray(3, 6)]).toEqual([255, 24, 64]);
    // The box outline overwrites pixels around the change; a 3x1 picture is all outline.
    expect(pic[0]).toBe(255);
  });
});

describe("diffImages", () => {
  it("decodes, compares and writes a diff PNG of the same size", async () => {
    const a = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#336699" } }).png().toBuffer();
    const b = await sharp(a)
      .composite([{ input: await sharp({ create: { width: 10, height: 10, channels: 3, background: "#ff0000" } }).png().toBuffer(), left: 5, top: 5 }])
      .png()
      .toBuffer();
    const d = await diffImages(a, b, 12);
    expect(d.stats).toMatchObject({ changed: 100, total: 800, pct: 12.5, bbox: { x: 5, y: 5, width: 10, height: 10 } });
    const meta = await sharp(d.png).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([40, 20, "png"]);
    const small = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#000" } }).png().toBuffer();
    await expect(diffImages(a, small, 12)).rejects.toThrow(/page size or scale changed/);
  });
});

describe("baselines", () => {
  it("saves a PNG with its sidecar and loads both back", () => {
    const png = Buffer.from([1, 2, 3]);
    const meta = { name: "Lobby view!", savedAt: "t", view: { pos: [0, 2, 5], target: [0, 1, 0] } as never, debug: "none" as const, freezeTime: 60, size: { width: 10, height: 10, scale: 2 }, gpu: "metal", renderer: "x" };
    const saved = saveBaseline(png, meta, tmp);
    expect(saved.png).toMatch(/Lobby_view_\.png$/);
    expect(saved.replaced).toBe(false);
    expect(saveBaseline(png, meta, tmp).replaced).toBe(true);
    const back = loadBaseline("Lobby view!", tmp);
    expect([...back.png]).toEqual([1, 2, 3]);
    expect(back.meta).toMatchObject({ name: "Lobby_view_", freezeTime: 60, size: { scale: 2 } });
    expect(() => loadBaseline("nope", tmp)).toThrow(/No baseline "nope"/);
  });
});

describe("clip frames", () => {
  it("resamples frame times onto an even grid, repeating the last frame in gaps", () => {
    // Frames at 0, 0.05, 0.3 s; 10 fps for 0.5 s from t0 = 0.
    expect(resample([0, 0.05, 0.3], 0, 0.5, 10)).toEqual([0, 1, 1, 2, 2]);
    // Nothing before the first frame: -1.
    expect(resample([0.25], 0, 0.4, 10)).toEqual([-1, -1, -1, 0]);
  });

  it("spreads picks over a clip, ends included", () => {
    expect(spread(50, 6)).toEqual([0, 10, 20, 29, 39, 49]);
    expect(spread(3, 6)).toEqual([0, 1, 2]);
    expect(spread(1, 6)).toEqual([0]);
    expect(spread(0, 6)).toEqual([]);
  });

  it("writes an animated WebP with one page per slot", async () => {
    const frame = async (c: string, t: number): Promise<Frame> => ({ t, jpeg: await sharp({ create: { width: 64, height: 36, channels: 3, background: c } }).jpeg().toBuffer() });
    const frames = [await frame("#f00", 0), await frame("#0f0", 0.1), await frame("#00f", 0.2)];
    const out = await encodeClip(frames, { t0: 0, seconds: 0.4, fps: 10, width: 32, format: "webp" });
    expect(out).toMatchObject({ frames: 4, width: 32, height: 18, distinct: 3 });
    const meta = await sharp(out.data, { animated: true }).metadata();
    expect(meta.format).toBe("webp");
    // The encoder folds the repeated last slot into a longer delay: 4 slots of 100 ms, 3 pages.
    expect(meta.pages).toBe(3);
    expect((meta.delay ?? []).reduce((a, b) => a + b, 0)).toBe(400);
    const gif = await encodeClip(frames, { t0: 0, seconds: 0.3, fps: 10, width: 32, format: "gif" });
    expect((await sharp(gif.data, { animated: true }).metadata()).pages).toBe(3);
  });
});
