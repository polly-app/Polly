import { describe, expect, it } from "vitest";
import { hangPhotos, LANDSCAPE_PHOTOS, PORTRAIT_PHOTOS } from "../artPhotos";
import { selectDecor } from "../decorLayout";
import { DECOR_SPECS } from "../modelKit";
import { specialLayout } from "../specialLayout";
import { CEO_LEVEL, MEETING_LEVEL } from "../specialFloors";

describe("framed art photos", () => {
  it("gives every frame a photo of its shape, in turn", () => {
    const props = [{ name: "art_1" }, { name: "art_1" }, { name: "art_2" }, { name: "clock" }, { name: "art_2" }];
    hangPhotos(props, 0);
    expect(props.map((p) => p.name)).toEqual([
      `art_1_${PORTRAIT_PHOTOS[0]}`,
      `art_1_${PORTRAIT_PHOTOS[1]}`,
      `art_2_${LANDSCAPE_PHOTOS[0]}`,
      "clock",
      `art_2_${LANDSCAPE_PHOTOS[1]}`,
    ]);
  });

  it("starts each level at a different photo", () => {
    const first = (level: number) => {
      const props = [{ name: "art_1" }];
      hangPhotos(props, level);
      return props[0].name;
    };
    expect(first(1)).not.toBe(first(2));
  });

  it("leaves no bare frame on the named floors, and every name has a spec", () => {
    for (const level of [CEO_LEVEL, MEETING_LEVEL] as const) {
      const art = selectDecor(specialLayout(level)).props.filter((p) => p.name.startsWith("art_"));
      expect(art.length).toBeGreaterThan(0);
      for (const p of art) {
        expect(p.name).toMatch(/^art_[12]_/);
        expect(DECOR_SPECS[p.name]).toBeDefined();
      }
    }
  });

  it("hangs each photo in the frame of its shape", () => {
    for (const p of PORTRAIT_PHOTOS) expect(DECOR_SPECS[`art_1_${p}`].file).toBe("art_1");
    for (const p of LANDSCAPE_PHOTOS) expect(DECOR_SPECS[`art_2_${p}`].file).toBe("art_2");
  });
});
