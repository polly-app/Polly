// The two interior themes and how one is chosen. Pure: no React, Three.js or DOM imports, so the
// rules run in Node. The stored value is a raw string, easy to edit by hand.

export type Theme = "default" | "halloween";

export const THEME_KEY = "polly.interior.theme.v1";

/** `"default"` or `"halloween"` exactly, else null. */
export function parseTheme(raw: unknown): Theme | null {
  return raw === "default" || raw === "halloween" ? raw : null;
}

/**
 * The theme to start with: the first `theme` URL parameter when it is a valid theme, else the
 * stored value when it is valid, else `"default"`. Never throws.
 */
export function resolveTheme(search: unknown, stored: unknown): Theme {
  let fromUrl: Theme | null = null;
  try {
    if (typeof search === "string") fromUrl = parseTheme(new URLSearchParams(search).get("theme"));
  } catch {
    fromUrl = null;
  }
  return fromUrl ?? parseTheme(stored) ?? "default";
}
