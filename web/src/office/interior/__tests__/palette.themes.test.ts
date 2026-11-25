import fc from "fast-check";
import { Color } from "three";
import { describe, expect, it } from "vitest";
import { brand } from "../../../shared/brand";
import { applyTheme, buildPalette, Palette, paletteFor, type SurfaceRole } from "../palette";
import type { Theme } from "../themes";

// Feature: hq-ceo-office-dollhouse-amenity, Property 21: Every theme maps every role, and the halloween shell is darker and purple

// A record keyed by every role: adding a role to SurfaceRole without listing it here fails to compile.
const ROLE_SET: Record<SurfaceRole, true> = {
  floor: true, wall: true, ceiling: true, core: true, mullion: true, sill: true, deskTop: true, deskLeg: true,
  chair: true, monitor: true, screen: true, sofa: true, counter: true, tableTop: true, pot: true, plantPot: true, leaf: true,
  reception: true, doorLeaf: true, liftTrim: true, fill: true, statusBusy: true, statusIdle: true,
  screenBackground: true, screenText: true, pumpkin: true, pumpkinStem: true, cobweb: true, cabinet: true, felt: true,
  floorStone: true, sofaAlt: true, rug: true, rugAlt: true, wood: true, metal: true, lamp: true, booth: true, book: true, glass: true, panelDark: true, bronze: true, frost: true,
  accentMeeting: true, accentKitchen: true, accentLobby: true, screenOff: true,
  chessLight: true, chessDark: true, dartBlack: true, dartCream: true, dartRed: true, dartGreen: true,
  laneMaple: true, lanePine: true, laneDeck: true, laneMark: true, laneGutter: true, curtain: true,
  ballPurple: true, ballBlue: true, ballLime: true, ballYellow: true, ballLilac: true, neon: true,
};
const ROLES = Object.keys(ROLE_SET) as SurfaceRole[];
const SHELL: SurfaceRole[] = ["floor", "wall", "ceiling", "core"];
const THEMES: Theme[] = ["default", "halloween"];

const luminance = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const hue360 = (c: Color) => c.getHSL({ h: 0, s: 0, l: 0 }).h * 360;
const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

describe("theme palettes", () => {
  it("maps every role in every theme to a colour inside [0, 1]", () => {
    fc.assert(
      fc.property(fc.constantFrom(...THEMES), fc.constantFrom(...ROLES), (theme, role) => {
        const c = paletteFor(theme)[role];
        expect(c).toBeInstanceOf(Color);
        for (const v of [c.r, c.g, c.b]) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 100 },
    );
    for (const theme of THEMES) expect(Object.keys(paletteFor(theme)).sort()).toEqual([...ROLES].sort());
  });

  it("keeps the default shell light and neutral, so the brand colours read as accents", () => {
    const sat = (c: Color) => c.getHSL({ h: 0, s: 0, l: 0 }).s;
    for (const role of ["floorStone", "wall", "ceiling", "core"] as SurfaceRole[]) {
      expect(luminance(paletteFor("default")[role])).toBeGreaterThan(0.5);
      expect(sat(paletteFor("default")[role])).toBeLessThan(0.3);
    }
    expect(paletteFor("default").statusBusy.equals(new Color(brand.purple))).toBe(true);
    expect(paletteFor("default").statusIdle.equals(new Color(brand.blue))).toBe(true);
  });

  it("makes the halloween shell darker than the default and within 30 degrees of the brand purple", () => {
    const purpleHue = hue360(new Color(brand.purple));
    fc.assert(
      fc.property(fc.constantFrom(...SHELL), (role) => {
        const dark = paletteFor("halloween")[role];
        expect(luminance(dark)).toBeLessThan(luminance(paletteFor("default")[role]));
        expect(hueDistance(hue360(dark), purpleHue)).toBeLessThanOrEqual(30);
      }),
      { numRuns: 100 },
    );
  });

  it("memoises: one palette object per theme", () => {
    for (const theme of THEMES) expect(paletteFor(theme)).toBe(paletteFor(theme));
    expect(buildPalette("halloween")).not.toBe(paletteFor("halloween"));
  });

  it("makes the live Palette follow applyTheme and leaves the cached palettes alone", () => {
    const halloweenFloor = paletteFor("halloween").floor.clone();
    applyTheme("halloween");
    expect(Palette.floor.equals(halloweenFloor)).toBe(true);
    expect(Palette.floor).not.toBe(paletteFor("halloween").floor);
    applyTheme("default");
    expect(Palette.floor.equals(paletteFor("default").floor)).toBe(true);
    expect(paletteFor("halloween").floor.equals(halloweenFloor)).toBe(true);
  });

  it("builds pumpkin as a fixed orange and cobweb as a dimmed white", () => {
    const orange = new Color("#ff8a1f");
    const white = new Color(brand.white);
    for (const theme of THEMES) {
      expect(paletteFor(theme).pumpkin.equals(orange)).toBe(true);
      expect(paletteFor(theme).cobweb.equals(white.clone().multiplyScalar(0.8))).toBe(true);
    }
  });
});
