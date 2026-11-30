import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { contactSheet, defaultCols, tileLayout } from "../src/look/contactSheet.ts";
import { shotName, viewLabel } from "../src/look/screenshot.ts";

const solid = (w: number, h: number, r: number, g: number, b: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();

describe("contact sheet", () => {
  it("lays tiles out in rows with gaps", () => {
    const l = tileLayout(3, 2, 100, 50, 10);
    expect(l).toMatchObject({ cols: 2, rows: 2, width: 10 + 2 * 110, height: 10 + 2 * 60 });
    expect(l.tiles).toEqual([
      { left: 10, top: 10 },
      { left: 120, top: 10 },
      { left: 10, top: 70 },
    ]);
  });

  it("never has more columns than pictures", () => {
    expect(tileLayout(2, 5, 10, 10, 0)).toMatchObject({ cols: 2, rows: 1, width: 20, height: 10 });
    expect(() => tileLayout(0, 2, 10, 10)).toThrow(/at least one/);
    expect([1, 2, 4, 5, 9].map(defaultCols)).toEqual([1, 2, 2, 3, 3]);
  });

  it("tiles pictures into one PNG, scaled to the tile width", async () => {
    const a = await solid(400, 200, 255, 0, 0);
    const b = await solid(800, 400, 0, 0, 255);
    const { png, layout, tile } = await contactSheet([a, b], { tileWidth: 100, gap: 4, labels: ["red", "blue"] });
    expect(tile).toEqual({ width: 100, height: 50 });
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect([meta.width, meta.height]).toEqual([layout.width, layout.height]);
    expect([layout.width, layout.height]).toEqual([4 + 2 * 104, 4 + 54]);
    // The bottom-right corner of each tile keeps its colour (the label sits top-left).
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    expect(px(4 + 95, 4 + 45)).toEqual([255, 0, 0]);
    expect(px(108 + 95, 4 + 45)).toEqual([0, 0, 255]);
  });
});

describe("shots", () => {
  it("makes safe file names and view labels", () => {
    expect(shotName("../tablet open.png")).toBe("tablet_open");
    expect(shotName("")).toBe("shot");
    expect(viewLabel("place:floor:28")).toBe("place:floor:28");
    expect(viewLabel({ place: "plaza" })).toBe("place:plaza");
    expect(viewLabel({ pos: [0, 5, 0], target: [1, 0, 1] })).toBe("free [0,5,0]→[1,0,1]");
  });
});
