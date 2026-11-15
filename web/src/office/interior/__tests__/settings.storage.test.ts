import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { AMENITY_KEY, amenityListed, parseAmenity, serializeAmenity } from "../amenity";
import { createAmenityStore } from "../amenityStore";
import { createThemeStore, type KeyValueStorage } from "../themeStore";
import { parseTheme, THEME_KEY, type Theme } from "../themes";
import { AMENITY_LEVEL } from "../specialFloors";

// Feature: hq-ceo-office-dollhouse-amenity, Property 20: Stored settings round-trip, bad data never breaks them, and the URL is never persisted

type Fake = KeyValueStorage & { reads: number; writes: [string, string][]; data: Map<string, string> };

/** A storage fake that can be told to throw on reads or writes and records what happens. */
function fakeStorage(init: Record<string, string> = {}, opts: { throwGet?: boolean; throwSet?: boolean } = {}): Fake {
  const data = new Map(Object.entries(init));
  const fake: Fake = {
    reads: 0,
    writes: [],
    data,
    getItem(key) {
      fake.reads++;
      if (opts.throwGet) throw new Error("blocked");
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (opts.throwSet) throw new Error("full");
      fake.writes.push([key, value]);
      data.set(key, value);
    },
  };
  return fake;
}

const noApply = () => {};
const theme = fc.constantFrom<Theme>("default", "halloween");
const flags = fc.record({ throwGet: fc.boolean(), throwSet: fc.boolean() });

describe("settings parsing", () => {
  it("round-trips themes and the amenity setting", () => {
    fc.assert(
      fc.property(theme, fc.boolean(), (t, on) => {
        expect(parseTheme(t)).toBe(t);
        expect(parseAmenity(serializeAmenity(on))).toBe(on);
      }),
      { numRuns: 100 },
    );
  });

  it("never throws on any value and returns null unless the value is valid", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        expect(() => parseTheme(raw)).not.toThrow();
        expect(() => parseAmenity(raw)).not.toThrow();
        if (raw !== "default" && raw !== "halloween") expect(parseTheme(raw)).toBeNull();
        if (raw !== "on" && raw !== "off") expect(parseAmenity(raw)).toBeNull();
      }),
      { numRuns: 100 },
    );
    expect(parseAmenity(null)).toBeNull();
  });

  it("lists the Amenity floor when the setting is on or the player is on it", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.integer({ min: 0, max: 27 }), (setting, level) => {
        expect(amenityListed(setting, level)).toBe(setting || level === AMENITY_LEVEL);
      }),
      { numRuns: 100 },
    );
  });
});

describe("theme store", () => {
  it("never writes on creation, whatever the URL says, and keeps the last value set", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), flags, fc.array(theme, { maxLength: 8 }), (search, f, sets) => {
        const storage = fakeStorage({}, f);
        const store = createThemeStore({ storage, search: `theme=${search}&${search}`, apply: noApply });
        expect(storage.writes).toHaveLength(0);
        let last = store.get();
        for (const t of sets) {
          store.set(t);
          last = t;
          expect(store.get()).toBe(last);
        }
        if (!f.throwSet) expect(storage.writes).toHaveLength(sets.length);
        expect(store.get()).toBe(last);
      }),
      { numRuns: 100 },
    );
  });

  it("writes once per set call, even for an unchanged value, and emits only on change", () => {
    const storage = fakeStorage();
    const store = createThemeStore({ storage, search: "", apply: noApply });
    let emitted = 0;
    store.subscribe(() => emitted++);
    store.set("halloween");
    store.set("halloween");
    store.set("default");
    expect(storage.writes).toEqual([[THEME_KEY, "halloween"], [THEME_KEY, "halloween"], [THEME_KEY, "default"]]);
    expect(emitted).toBe(2);
  });

  it("applies the theme before listeners run", () => {
    const calls: string[] = [];
    const store = createThemeStore({ storage: fakeStorage(), search: "", apply: (t) => calls.push(`apply:${t}`) });
    store.subscribe(() => calls.push("emit"));
    store.set("halloween");
    expect(calls).toEqual(["apply:default", "apply:halloween", "emit"]);
  });

  it("does not persist the URL value, and prefers it to the stored one", () => {
    const storage = fakeStorage({ [THEME_KEY]: "default" });
    const store = createThemeStore({ storage, search: "?theme=halloween", apply: noApply });
    expect(store.get()).toBe("halloween");
    expect(storage.writes).toHaveLength(0);
    expect(storage.data.get(THEME_KEY)).toBe("default");
  });

  it("starts from the stored value and survives a storage that throws", () => {
    expect(createThemeStore({ storage: fakeStorage({ [THEME_KEY]: "halloween" }), search: "", apply: noApply }).get()).toBe("halloween");
    expect(createThemeStore({ storage: fakeStorage({ [THEME_KEY]: "junk" }), search: "", apply: noApply }).get()).toBe("default");
    expect(createThemeStore({ storage: fakeStorage({}, { throwGet: true }), search: "", apply: noApply }).get()).toBe("default");
    expect(createThemeStore({ storage: null, search: "", apply: noApply }).get()).toBe("default");
  });
});

describe("amenity store", () => {
  it("defaults to on, and a bad or missing stored value never breaks it", () => {
    fc.assert(
      fc.property(fc.option(fc.anything(), { nil: undefined }), flags, (raw, f) => {
        const init: Record<string, string> = typeof raw === "string" ? { [AMENITY_KEY]: raw } : {};
        const store = createAmenityStore({ storage: fakeStorage(init, f) });
        const stored = f.throwGet ? null : parseAmenity(typeof raw === "string" ? raw : null);
        expect(store.get()).toBe(stored ?? true);
      }),
      { numRuns: 100 },
    );
  });

  it("writes on a change, keeps working in memory when the write throws", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 10 }), flags, (sets, f) => {
        const storage = fakeStorage({}, f);
        const store = createAmenityStore({ storage });
        let last = true;
        let changes = 0;
        for (const on of sets) {
          if (on !== last) changes++;
          store.set(on);
          last = on;
          expect(store.get()).toBe(on);
        }
        if (!f.throwSet) expect(storage.writes).toHaveLength(changes);
        if (!f.throwSet && changes > 0) expect(storage.data.get(AMENITY_KEY)).toBe(serializeAmenity(last));
      }),
      { numRuns: 100 },
    );
  });
});
