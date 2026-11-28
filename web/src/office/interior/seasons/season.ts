// The CEO office's seasonal decor: which season shows, from the owner's setting and the date.
// Pure: no React, three.js or DOM.
//
// The setting is "auto" (the season of the calendar), a season, or "off". Auto shows Halloween
// from 1 October to 2 November and Christmas from 1 December to 6 January; the rest of the year
// the office is as it always is.

export type Season = "halloween" | "christmas";
export type SeasonSetting = "auto" | "off" | Season;

export const SEASON_KEY = "polly.ceo.season.v1";
export const SEASON_SETTINGS: readonly SeasonSetting[] = ["auto", "halloween", "christmas", "off"];

/** A stored or URL value, or null when it is not a setting. */
export function parseSeasonSetting(raw: unknown): SeasonSetting | null {
  return typeof raw === "string" && (SEASON_SETTINGS as readonly string[]).includes(raw) ? (raw as SeasonSetting) : null;
}

/** The season of a date, or null outside both. Months are 0-based (JavaScript dates). */
export function seasonOfDate(month: number, day: number): Season | null {
  if (month === 9 || (month === 10 && day <= 2)) return "halloween";
  if (month === 11 || (month === 0 && day <= 6)) return "christmas";
  return null;
}

/** The season the CEO office shows for a setting on a date. */
export function resolveSeason(setting: SeasonSetting, date: Date): Season | null {
  if (setting === "off") return null;
  if (setting === "auto") return seasonOfDate(date.getMonth(), date.getDate());
  return setting;
}

/** The setting from the `season` URL parameter (for a demo), else the stored one, else "auto". */
export function initialSetting(search: string, stored: unknown): { setting: SeasonSetting; fromUrl: boolean } {
  let fromUrl: SeasonSetting | null = null;
  try {
    fromUrl = parseSeasonSetting(new URLSearchParams(search).get("season"));
  } catch {
    fromUrl = null;
  }
  if (fromUrl) return { setting: fromUrl, fromUrl: true };
  return { setting: parseSeasonSetting(stored) ?? "auto", fromUrl: false };
}

export const SEASON_LABEL: Record<SeasonSetting, string> = {
  auto: "Automatic",
  halloween: "Halloween",
  christmas: "Christmas",
  off: "Off",
};
