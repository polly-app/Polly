import { describe, expect, it } from "vitest";
import { initialSetting, parseSeasonSetting, resolveSeason, seasonOfDate } from "../season";
import { createSeasonStore } from "../seasonStore";

describe("seasons", () => {
  it("follows the calendar: Halloween in October to 2 November, Christmas in December to 6 January", () => {
    expect(seasonOfDate(9, 1)).toBe("halloween");
    expect(seasonOfDate(10, 2)).toBe("halloween");
    expect(seasonOfDate(10, 3)).toBeNull();
    expect(seasonOfDate(11, 1)).toBe("christmas");
    expect(seasonOfDate(0, 6)).toBe("christmas");
    expect(seasonOfDate(0, 7)).toBeNull();
    expect(seasonOfDate(5, 15)).toBeNull();
  });

  it("resolves a setting: off shows nothing, a season shows itself, auto asks the date", () => {
    const oct = new Date(2026, 9, 20);
    expect(resolveSeason("off", oct)).toBeNull();
    expect(resolveSeason("christmas", oct)).toBe("christmas");
    expect(resolveSeason("auto", oct)).toBe("halloween");
  });

  it("takes the URL over the stored value, and ignores junk", () => {
    expect(initialSetting("?season=christmas", "halloween")).toEqual({ setting: "christmas", fromUrl: true });
    expect(initialSetting("?season=nope", "halloween")).toEqual({ setting: "halloween", fromUrl: false });
    expect(initialSetting("", "junk")).toEqual({ setting: "auto", fromUrl: false });
    expect(parseSeasonSetting(42)).toBeNull();
  });

  it("saves a choice and survives a storage that throws", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const store = createSeasonStore({ storage, search: "", now: () => new Date(2026, 5, 1) });
    expect(store.get()).toBeNull();
    store.set("christmas");
    expect(store.get()).toBe("christmas");
    expect(createSeasonStore({ storage, search: "" }).getSetting()).toBe("christmas");
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    const b = createSeasonStore({ storage: broken, search: "" });
    b.set("halloween");
    expect(b.get()).toBe("halloween");
  });
});
